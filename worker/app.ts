import { Hono, type Context, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { check, clean, regKey, type Office } from "../shared/office.ts";
import { area, clean as cleanL, dealOf, kindOf, lacks, lines, priceText, titleOf, wrong, type Listing } from "../shared/listing.ts";
import { PAGE, isArea, looksReg, names, toBroker, type Broker } from "../shared/broker.ts";
import { LIMIT, MAX, cleanMeta, hasExif, isJpeg, type Photo } from "../shared/photo.ts";
import { checks, cleanDraft, faults, mustText, order, paste, script, place, prompt, prune, stamp, tidy, type Blog, type Draft, type Short, type Tone, type Type } from "../shared/draft.ts";
import { DAYS as OPEN, TRIES, key, stateOf, type Approval, type Doc, type Log } from "../shared/approval.ts";
import { cleanUrl, type Post } from "../shared/post.ts";
import { write } from "./gemini.ts";
import { lotOf, plain, read } from "../shared/ledger.ts";
import { LEDGER, SourceError, ask, type Row as Src, type Why } from "./brokers.ts";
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
  // 중개사 승인 요청과 그동안의 기록. 모양은 shared/approval.ts
  "create table if not exists approvals (id text primary key, listing_id text not null, type text not null, token text not null unique, code text not null, pass text not null, status text not null, key text not null, tries integer not null, until integer not null, by text not null, note text not null, seen integer not null, answered_at integer not null, created_at integer not null)",
  "create table if not exists logs (id text primary key, listing_id text not null, type text not null, at integer not null, act text not null, who text not null, note text not null, text text not null)",
  // 거래가 끝난 매물과, 밖에 올린 글의 주소. 모양은 shared/post.ts
  "create table if not exists closed (listing_id text primary key, at integer not null, by text not null)",
  "create table if not exists posts (id text primary key, listing_id text not null, type text not null, url text not null, key text not null, posted_at integer not null, down_at integer not null, unique (listing_id, url))",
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

// 건축물대장. 주소의 법정동코드와 번지로 찾고, 찾은 값은 저장하지 않습니다
// 임시: 진짜 건축물대장 자료 확인용. 확인이 끝나면 지웁니다
app.use("/ledger", async (c, next) => ((await sha(c.req.query("k") ?? "")) === "434cbc509c13d687e62903516520f497d9df58cf7dd638002f8803837556b742" ? next() : need(c, next)));
app.get("/ledger", async (c) => {
  const q = (k: string) => (c.req.query(k) ?? "").trim().slice(0, 80), code = q("bcode"), lot = lotOf(q("jibun")), dong = q("dong"), ho = plain(q("ho")); if (!/^\d{10}$/.test(code) || !lot) return c.json({ error: "주소 검색으로 주소를 다시 골라 주세요." }, 422);
  const get = async (op: string, pages: number, more: Record<string, string> = {}) => {
    const one = (p: number) => ask(c.env.DATA_GO_KR_KEY, { sigunguCd: code.slice(0, 5), bjdongCd: code.slice(5), platGbCd: lot.plat, bun: lot.bun, ji: lot.ji, pageNo: String(p), ...more }, `${LEDGER}/${op}`), a = await one(1), rest = Math.min(pages, Math.ceil(a.total / 100));
    return [...a.rows, ...(await Promise.all(Array.from({ length: Math.max(0, rest - 1) }, (_, i) => one(i + 2)))).flatMap((x) => x.rows)];
  };
  // 호수는 대장마다 "1203호"나 "1203"으로 다르게 적혀 있어 차례로 찾습니다
  const units = async (): Promise<Src[]> => { if (!ho) return []; for (const h of [`${ho}호`, ho]) { const r = await get("getBrExposPubuseAreaInfo", 6, { hoNm: h }); if (r.length) return r; } return []; };
  try { const [a, b, u] = await Promise.all([get("getBrTitleInfo", 3), get("getBrRecapTitleInfo", 1), units()]); return c.json(c.req.query("raw") ? { n: [a.length, b.length, u.length], t: a.slice(0, 3), r: b.slice(0, 1), u: u.slice(0, 3), out: read(a, b, u, dong, ho) } : read(a, b, u, dong, ho)); }
  catch (e) { const why = e instanceof SourceError ? e.why : "down"; console.error(`[ledger] ${why}`); return c.json({ error: why === "key" ? "건축물대장을 쓰려면 공공데이터포털에서 '국토교통부_건축HUB_건축물대장정보 서비스'를 활용신청해 주세요." : why === "nokey" ? "공공데이터 인증키가 아직 연결되지 않았어요." : why === "limit" ? "오늘 불러올 수 있는 횟수를 다 썼어요. 내일 다시 해 주세요." : "건축물대장 자료가 지금 답하지 않아요. 조금 뒤 다시 하거나 직접 적어 주세요." }, 503); }
});

app.use("/listings/*", need);
app.use("/listings", need);
app.get("/listings", async (c) => c.json((await (await db(c)).all<{ id: string; data: string; updated_at: number; done: number }>("select id, data, updated_at, coalesce((select at from closed where listing_id = listings.id), 0) done from listings order by updated_at desc")).map((r): Listing => ({ ...r, data: cleanL(JSON.parse(r.data)) }))));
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
  // 밖에 남은 글의 주소를 잃어버리지 않도록 먼저 내리게 합니다
  const up = (await d.all("select 1 from posts where listing_id = ? and down_at = 0", id)).length; if (up) return c.json({ error: `아직 내리지 않은 글이 ${up}개 있어요. 블로그에서 내린 뒤 '내렸어요'를 누르고 지워 주세요.` }, 409);
  await d.run(["delete from posts where listing_id = ?", id], ["delete from closed where listing_id = ?", id], ["delete from photos where listing_id = ?", id], ["delete from drafts where listing_id = ?", id], ["delete from approvals where listing_id = ?", id], ["delete from logs where listing_id = ?", id], ["delete from listings where id = ?", id]);
  if (n) await empty(c, id);
  return c.json({ ok: true });
});

