import { Hono, type Context, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { check, clean, regKey, type Office } from "../shared/office.ts";
import { clean as cleanL, wrong, type Listing } from "../shared/listing.ts";
import { PAGE, isArea, looksReg, names, toBroker, type Broker } from "../shared/broker.ts";
import { SourceError, ask, type Why } from "./brokers.ts";
import type { Store } from "./store.ts";

export type Env = { DB: Store; GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string; ADMIN_EMAILS?: string; DATA_GO_KR_KEY?: string };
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
  c.header("cache-control", "no-store");
  c.header("x-content-type-options", "nosniff");
});
app.onError((e, c) => { console.error(e.message); return c.json({ error: "잠시 문제가 생겼습니다. 조금 뒤 다시 해 주세요." }, 500); });
app.notFound((c) => c.json({ error: "없는 주소입니다." }, 404));

app.get("/me", async (c) => { const u = ready(c.env) ? await me(c) : null; return c.json({ ready: ready(c.env), missing: missing(c.env), secretShape: shaped(c.env), user: u && { name: u.name, email: u.email } }); });

// 임시: 진짜 자료가 사무소 칸에 맞는지 건수로 봅니다
app.get("/broker-check", async (c) => {
  const t = Date.now(), area = c.req.query("a") ?? "", p = c.req.query("p") ?? "1"; if (!isArea(area)) return c.json({ error: "지역" }, 400);
  const r = await ask(c.env.DATA_GO_KR_KEY, { instt_nm: area, numOfRows: String(PAGE), pageNo: p }), l = r.rows.map(toBroker), ms = Date.now() - t, e = l.map((b) => [b, check(clean({ ...b }))] as const), n = (k: string) => e.filter(([, x]) => k in x);
  return c.json({ total: r.total, got: l.length, ms, notel: l.filter((b) => !b.tel).length, badtel: n("tel").filter(([b]) => b.tel).map(([b]) => b.tel).slice(0, 8), badreg: n("reg").length, regs: n("reg").map(([b]) => b.reg).slice(0, 8), badname: n("name").length, badrep: n("rep").length, badaddr: n("addr").length, nosplit: l.filter((b) => !b.addr2).length, odd: l.filter((b) => !/\d/.test(b.addr) || b.addr.length > 60 || b.addr2.length > 40).map((b) => b.addr + "|" + b.addr2).slice(0, 8), some: l.slice(0, 4).map((b) => b.addr + "|" + b.addr2) });
});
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
app.delete("/listings/:id", async (c) => { await (await db(c)).run(["delete from listings where id = ?", c.req.param("id")]); return c.json({ ok: true }); });
