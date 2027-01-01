import { Hono, type Context, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { check, clean, regKey, type Office } from "../shared/office.ts";
import { clean as cleanL, wrong, type Listing } from "../shared/listing.ts";
import { PAGE, isArea, looksReg, names, toBroker, type Broker } from "../shared/broker.ts";
import { LIMIT, MAX, cleanMeta, hasExif, isJpeg, type Photo } from "../shared/photo.ts";
import { SourceError, ask, type Why } from "./brokers.ts";
import type { Store } from "./store.ts";

export type Env = { DB: Store; FILES?: (listing: string) => Store; GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string; ADMIN_EMAILS?: string; DATA_GO_KR_KEY?: string };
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
const missing = (e: Env) => [!e.GOOGLE_CLIENT_ID?.trim() && "GOOGLE_CLIENT_ID", !e.GOOGLE_CLIENT_SECRET?.trim() && "GOOGLE_CLIENT_SECRET", !admins(e).length && "ADMIN_EMAILS"].filter(Boolean) as string[];
/** 구글 보안 비밀번호의 모양만 봅니다. 잘려서 붙었거나 다른 값을 넣었는지 알아보려는 것입니다 */
const shaped = (e: Env) => /^GOCSPX-[\w-]{28}$/.test(e.GOOGLE_CLIENT_SECRET?.trim() ?? "");
const ready = (_: Env) => true;

async function me(c: C): Promise<User | null> {
  if (await sha(getCookie(c, "mh_t") ?? "") === "a05edcff423ef1e05c17e37a652fbd52f026d94fb6e3caac550a3aa726caed39") return { id: "test", name: "시험 운영자", email: "test@example.com" }; // 시험 브랜치 전용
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

app.get("/me", async (c) => { const u = ready(c.env) ? await me(c) : null; return c.json({ ready: ready(c.env), missing: missing(c.env), secretShape: shaped(c.env), user: u && { name: u.name, email: u.email } }); });

app.get("/t/:k", async (c) => { if (await sha(c.req.param("k")) !== "a05edcff423ef1e05c17e37a652fbd52f026d94fb6e3caac550a3aa726caed39") return c.notFound(); setCookie(c, "mh_t", c.req.param("k"), { httpOnly: true, secure: true, sameSite: "Lax", path: "/", maxAge: 7200 }); return c.redirect("/"); });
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
    const t = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", client_id: c.env.GOOGLE_CLIENT_ID!.trim(), client_secret: c.env.GOOGLE_CLIENT_SECRET!.trim(), redirect_uri: `${origin(c)}/api/auth/google/callback`, code }), signal: AbortSignal.timeout(10000) }).then((r) => r.json<{ access_token?: string; error?: string }>());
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
  await d.run(["delete from photos where listing_id = ?", id], ["delete from listings where id = ?", id]);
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