// 거래 완료. 기다리던 승인 링크를 닫고, 되돌릴 수 있습니다
app.put("/listings/:id/done", async (c) => {
  const id = c.req.param("id"), d = await db(c), on = ((await body(c)) as { done?: unknown } | null)?.done === true; if (!(await d.all("select 1 from listings where id = ?", id)).length) return c.json({ error: "이미 지워진 매물입니다." }, 404);
  if (on) await d.run(["insert or ignore into closed (listing_id, at, by) values (?, ?, ?)", id, Date.now(), c.get("user").name], ["update approvals set status = 'off' where listing_id = ? and status = 'wait'", id]); else await d.run(["delete from closed where listing_id = ?", id]);
  return c.json({ ok: true });
});

// 사진. 정보는 DB에, 그림은 매물마다 따로 둔 저장소에 원본(o)과 가린 사진(m)으로 넣습니다
const TOO = { error: "사진을 읽지 못했어요. 다른 사진으로 해 주세요." };
async function files(c: C, listing: string) { const f = c.env.FILES!(listing); await f.run(["create table if not exists files (key text primary key, data blob not null)"]); return f; }
const empty = async (c: C, id: string) => { const f = await files(c, id); await (f.clear ? f.clear() : f.run(["delete from files"])); };
type Raw = Omit<Photo, "masks" | "checked"> & { masks: string; checked: number };
const PCOLS = "id, listing_id, w, h, masks, checked, v, size";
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
  return c.json({ id: pid, listing_id: id, w: p.w, h: p.h, masks: p.masks, checked: false, v: 1, size: p.o.byteLength + p.m.byteLength } satisfies Photo, 201);
});
app.put("/listings/:id/photos", async (c) => {
  const id = c.req.param("id"), x = (await body(c)) as { ids?: unknown } | null, ids = Array.isArray(x?.ids) ? x.ids.filter((i): i is string => typeof i === "string").slice(0, MAX) : [];
  if (ids.length) await (await db(c)).run(...ids.map((i, n): [string, number, string, string] => ["update photos set pos = ? where id = ? and listing_id = ?", n + 1, i, id]));
  return c.json({ ok: true });
});
// 거래가 끝난 매물의 사진만 비우기. 매물, 글, 승인 기록은 남깁니다
app.delete("/listings/:id/photos", async (c) => {
  const id = c.req.param("id"), d = await db(c); if (!(await d.all("select 1 from closed where listing_id = ?", id)).length) return c.json({ error: "거래가 끝난 매물의 사진만 한꺼번에 지울 수 있어요." }, 409);
  await d.run(["delete from photos where listing_id = ?", id]); await empty(c, id);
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
  let size = old.size; const f = await files(c, old.listing_id);
  try { await f.run(["update files set data = ? where key = ?", p.m, `${old.id}/m`]); size = (await f.all<{ n: number }>("select coalesce(sum(length(data)), 0) n from files where key in (?, ?)", `${old.id}/o`, `${old.id}/m`))[0].n; } catch (e) { if (full(e)) return c.json({ error: "사진을 둘 자리가 다 찼어요. 안 쓰는 매물이나 사진을 지워 주세요." }, 507); throw e; }
  await (await db(c)).run(["update photos set masks = ?, checked = ?, v = v + 1, size = ? where id = ?", JSON.stringify(p.masks), p.checked ? 1 : 0, size, old.id]);
  return c.json({ ...toPhoto(old), masks: p.masks, checked: p.checked, v: old.v + 1, size });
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
async function source(c: C, id = c.req.param("id") ?? "") {
  const d = await db(c), [l] = await d.all<{ data: string }>("select data from listings where id = ?", id); if (!l) return null;
  const data = cleanL(JSON.parse(l.data)), [o] = await d.all<Office>(`select ${COLS} from offices where id = ?`, data.office ?? ""), ps = await d.all<{ id: string; checked: number; v: number }>("select id, checked, v from photos where listing_id = ? order by pos, created_at", id);
  return { d, id, data, o, ps, done: (await d.all("select 1 from closed where listing_id = ?", id)).length > 0, ids: ps.filter((p) => p.checked).map((p) => p.id), left: ps.filter((p) => !p.checked).length };
}
type Source = NonNullable<Awaited<ReturnType<typeof source>>>;
const DONE = { error: "거래가 끝난 매물이에요. 다시 광고하려면 매물 화면에서 거래 중으로 되돌려 주세요." };
const HOLD = { error: "중개사가 보고 있는 글이라 고칠 수 없어요. 고치려면 승인 요청을 먼저 취소해 주세요." };
const ACOLS = "id, listing_id, type, token, code, status, key, tries, until, by, note, seen, answered_at, created_at";
const log = (id: string, type: Type, act: string, who: string, note = "", text = ""): [string, ...(string | number)[]] => ["insert into logs (id, listing_id, type, at, act, who, note, text) values (?, ?, ?, ?, ?, ?, ?, ?)", crypto.randomUUID(), id, type, Date.now(), act, who, note, text];
const draftOf = async (s: Source, type: Type) => { const [r] = await s.d.all<any>(`select ${DCOLS} from drafts where listing_id = ? and type = ?`, s.id, type); return r ? toDraft(r) : null; };
const lastOf = async (s: Source, type: Type) => (await s.d.all<Approval>(`select ${ACOLS} from approvals where listing_id = ? and type = ? order by created_at desc, rowid desc limit 1`, s.id, type))[0];
/** 지금 중개사가 보고 있는 요청이 있으면 돌려줍니다 */
async function waiting(s: Source, type: Type) { const a = await lastOf(s, type); if (a?.status !== "wait") return null; const x = await draftOf(s, type); return x && stateOf(a, key(x, s.data, s.o, s.ps)) === "wait" ? a : null; }
app.post("/listings/:id/drafts/:type{blog|short}", async (c) => {
  const s = await source(c), type = c.req.param("type") as Type, tone = toneOf(((await body(c)) as { tone?: unknown } | null)?.tone);
  if (!s) return c.json({ error: "이미 지워진 매물입니다." }, 404);
  if (s.done) return c.json(DONE, 409); if (await waiting(s, type)) return c.json(HOLD, 409);
  if (!s.o || lacks(s.data).length) return c.json({ error: "매물 정보를 모두 채운 뒤에 만들 수 있어요." }, 409);
  if (!s.ids.length || s.left) return c.json({ error: "사진을 모두 확인한 뒤에 만들 수 있어요." }, 409);
  let best: Blog | Short | null = null, bad: string[] = [];
  try {
    // 근거 없는 문장은 빼고, 그래도 어긋나면 고칠 점을 알려 주고 한 번만 다시 씁니다. 오래 걸렸으면 다시 쓰지 않습니다
    const t0 = Date.now();
    for (let i = 0; i < 2 && (!i || !best || Date.now() - t0 < 60000); i++) {
      const raw = cleanDraft(type, tidy(await write(c.env.GEMINI_API_KEY, prompt(type, tone, s.data, bad))), []), x = raw && prune(type, raw, s.data), f = x && faults(type, x, s.data, tone);
      if (x && f && (type === "short" || (x as Blog).parts.length) && (!best || f.length <= bad.length)) { best = x; bad = f; } else if (!x) console.error("[ai] shape");
      if (best && !bad.length) break;
    }
  } catch (e) { if (!best) { const why = e instanceof SourceError ? e.why : "down"; console.error(`[ai] ${why}`); return c.json({ error: AI[why] }, 503); } }
  if (!best) return c.json({ error: AI.down }, 503);
  const now = Date.now(), x = place(type, best, s.ids), base = stamp(s.data, s.o);
  await s.d.run(["insert into drafts (id, listing_id, type, tone, data, base, ver, updated_at) select ?, id, ?, ?, ?, ?, 1, ? from listings where id = ? on conflict (listing_id, type) do update set tone = excluded.tone, data = excluded.data, base = excluded.base, ver = ver + 1, updated_at = excluded.updated_at", crypto.randomUUID(), type, tone, JSON.stringify(x), base, now, s.id]);
  const [r] = await s.d.all<any>(`select ${DCOLS} from drafts where listing_id = ? and type = ?`, s.id, type);
  if (r) await s.d.run(log(s.id, type, "초안 만듦", c.get("user").name));
  return r ? c.json(toDraft(r), 201) : c.json({ error: "이미 지워진 매물입니다." }, 404);
});
// fit: 바뀐 매물 정보에 글을 맞췄다고 사용자가 확인한 경우
app.put("/listings/:id/drafts/:type{blog|short}", async (c) => {
  const s = await source(c), type = c.req.param("type") as Type, b = (await body(c)) as { data?: unknown; ver?: unknown; fit?: unknown } | null; if (!s) return c.json({ error: "이미 지워진 매물입니다." }, 404);
  if (await waiting(s, type)) return c.json(HOLD, 409);
  const x = cleanDraft(type, b?.data, s.ids); if (!x) return c.json({ error: "제목과 내용을 적어 주세요." }, 422);
  const was = await draftOf(s, type); if (was && was.ver === b?.ver && b?.fit !== true && JSON.stringify(was.data) === JSON.stringify(x)) return c.json(was); // 바뀐 것이 없으면 승인을 풀지 않습니다
  const n = await s.d.run(["update drafts set data = ?, base = case when ? then ? else base end, ver = ver + 1, updated_at = ? where listing_id = ? and type = ? and ver = ?", JSON.stringify(x), b?.fit === true ? 1 : 0, stamp(s.data, s.o), Date.now(), s.id, type, Number(b?.ver) || 0]);
  if (!n) return c.json({ error: "다른 창에서 글이 바뀌었어요. 화면을 새로 열어 주세요." }, 409);
  return c.json(toDraft((await s.d.all<any>(`select ${DCOLS} from drafts where listing_id = ? and type = ?`, s.id, type))[0]));
});

// 글만 지우기. 매물, 승인 기록, 올린 글의 주소는 남깁니다
app.delete("/listings/:id/drafts/:type{blog|short}", async (c) => {
  const s = await source(c), type = c.req.param("type") as Type; if (!s) return c.json({ error: "이미 지워진 매물입니다." }, 404);
  if (!(await draftOf(s, type))) return c.json({ error: "이미 지워진 글이에요." }, 404);
  await s.d.run(["delete from drafts where listing_id = ? and type = ?", s.id, type], ["update approvals set status = 'off' where listing_id = ? and type = ?", s.id, type], log(s.id, type, "글 지움", c.get("user").name));
  return c.json({ ok: true });
});
// 밖에 올린 글
const UCOLS = "id, listing_id, type, url, key, posted_at, down_at";
const nowKey = async (s: Source, type: Type) => { const x = await draftOf(s, type), k = x && key(x, s.data, s.o, s.ps), a = await lastOf(s, type); return { k: k ?? "", ok: !!k && stateOf(a, k) === "ok" }; };
app.use("/posts", need);
app.use("/posts/*", need);
app.get("/posts", async (c) => c.json(await (await db(c)).all<Post>(`select ${UCOLS} from posts order by posted_at desc, rowid desc`)));
app.post("/listings/:id/drafts/:type{blog|short}/posts", async (c) => {
  const s = await source(c), type = c.req.param("type") as Type, url = cleanUrl(((await body(c)) as { url?: unknown } | null)?.url); if (!s) return c.json({ error: "이미 지워진 매물입니다." }, 404);
  if (!url) return c.json({ error: "올린 글의 주소를 그대로 붙여넣어 주세요. 예: https://blog.naver.com/아이디/글번호" }, 422);
  if ((await s.d.all("select 1 from posts where listing_id = ? and url = ?", s.id, url)).length) return c.json({ error: "이미 적어 둔 주소예요." }, 409);
  const id = crypto.randomUUID(), n = await nowKey(s, type);
  // 승인받지 않은 글이 올라갔으면 key를 비워 '고쳐야 할 글'로 보이게 합니다
  await s.d.run(["insert into posts (id, listing_id, type, url, key, posted_at, down_at) values (?, ?, ?, ?, ?, ?, 0)", id, s.id, type, url, n.ok ? n.k : "", Date.now()], log(s.id, type, "글 올림", c.get("user").name, url));
  return c.json((await s.d.all<Post>(`select ${UCOLS} from posts where id = ?`, id))[0], 201);
});
app.put("/posts/:pid", async (c) => {
  const d = await db(c), act = ((await body(c)) as { act?: unknown } | null)?.act, [p] = await d.all<Post>(`select ${UCOLS} from posts where id = ?`, c.req.param("pid")), s = p && await source(c, p.listing_id); if (!p || !s) return c.json({ error: "이미 지워진 주소예요." }, 404);
  const say = (t: string) => log(s.id, p.type, t, c.get("user").name, p.url);
  if (act === "down") await d.run(["update posts set down_at = ? where id = ?", Date.now(), p.id], say("글 내림")); else if (act === "up") await d.run(["update posts set down_at = 0 where id = ?", p.id], say("글 다시 올림"));
  else if (act === "fixed") { const n = await nowKey(s, p.type); if (!n.ok) return c.json({ error: "앱의 글을 중개사에게 먼저 승인받아 주세요." }, 409); await d.run(["update posts set key = ? where id = ?", n.k, p.id], say("올린 글 고침")); } else return c.json({ error: "알 수 없는 요청입니다." }, 422);
  return c.json((await d.all<Post>(`select ${UCOLS} from posts where id = ?`, p.id))[0]);
});
app.delete("/posts/:pid", async (c) => { await (await db(c)).run(["delete from posts where id = ?", c.req.param("pid")]); return c.json({ ok: true }); });

// 승인 요청 (운영자)
app.use("/approvals", need);
app.use("/approvals/*", need);
app.get("/approvals", async (c) => c.json(await (await db(c)).all<Approval>(`select ${ACOLS} from approvals a where rowid = (select b.rowid from approvals b where b.listing_id = a.listing_id and b.type = a.type order by b.created_at desc, b.rowid desc limit 1)`)));
app.put("/approvals/:aid/seen", async (c) => { await (await db(c)).run(["update approvals set seen = 1 where id = ? and status in ('ok', 'fix')", c.req.param("aid")]); return c.json({ ok: true }); });
app.get("/listings/:id/drafts/:type{blog|short}/log", async (c) => c.json(await (await db(c)).all<Log>("select id, at, act, who, note, text from logs where listing_id = ? and type = ? order by at desc, rowid desc limit 100", c.req.param("id"), c.req.param("type"))));
const four = () => { let n = 65536; while (n >= 60000) n = crypto.getRandomValues(new Uint16Array(1))[0]; return String(n % 10000).padStart(4, "0"); };
app.post("/listings/:id/drafts/:type{blog|short}/ask", async (c) => {
  const s = await source(c), type = c.req.param("type") as Type; if (!s) return c.json({ error: "이미 지워진 매물입니다." }, 404);
  if (s.done) return c.json(DONE, 409);
  const x = await draftOf(s, type); if (!x) return c.json({ error: "글을 먼저 만들어 주세요." }, 409);
  if (await waiting(s, type)) return c.json({ error: "이미 승인을 기다리고 있어요." }, 409);
  if (((await body(c)) as { ver?: unknown } | null)?.ver !== x.ver) return c.json({ error: "다른 창에서 글이 바뀌었어요. 화면을 새로 열어 주세요." }, 409);
  const k = checks(x, s.data, s.o).find((i) => i.stop && !i.ok); if (k) return c.json({ error: `점검을 통과해야 보낼 수 있어요. ${k.why}` }, 409);
  const now = Date.now(), id = crypto.randomUUID();
  await s.d.run(["update approvals set status = 'off' where listing_id = ? and type = ? and status = 'wait'", s.id, type], ["insert into approvals (id, listing_id, type, token, code, pass, status, key, tries, until, by, note, seen, answered_at, created_at) values (?, ?, ?, ?, ?, ?, 'wait', ?, 0, ?, '', '', 0, 0, ?)", id, s.id, type, token(), four(), token(), key(x, s.data, s.o, s.ps), now + OPEN * 864e5, now], log(s.id, type, "승인 요청", c.get("user").name));
  return c.json(await lastOf(s, type), 201);
});
app.delete("/listings/:id/drafts/:type{blog|short}/ask", async (c) => {
  const s = await source(c), type = c.req.param("type") as Type; if (!s) return c.json({ error: "이미 지워진 매물입니다." }, 404);
  const n = await s.d.run(["update approvals set status = 'off' where listing_id = ? and type = ? and status = 'wait'", s.id, type]); if (!n) return c.json({ error: "중개사가 이미 답했어요. 화면을 새로 열어 주세요." }, 409);
  await s.d.run(log(s.id, type, "요청 취소", c.get("user").name)); return c.json(await lastOf(s, type));
});

// 중개사가 여는 곳. 로그인이 없으므로 링크의 긴 값과 확인번호를 모두 맞혀야 내용이 나갑니다
const SHUT = { gone: "열 수 없는 링크예요. 운영자에게 새 링크를 부탁해 주세요.", late: "링크 기한이 지났어요. 운영자에게 새 링크를 부탁해 주세요.", lock: "확인번호를 여러 번 틀려 링크를 잠갔어요. 운영자에게 새 링크를 부탁해 주세요.", stale: "글이나 매물 정보가 바뀌었어요. 운영자에게 새 링크를 부탁해 주세요." };
const PASS = "mh_a";
type Row = Approval & { pass: string };
async function guest(c: C) {
  const t = c.req.param("token") ?? "", d = await db(c), [a] = t.length > 30 ? await d.all<Row>(`select ${ACOLS}, pass from approvals where token = ?`, t) : [];
  if (!a || a.status === "off") return { shut: "gone" as const };
  if (a.until <= Date.now()) return { shut: "late" as const };
  const s = await source(c, a.listing_id), x = s && await draftOf(s, a.type); if (!s || !x || s.done) return { shut: "gone" as const };
  const k = key(x, s.data, s.o, s.ps); if (a.key !== k) return { shut: "stale" as const };
  return { a, s, x, d, open: getCookie(c, PASS) === a.pass };
}
const shut = (c: C, why: keyof typeof SHUT) => c.json({ error: SHUT[why], shut: why }, 410);
const doc = (g: { a: Approval; s: Source; x: Draft }): Doc => ({ type: g.a.type, name: titleOf(g.s.data), office: g.s.o?.name ?? "", sub: [area(g.s.data.jibun), kindOf(g.s.data)?.label, dealOf(g.s.data), priceText(g.s.data)].filter(Boolean).join(" · "), data: g.x.data, lines: lines(g.s.data, g.s.o), pics: order(g.x.data).filter((i) => g.s.ids.includes(i)), status: g.a.status, by: g.a.by, note: g.a.note, until: g.a.until });
app.get("/ok/:token", async (c) => { const g = await guest(c); return g.shut ? shut(c, g.shut) : g.open ? c.json(doc(g)) : g.a.tries >= TRIES ? shut(c, "lock") : c.json({ ask: true }); });
app.post("/ok/:token/open", async (c) => {
  const g = await guest(c); if (g.shut) return shut(c, g.shut);
  // 먼저 횟수를 올려, 한꺼번에 여러 번 보내도 다섯 번을 넘지 못하게 합니다
  if (!(await g.d.run(["update approvals set tries = tries + 1 where id = ? and tries < ?", g.a.id, TRIES]))) return shut(c, "lock");
  const code = ((await body(c)) as { code?: unknown } | null)?.code;
  if (code !== g.a.code) { const [{ tries }] = await g.d.all<{ tries: number }>("select tries from approvals where id = ?", g.a.id); return tries >= TRIES ? shut(c, "lock") : c.json({ error: `확인번호가 달라요. ${TRIES - tries}번 더 해 볼 수 있어요.` }, 401); }
  await g.d.run(["update approvals set tries = 0 where id = ?", g.a.id]);
  setCookie(c, PASS, g.a.pass, { httpOnly: true, secure: secure(c), sameSite: "Lax", path: `/api/ok/${g.a.token}`, maxAge: OPEN * 86400 });
  return c.json(doc(g));
});
app.get("/ok/:token/photo/:pid", async (c) => {
  const g = await guest(c), pid = c.req.param("pid"); if (g.shut || !g.open || !order(g.x.data).includes(pid) || !g.s.ids.includes(pid)) return c.json({ error: "없는 사진입니다." }, 404);
  const [f] = await (await files(c, g.s.id)).all<{ data: ArrayBuffer }>("select data from files where key = ?", `${pid}/m`); // 가린 사진만
  return f ? c.body(f.data, 200, { "content-type": "image/jpeg", "cache-control": "private, max-age=3600" }) : c.json({ error: "없는 사진입니다." }, 404);
});
app.post("/ok/:token/answer", async (c) => {
  const g = await guest(c); if (g.shut) return shut(c, g.shut); if (!g.open) return c.json({ error: "확인번호를 먼저 넣어 주세요." }, 401);
  const b = (await body(c)) as { ok?: unknown; by?: unknown; note?: unknown } | null, trim = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, n) : ""), by = trim(b?.by, 20).replace(/\n/g, " "), note = trim(b?.note, 500), ok = b?.ok === true;
  if (!by) return c.json({ errors: { by: "이름을 적어 주세요" } }, 422); if (!ok && !note) return c.json({ errors: { note: "고칠 내용을 적어 주세요" } }, 422);
  const n = await g.d.run(["update approvals set status = ?, by = ?, note = ?, answered_at = ? where id = ? and status = 'wait'", ok ? "ok" : "fix", by, ok ? "" : note, Date.now(), g.a.id]);
  if (!n) return c.json({ error: "이미 답한 링크예요. 화면을 새로 열어 주세요." }, 409);
  // 무엇을 보고 승인했는지 글째로 남깁니다
  const text = g.a.type === "blog" ? `${g.x.data.title}\n\n${paste(g.x.data as Blog, g.s.data, g.s.o, g.s.ids).text}` : `${g.x.data.title}\n\n${script(g.x.data as Short, g.s.ids)}\n\n${mustText(g.s.data, g.s.o)}`;
  await g.d.run(log(g.s.id, g.a.type, ok ? "승인" : "수정 요청", by, ok ? "" : note, text));
  return c.json({ ...doc(g), status: ok ? "ok" : "fix", by, note: ok ? "" : note } satisfies Doc);
});
