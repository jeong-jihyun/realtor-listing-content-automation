import { Hono, type Context, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { check, clean, regKey, type Office } from "../shared/office.ts";
import { clean as cleanL, lacks, wrong, type Listing } from "../shared/listing.ts";
import { PAGE, isArea, looksReg, names, toBroker, type Broker } from "../shared/broker.ts";
import { LIMIT, MAX, cleanMeta, hasExif, isJpeg, type Photo } from "../shared/photo.ts";
import { cleanDraft, faults, place, prompt, prune, stamp, tidy, type Blog, type Draft, type Short, type Tone, type Type } from "../shared/draft.ts";
import { write } from "./gemini.ts";
import { SourceError, ask, type Why } from "./brokers.ts";
import type { Store } from "./store.ts";

export type Env = { DB: Store; FILES?: (listing: string) => Store; GOOGLE_CLIENT_ID?: string; GOOGLE_LOGIN_SECRET?: string; GOOGLE_CLIENT_SECRET?: string; ADMIN_EMAILS?: string; DATA_GO_KR_KEY?: string; GEMINI_API_KEY?: string };
type User = { id: string; name: string; email: string };
type App = { Bindings: Env; Variables: { user: User } };
type C = Context<App>;

const DAYS = 30;
const SESSION = "mh_s", STATE = "mh_o";

// 표는 처음 쓸 때 만들어집니다. 칸을 더할 때는 아래에 문장을 추가하세요.
const TABLES = [
  "create table if not exists users (id text primary key, sub text not null unique, name text not null, email text not null, created_at integer not null)",
  "create table if not exists sessions (hash text primary key, user_id text not null references users(id) on delete cascade, expires_at integer not null)",
  "create table if not exists offices (id text primary key, name text not null, rep text not null, reg text not null, reg_key text not null unique, tel text not null, addr text not null, memo text not null default '', created_by text not null, created_at integer not null, updated_at integer not null)",
  // 매물 항목은 종류마다 달라 data 한 칸에 JSON으로 둡니다. 모양은 shared/listing.ts가 지킵니다
  "create table if not exists listings (id text primary key, office_id text not null, data text not null, created_by text not null, created_at integer not null, updated_at integer not null)",
  "create table if not exists photos (id text primary key, listing_id text not null, pos integer not null, w integer not null, h integer not null, masks text not null, checked integer not null, v integer not null, size integer not null, created_at integer not null)",
  // 블로그 글과 숏폼 대본. 매물마다 종류별로 하나씩이고, 모양은 shared/draft.ts가 지킵니다
  "create table if not exists drafts (id text primary key, listing_id text not null, type text not null, tone text not null, data text not null, base text not null, ver integer not null, updated_at integer not null, unique (listing_id, type))",
  "create index if not exists photos_listing on photos (listing_id, pos)",
];
// 이미 만들어진 표에 나중에 더한 칸. 지우지 말고 아래에 이어 적으세요
const ADDED: [table: string, column: string, type: string][] = [["offices", "zip", "text not null default ''"], ["offices", "addr2", "text not null default ''"]];
const made = new WeakSet<object>();
async function db(c: C) {
  const d = c.env.DB;
  if (!made.has(d.key)) { 
    await d.run(...TABLES.map((t) => [t] as [string]));
    for (const [table, column, type] of ADDED) if (!(await d.all("select 1 from pragma_table_info(?) where name = ?", table, column)).length) await d.run([`alter table ${table} add column ${column} ${type}`]);
    made.add(d.key);
  }
  return d;
}

const token = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const origin = (c: C) => new URL(c.req.url).origin;
const secure = (c: C) => origin(c).startsWith("https:");
const admins = (e: Env) => (e.ADMIN_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
/** 빠진 설정의 이름만 알려 줍니다. 값은 내보내지 않습니다 */
// 새 키는 GOOGLE_LOGIN_SECRET(비밀)에 둔다. Cloudflare는 일반 변수로 쓰던 이름을 비밀로 바꿔 만들 수 없어 이름이 다르다. 모양이 틀리면 옛 키를 쓴다
const SHAPE = /^GOCSPX-[\w-]{28}$/, fresh = (e: Env) => SHAPE.test(e.GOOGLE_LOGIN_SECRET?.trim() ?? "");
const secret = (e: Env) => ((fresh(e) ? e.GOOGLE_LOGIN_SECRET : e.GOOGLE_CLIENT_SECRET || e.GOOGLE_LOGIN_SECRET) ?? "").trim();
const missing = (e: Env) => [!e.GOOGLE_CLIENT_ID?.trim() && "GOOGLE_CLIENT_ID", !secret(e) && "GOOGLE_LOGIN_SECRET", !admins(e).length && "ADMIN_EMAILS"].filter(Boolean) as string[];
/** 구글 보안 비밀번호의 모양만 봅니다. 잘려서 붙었거나 다른 값을 넣었는지 알아보려는 것입니다 */
const shaped = (e: Env) => SHAPE.test(secret(e));
const ready = (e: Env) => !missing(e).length;

async function me(c: C): Promise<User | null> {
  const t = getCookie(c, SESSION);
  if (!t) return null;
  const [u] = await (await db(c)).all<User>("select u.id, u.name, u.email from sessions s join users u on u.id = s.user_id where s.hash = ? and s.expires_at > ?", await sha(t), Date.now());
  // 운영자 목록에서 빠진 사람은 이미 로그인했더라도 바로 막습니다
  return u && admins(c.env).includes(u.email) ? u : null;
}
const need: MiddlewareHandler<App> = async (c, next) => {
  const u = await me(c);
  if (!u) return c.json({ error: "로그인이 필요합니다." }, 401);
  c.set("user", u);
  await next();
};

export const app = new Hono<App>().basePath("/api");

app.use("*", async (c, next) => {
  // 다른 사이트에서 몰래 보낸 변경 요청을 막습니다
  if (!["GET", "HEAD"].includes(c.req.method) && c.req.header("origin") !== origin(c)) return c.json({ error: "허용되지 않은 요청입니다." }, 403);
  await next();
  if (!c.res.headers.has("cache-control")) c.header("cache-control", "no-store");
  c.header("x-content-type-options", "nosniff");
});
app.onError((e, c) => { console.error(e.message); return c.json({ error: "잠시 문제가 생겼습니다. 조금 뒤 다시 해 주세요." }, 500); });
app.notFound((c) => c.json({ error: "없는 주소입니다." }, 404));

app.get("/me", async (c) => { const u = ready(c.env) ? await me(c) : null; return c.json({ ready: ready(c.env), missing: missing(c.env), secretShape: shaped(c.env), newSecret: fresh(c.env), user: u && { name: u.name, email: u.email } }); });

app.get("/auth/google", async (c) => {
  if (!ready(c.env)) return c.redirect("/login?e=ready");
  const state = token();
  setCookie(c, STATE, state, { httpOnly: true, secure: secure(c), sameSite: "Lax", path: "/api/auth", maxAge: 600 });
  return c.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ response_type: "code", client_id: c.env.GOOGLE_CLIENT_ID!.trim(), redirect_uri: `${origin(c)}/api/auth/google/callback`, scope: "openid email profile", state, prompt: "select_account" })}`);
});

app.get("/auth/google/callback", async (c) => {
  const saved = getCookie(c, STATE), state = c.req.query("state"), code = c.req.query("code");
  deleteCookie(c, STATE, { path: "/api/auth" });
  if (!ready(c.env)) return c.redirect("/login?e=ready");
  if (!saved || saved !== state) return c.redirect("/login?e=again");
  if (!code) return c.redirect("/login?e=cancel");
  let p: { sub?: string; name?: string; email?: string; email_verified?: boolean };
  try {
    const t = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", client_id: c.env.GOOGLE_CLIENT_ID!.trim(), client_secret: secret(c.env), redirect_uri: `${origin(c)}/api/auth/google/callback`, code }), signal: AbortSignal.timeout(10000) }).then((r) => r.json<{ access_token?: string; error?: string }>());
    if (!t.access_token) throw new Error(`token ${t.error ?? ""}`);
    p = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(10000) }).then((r) => r.json());
    if (!p.sub) throw new Error("profile");
  } catch (e) { console.error(`[auth] ${(e as Error).message}`); return c.redirect((e as Error).message === "token invalid_client" ? "/login?e=secret" : "/login?e=fail"); }
  const email = p.email_verified === true ? String(p.email).toLowerCase() : "";
  if (!admins(c.env).includes(email)) return c.redirect("/login?e=who");
  const d = await db(c), now = Date.now(), t = token();
  const [u] = await d.all<{ id: string }>("insert into users (id, sub, name, email, created_at) values (?, ?, ?, ?, ?) on conflict (sub) do update set name = excluded.name, email = excluded.email returning id", crypto.randomUUID(), p.sub, String(p.name || "운영자").slice(0, 40), email, now);
  await d.run(["delete from sessions where expires_at < ?", now], ["insert into sessions (hash, user_id, expires_at) values (?, ?, ?)", await sha(t), u.id, now + DAYS * 864e5]);
  setCookie(c, SESSION, t, { httpOnly: true, secure: secure(c), sameSite: "Lax", path: "/", maxAge: DAYS * 86400 });
  return c.redirect("/");
});

app.post("/auth/logout", async (c) => {
  const t = getCookie(c, SESSION);
  if (t) await (await db(c)).run(["delete from sessions where hash = ?", await sha(t)]);
  deleteCookie(c, SESSION, { path: "/" });
  return c.json({ ok: true });
});

const COLS = "id, name, rep, reg, tel, zip, addr, addr2, memo";
const body = (c: C) => c.req.json().catch(() => null);
const taken = (e: unknown) => String((e as Error)?.message).includes("UNIQUE");
const DUP = { errors: { reg: "이미 등록한 사무소의 등록번호입니다" } };

app.use("/offices/*", need);
app.use("/offices", need);
app.get("/offices", async (c) => c.json(await (await db(c)).all<Office>(`select ${COLS} from offices order by created_at desc`)));
app.post("/offices", async (c) => {
  const o = clean(await body(c)), errors = check(o);
  if (Object.keys(errors).length) return c.json({ errors }, 422);
  const id = crypto.randomUUID(), now = Date.now();
  try { await (await db(c)).run(["insert into offices (id, name, rep, reg, reg_key, tel, zip, addr, addr2, memo, created_by, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", id, o.name, o.rep, o.reg, regKey(o.reg), o.tel, o.zip, o.addr, o.addr2, o.memo, c.get("user").id, now, now]); }
  catch (e) { if (taken(e)) return c.json(DUP, 409); throw e; }
  return c.json({ id, ...o }, 201);
});
app.put("/offices/:id", async (c) => {
  const o = clean(await body(c)), errors = check(o);
  if (Object.keys(errors).length) return c.json({ errors }, 422);
  try {
    const n = await (await db(c)).run(["update offices set name = ?, rep = ?, reg = ?, reg_key = ?, tel = ?, zip = ?, addr = ?, addr2 = ?, memo = ?, updated_at = ? where id = ?", o.name, o.rep, o.reg, regKey(o.reg), o.tel, o.zip, o.addr, o.addr2, o.memo, Date.now(), c.req.param("id")]);
    if (!n) return c.json({ error: "이미 지워진 사무소입니다." }, 404);
  } catch (e) { if (taken(e)) return c.json(DUP, 409); throw e; }
  return c.json({ id: c.req.param("id"), ...o });
});
app.delete("/offices/:id", async (c) => {
  const d = await db(c), id = c.req.param("id"), [{ n }] = await d.all<{ n: number }>("select count(*) as n from listings where office_id = ?", id);
  if (n) return c.json({ error: `이 사무소의 매물이 ${n}건 있어 지울 수 없어요. 매물을 먼저 다른 사무소로 바꿔 주세요.` }, 409);
  await d.run(["delete from offices where id = ? and not exists (select 1 from listings where office_id = ?)", id, id]); return c.json({ ok: true });
});

const SORRY: Record<Why, string> = { nokey: "공공자료 인증키가 아직 연결되지 않았어요. 직접 적어 주세요.", key: "공공자료 인증키가 통하지 않아요. 신청한 지 얼마 안 됐다면 조금 뒤 다시 해 주세요.", limit: "오늘 쓸 수 있는 조회 횟수를 다 썼어요. 내일 다시 하거나 직접 적어 주세요.", down: "공공자료가 지금 답하지 않아요. 조금 뒤 다시 하거나 직접 적어 주세요." };
app.use("/brokers", need);
// area=지역과 p=쪽으로 한 지역을 나눠 받거나, q=이름 전체·등록번호로 전국에서 찾습니다
app.get("/brokers", async (c) => {
  const area = c.req.query("area") ?? "", q = (c.req.query("q") ?? "").trim().slice(0, 40), p = Math.min(20, Math.max(1, Number(c.req.query("p")) || 1)), key = c.env.DATA_GO_KR_KEY;
  if (area ? !isArea(area) : q.length < 2) return c.json({ error: "지역이나 이름을 다시 확인해 주세요." }, 400);
  try {
    if (area) { const r = await ask(key, { instt_nm: area, numOfRows: String(PAGE), pageNo: String(p) }); return c.json({ total: r.total, rows: r.rows.map(toBroker) }); }
    const got = await Promise.all((looksReg(q) ? [{ estblRegNo: q }] : names(q).map((medOfficeNm) => ({ medOfficeNm }))).map((x) => ask(key, { ...x, numOfRows: "100" })));
    const rows = new Map<string, Broker>(); for (const r of got) for (const x of r.rows) { const b = toBroker(x); rows.set(`${regKey(b.reg)}|${b.name}`, b); }
    return c.json({ total: rows.size, rows: [...rows.values()] });
  } catch (e) { const why = e instanceof SourceError ? e.why : "down"; console.error(`[brokers] ${why}`); return c.json({ error: SORRY[why] }, 503); }
});

app.use("/listings/*", need);
app.use("/listings", need);
app.get("/listings", async (c) => c.json((await (await db(c)).all<{ id: string; data: string; updated_at: number }>("select id, data, updated_at from listings order by updated_at desc")).map((r): Listing => ({ ...r, data: cleanL(JSON.parse(r.data)) }))));
/** 저장할 값을 정리하고, 잘못이 있으면 알려 줄 내용을 함께 돌려줍니다 */
async function take(c: C) {
  const data = cleanL(await body(c)), errors = wrong(data);
  if (data.office && !(await (await db(c)).all("select 1 from offices where id = ?", data.office)).length) errors.office = "지워진 사무소예요. 다시 골라 주세요";
  return { data, errors };
}
app.post("/listings", async (c) => {
  const { data, errors } = await take(c); if (Object.keys(errors).length) return c.json({ errors }, 422);
  const id = crypto.randomUUID(), now = Date.now();
  await (await db(c)).run(["insert into listings (id, office_id, data, created_by, created_at, updated_at) values (?, ?, ?, ?, ?, ?)", id, data.office ?? "", JSON.stringify(data), c.get("user").id, now, now]);
  return c.json({ id, data, updated_at: now }, 201);
});
app.put("/listings/:id", async (c) => {
  const { data, errors } = await take(c); if (Object.keys(errors).length) return c.json({ errors }, 422);
  const now = Date.now(), id = c.req.param("id");
  if (!(await (await db(c)).run(["update listings set office_id = ?, data = ?, updated_at = ? where id = ?", data.office ?? "", JSON.stringify(data), now, id]))) return c.json({ error: "이미 지워진 매물입니다." }, 404);
  return c.json({ id, data, updated_at: now });
});
app.delete("/listings/:id", async (c) => {
  const id = c.req.param("id"), d = await db(c), n = (await d.all("select 1 from photos where listing_id = ? limit 1", id)).length;
  await d.run(["delete from photos where listing_id = ?", id], ["delete from drafts where listing_id = ?", id], ["delete from listings where id = ?", id]);
  if (n) await (await files(c, id)).run(["delete from files"]);
  return c.json({ ok: true });
});

// 사진. 정보는 DB에, 그림은 매물마다 따로 둔 저장소에 원본(o)과 가린 사진(m)으로 넣습니다
const TOO = { error: "사진을 읽지 못했어요. 다른 사진으로 해 주세요." };
async function files(c: C, listing: string) { const f = c.env.FILES!(listing); await f.run(["create table if not exists files (key text primary key, data blob not null)"]); return f; }
type Raw = Omit<Photo, "masks" | "checked"> & { masks: string; checked: number };
const PCOLS = "id, listing_id, w, h, masks, checked, v";
const toPhoto = (r: Raw): Photo => ({ ...r, masks: JSON.parse(r.masks), checked: !!r.checked });
const full = (e: unknown) => /FULL|full/.test(String((e as Error)?.message));
/** 본문은 원본과 가린 사진을 이어 붙인 것이고, 원본 길이 n은 x-photo 머리글에 있습니다 */
async function pack(c: C) {
  let meta: ReturnType<typeof cleanMeta> = null; try { meta = cleanMeta(JSON.parse(c.req.header("x-photo") ?? "")); } catch { /* 아래에서 거절합니다 */ }
  if (!meta || Number(c.req.header("content-length") ?? 0) > LIMIT * 2) return null;
  const b = await c.req.arrayBuffer(); if (meta.n > b.byteLength) return null;
  const o = b.slice(0, meta.n), m = b.slice(meta.n), ok = (x: ArrayBuffer) => x.byteLength <= LIMIT && isJpeg(x) && !hasExif(x);
  return ok(m) && (!meta.n || ok(o)) ? { ...meta, o, m } : null;
}
app.use("/photos/*", need);
app.use("/photos", need);
app.get("/photos", async (c) => c.json((await (await db(c)).all<Raw>(`select ${PCOLS} from photos order by listing_id, pos, created_at`)).map(toPhoto)));
app.post("/listings/:id/photos", async (c) => {
  const id = c.req.param("id"), p = await pack(c), d = await db(c); if (!p || !p.n) return c.json(TOO, 422);
  const [l] = await d.all<{ n: number; top: number }>("select (select count(*) from photos where listing_id = l.id) as n, (select coalesce(max(pos), 0) from photos where listing_id = l.id) as top from listings l where l.id = ?", id);
  if (!l) return c.json({ error: "이미 지워진 매물입니다." }, 404);
  if (l.n >= MAX) return c.json({ error: `사진은 ${MAX}장까지 올릴 수 있어요.` }, 409);
  const pid = crypto.randomUUID(), f = await files(c, id);
  try { await f.run(["insert into files (key, data) values (?, ?)", `${pid}/o`, p.o], ["insert into files (key, data) values (?, ?)", `${pid}/m`, p.m]); }
  catch (e) { if (full(e)) return c.json({ error: "사진을 둘 자리가 다 찼어요. 안 쓰는 매물이나 사진을 지워 주세요." }, 507); throw e; }
  await d.run([`insert into photos (id, listing_id, pos, w, h, masks, checked, v, size, created_at) values (?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`, pid, id, l.top + 1, p.w, p.h, JSON.stringify(p.masks), p.o.byteLength + p.m.byteLength, Date.now()]);
  return c.json({ id: pid, listing_id: id, w: p.w, h: p.h, masks: p.masks, checked: false, v: 1 } satisfies Photo, 201);
});
app.put("/listings/:id/photos", async (c) => {
  const id = c.req.param("id"), x = (await body(c)) as { ids?: unknown } | null, ids = Array.isArray(x?.ids) ? x.ids.filter((i): i is string => typeof i === "string").slice(0, MAX) : [];
  if (ids.length) await (await db(c)).run(...ids.map((i, n): [string, number, string, string] => ["update photos set pos = ? where id = ? and listing_id = ?", n + 1, i, id]));
  return c.json({ ok: true });
});
const find = async (c: C) => (await (await db(c)).all<Raw>(`select ${PCOLS} from photos where id = ?`, c.req.param("pid") ?? ""))[0];
app.get("/photos/:pid/:kind{[om]}", async (c) => {
  const p = await find(c); if (!p) return c.json({ error: "없는 사진입니다." }, 404);
  const [f] = await (await files(c, p.listing_id)).all<{ data: ArrayBuffer | Uint8Array }>("select data from files where key = ?", `${p.id}/${c.req.param("kind")}`);
  return f ? c.body(f.data as ArrayBuffer, 200, { "content-type": "image/jpeg", "cache-control": "private, max-age=604800" }) : c.json({ error: "없는 사진입니다." }, 404);
});
app.put("/photos/:pid", async (c) => {
  const p = await pack(c), old = await find(c); if (!old) return c.json({ error: "이미 지워진 사진입니다." }, 404); if (!p || p.n) return c.json(TOO, 422);
  try { await (await files(c, old.listing_id)).run(["update files set data = ? where key = ?", p.m, `${old.id}/m`]); } catch (e) { if (full(e)) return c.json({ error: "사진을 둘 자리가 다 찼어요. 안 쓰는 매물이나 사진을 지워 주세요." }, 507); throw e; }
  await (await db(c)).run(["update photos set masks = ?, checked = ?, v = v + 1 where id = ?", JSON.stringify(p.masks), p.checked ? 1 : 0, old.id]);
  return c.json({ ...toPhoto(old), masks: p.masks, checked: p.checked, v: old.v + 1 });
});
app.delete("/photos/:pid", async (c) => {
  const p = await find(c); if (!p) return c.json({ ok: true });
  await (await db(c)).run(["delete from photos where id = ?", p.id]); await (await files(c, p.listing_id)).run(["delete from files where key in (?, ?)", `${p.id}/o`, `${p.id}/m`]);
  return c.json({ ok: true });
});

// 블로그 글과 숏폼 대본
const AI: Record<Why, string> = { nokey: "글을 쓸 AI 키가 아직 연결되지 않았어요. Cloudflare에 GEMINI_API_KEY를 넣어 주세요.", key: "AI 키가 통하지 않아요. Cloudflare에 넣은 GEMINI_API_KEY를 확인해 주세요.", limit: "오늘 무료로 쓸 수 있는 AI 횟수를 다 썼어요. 조금 뒤나 내일 다시 해 주세요.", down: "AI가 지금 답하지 않아요. 조금 뒤 다시 해 주세요." };
const DCOLS = "id, listing_id, type, tone, data, base, ver, updated_at";
const toDraft = (r: Omit<Draft, "data"> & { data: string }): Draft => ({ ...r, data: JSON.parse(r.data) });
const toneOf = (x: unknown): Tone => (x === "info" ? "info" : "talk");
app.use("/drafts", need);
app.get("/drafts", async (c) => c.json((await (await db(c)).all<any>(`select ${DCOLS} from drafts`)).map(toDraft)));
/** 매물, 사무소, 확인을 마친 사진을 한 번에 읽습니다 */
async function source(c: C) {
  const d = await db(c), id = c.req.param("id") ?? "", [l] = await d.all<{ data: string }>("select data from listings where id = ?", id); if (!l) return null;
  const data = cleanL(JSON.parse(l.data)), [o] = await d.all<Office>(`select ${COLS} from offices where id = ?`, data.office ?? ""), ps = await d.all<{ id: string; checked: number }>("select id, checked from photos where listing_id = ? order by pos, created_at", id);
  return { d, id, data, o, ids: ps.filter((p) => p.checked).map((p) => p.id), left: ps.filter((p) => !p.checked).length };
}
app.post("/listings/:id/drafts/:type{blog|short}", async (c) => {
  const s = await source(c), type = c.req.param("type") as Type, tone = toneOf(((await body(c)) as { tone?: unknown } | null)?.tone);
  if (!s) return c.json({ error: "이미 지워진 매물입니다." }, 404);
  if (!s.o || lacks(s.data).length) return c.json({ error: "매물 정보를 모두 채운 뒤에 만들 수 있어요." }, 409);
  if (!s.ids.length || s.left) return c.json({ error: "사진을 모두 확인한 뒤에 만들 수 있어요." }, 409);
  let best: Blog | Short | null = null, bad: string[] = [];
  try {
    // 근거 없는 문장은 빼고, 그래도 어긋나면 고칠 점을 알려 주고 한 번만 다시 씁니다. 오래 걸렸으면 다시 쓰지 않습니다
    const t0 = Date.now();
    for (let i = 0; i < 2 && (!i || !best || Date.now() - t0 < 60000); i++) {
      const raw = cleanDraft(type, tidy(await write(c.env.GEMINI_API_KEY, prompt(type, tone, s.data, bad))), []), x = raw && prune(type, raw, s.data), f = x && faults(type, x, s.data);
      if (x && f && (type === "short" || (x as Blog).parts.length) && (!best || f.length <= bad.length)) { best = x; bad = f; } else if (!x) console.error("[ai] shape");
      if (best && !bad.length) break;
    }
  } catch (e) { if (!best) { const why = e instanceof SourceError ? e.why : "down"; console.error(`[ai] ${why}`); return c.json({ error: AI[why] }, 503); } }
  if (!best) return c.json({ error: AI.down }, 503);
  const now = Date.now(), x = place(type, best, s.ids), base = stamp(s.data, s.o);
  await s.d.run(["insert into drafts (id, listing_id, type, tone, data, base, ver, updated_at) select ?, id, ?, ?, ?, ?, 1, ? from listings where id = ? on conflict (listing_id, type) do update set tone = excluded.tone, data = excluded.data, base = excluded.base, ver = ver + 1, updated_at = excluded.updated_at", crypto.randomUUID(), type, tone, JSON.stringify(x), base, now, s.id]);
  const [r] = await s.d.all<any>(`select ${DCOLS} from drafts where listing_id = ? and type = ?`, s.id, type);
  return r ? c.json(toDraft(r), 201) : c.json({ error: "이미 지워진 매물입니다." }, 404);
});
// fit: 바뀐 매물 정보에 글을 맞췄다고 사용자가 확인한 경우
app.put("/listings/:id/drafts/:type{blog|short}", async (c) => {
  const s = await source(c), type = c.req.param("type") as Type, b = (await body(c)) as { data?: unknown; ver?: unknown; fit?: unknown } | null; if (!s) return c.json({ error: "이미 지워진 매물입니다." }, 404);
  const x = cleanDraft(type, b?.data, s.ids); if (!x) return c.json({ error: "제목과 내용을 적어 주세요." }, 422);
  const n = await s.d.run(["update drafts set data = ?, base = case when ? then ? else base end, ver = ver + 1, updated_at = ? where listing_id = ? and type = ? and ver = ?", JSON.stringify(x), b?.fit === true ? 1 : 0, stamp(s.data, s.o), Date.now(), s.id, type, Number(b?.ver) || 0]);
  if (!n) return c.json({ error: "다른 창에서 글이 바뀌었어요. 화면을 새로 열어 주세요." }, 409);
  return c.json(toDraft((await s.d.all<any>(`select ${DCOLS} from drafts where listing_id = ? and type = ?`, s.id, type))[0]));
});
// 임시: 진짜 AI로 쓴 글을 확인하는 곳. 확인이 끝나면 지웁니다
app.get("/ai-check", async (c) => {
  if (await sha(c.req.query("k") ?? "") !== "cc95bb2cf8cdc52c6da8978c893b6d6a0a91310fb7e19e2da6ed6ddb3f0bc5c5") return c.json({ error: "없는 주소입니다." }, 404);
  if (!c.req.query("go")) return c.html(`<meta charset=utf8><body style="font:13px sans-serif;white-space:pre-wrap"><script>for(const q of (new URLSearchParams(location.search).get("qs")||"").split("|")){const e=document.body.appendChild(document.createElement("div"));e.textContent=q+" ...";fetch(location.pathname+"?go=1&k="+new URLSearchParams(location.search).get("k")+"&"+q.replaceAll(",","&")).then(r=>r.text()).then(t=>{e.textContent="DONE "+q+" "+t})}</script>`);
  if (c.req.query("list")) { const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": c.env.GEMINI_API_KEY ?? "" } }).then((r) => r.json<any>()); return c.json((r.models ?? []).filter((m: any) => m.supportedGenerationMethods?.includes("generateContent")).map((m: any) => m.name.replace("models/", ""))); }
  const type = c.req.query("t") === "short" ? "short" : "blog", kind = c.req.query("n") ?? "a", d = cleanL({ kind: "apt", deal: "month", office: "o", name: "가상하늘아파트", jibun: "서울 마포구 망원동 1-1", floor: "7", total: "15", price: "35000", rent: "80", area: "59.94", ledger: "ok", approved: "2018-05-21", rooms: "3", baths: "1", move: "now", parkBy: "home", park: "1.1", dir: "남", dirBase: "거실", fee: "flat", feeWon: "7", point: "망원역 걸어서 7분, 2025년에 욕실을 새로 고침", ...(kind === "b" ? { kind: "land", deal: "sale", jibun: "경기 양평군 서종면 문호리 산 1", area: "661", jimok: "대", name: "", point: "" } : {}) });
  const at = Date.now(), ms = c.req.query("m") ? [c.req.query("m")!] : undefined, log: string[] = [], N = (x: string) => void log.push(x);
  try { const first = prune(type, cleanDraft(type, tidy(await write(c.env.GEMINI_API_KEY, prompt(type, toneOf(c.req.query("tone")), d), N, ms)), [])!, d), b1 = faults(type, first, d), x = b1.length && !c.req.query("one") ? cleanDraft(type, await write(c.env.GEMINI_API_KEY, prompt(type, toneOf(c.req.query("tone")), d, b1), N, ms), [])! : first; return c.json({ ms: Date.now() - at, log, b1, bad: faults(type, x, d), len: type === "blog" ? (x as Blog).parts.reduce((a, p) => a + p.p.length, 0) : 0, x: c.req.query("brief") ? type === "blog" && (x as Blog).parts[4]?.p : x }); } catch (e) { return c.json({ ms: Date.now() - at, log, why: e instanceof SourceError ? e.why : "other" }); }
});
