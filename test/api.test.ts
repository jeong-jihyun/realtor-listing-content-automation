import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { app } from "../worker/app.ts";
import type { Store } from "../worker/store.ts";
import { check, clean } from "../shared/office.ts";

const O = "https://app.test", good = { name: "망원하늘 공인중개사사무소", rep: "김하늘", reg: "11440-2024-00001", tel: "02-555-0142", addr: "서울 마포구 망원동 1-1" };
const lite = new DatabaseSync(":memory:");
const DB: Store = {
  key: lite,
  all: async (sql, ...v) => lite.prepare(sql).all(...v) as any,
  run: async (...list) => { lite.exec("begin"); try { let n = 0; for (const [sql, ...v] of list) n = Number(lite.prepare(sql).run(...v).changes); lite.exec("commit"); return n; } catch (e) { lite.exec("rollback"); throw e; } },
};
let env: any, cookie = "", who = { sub: "g1", name: "운영자", email: "Boss@test.kr", email_verified: true };
const call = (path: string, o: { method?: string; body?: unknown; cookie?: string; origin?: string | null; env?: any } = {}) =>
  app.request(`${O}/api${path}`, { method: o.method, body: o.body === undefined ? undefined : JSON.stringify(o.body), headers: { cookie: o.cookie ?? cookie, ...(o.origin === null ? {} : { origin: o.origin ?? O }) } }, o.env ?? env);
const real = globalThis.fetch;
before(async () => {
  env = { DB, GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "sec", ADMIN_EMAILS: "boss@test.kr" };
  globalThis.fetch = (async (u: any) => Response.json(String(u).includes("/token") ? { access_token: "x" } : who)) as any;
});
after(() => { globalThis.fetch = real; });
async function login() {
  const a = await call("/auth/google"), st = a.headers.get("set-cookie")!.split(";")[0], state = new URL(a.headers.get("location")!).searchParams.get("state");
  return call(`/auth/google/callback?code=1&state=${state}`, { cookie: st });
}

test("키가 없으면 로그인 준비 중으로 안내한다", async () => {
  assert.deepEqual(await (await call("/me", { env: { DB: env.DB } })).json(), { ready: false, user: null });
  assert.equal((await call("/auth/google", { env: { DB: env.DB } })).headers.get("location"), "/login?e=ready");
});
test("로그인하지 않으면 사무소를 볼 수 없다", async () => assert.equal((await call("/offices")).status, 401));
test("state가 다르면 거절한다", async () => assert.equal((await call("/auth/google/callback?code=1&state=bad", { cookie: "mh_o=good" })).headers.get("location"), "/login?e=again"));
test("운영자 목록에 없거나 확인되지 않은 이메일은 거절한다", async () => {
  who = { ...who, email: "other@test.kr" }; assert.equal((await login()).headers.get("location"), "/login?e=who");
  who = { ...who, email: "boss@test.kr", email_verified: false }; assert.equal((await login()).headers.get("location"), "/login?e=who");
  who = { ...who, email_verified: true };
});
test("운영자는 로그인된다", async () => {
  const r = await login(), s = r.headers.get("set-cookie")!; assert.equal(r.headers.get("location"), "/");
  cookie = /mh_s=[^;]+/.exec(s)![0]; assert.match(s, /mh_s=.*HttpOnly/i); assert.match(s, /Secure/);
  assert.equal((await (await call("/me")).json() as any).user.email, "boss@test.kr");
});
test("다른 사이트에서 온 변경 요청은 막는다", async () => {
  assert.equal((await call("/offices", { method: "POST", body: good, origin: "https://evil.test" })).status, 403);
  assert.equal((await call("/offices", { method: "POST", body: good, origin: null })).status, 403);
});
test("사무소를 등록하고 고치고 지운다", async () => {
  const r = await call("/offices", { method: "POST", body: good }); assert.equal(r.status, 201); const { id } = await r.json() as any;
  assert.equal((await call("/offices", { method: "POST", body: { ...good, reg: "11440 2024 00001" } })).status, 409);
  assert.equal((await call(`/offices/${id}`, { method: "PUT", body: { ...good, rep: "이하늘" } })).status, 200);
  assert.equal((await (await call("/offices")).json() as any)[0].rep, "이하늘");
  const bad = await call("/offices", { method: "POST", body: { name: "가나" } }); assert.equal(bad.status, 422); assert.deepEqual(Object.keys((await bad.json() as any).errors).sort(), ["addr", "reg", "rep", "tel"]);
  await call(`/offices/${id}`, { method: "DELETE" }); assert.equal((await (await call("/offices")).json() as any).length, 0);
  assert.equal((await call(`/offices/${id}`, { method: "PUT", body: good })).status, 404);
});
test("운영자 목록에서 빠지면 로그인해 있어도 막힌다", async () => assert.equal((await call("/offices", { env: { ...env, ADMIN_EMAILS: "new@test.kr" } })).status, 401));
test("로그아웃하면 전에 쓰던 쿠키가 통하지 않는다", async () => { await call("/auth/logout", { method: "POST" }); assert.equal((await call("/offices")).status, 401); });
test("전화번호와 등록번호 모양", () => {
  for (const tel of ["02-555-0142", "0212345678", "010-1234-5678", "1588-0000", "031-123-4567"]) assert.equal(check(clean({ ...good, tel })).tel, undefined, tel);
  for (const tel of ["", "12", "전화"]) assert.ok(check(clean({ ...good, tel })).tel, tel);
  assert.equal(check(clean({ ...good, reg: "가1234-567" })).reg, undefined); assert.ok(check(clean({ ...good, reg: "등록번호없음" })).reg);
});
