import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { app } from "../worker/app.ts";
import type { Store } from "../worker/store.ts";
import { check, clean, fullAddr } from "../shared/office.ts";
import { cleanMasks, cleanMeta, hasExif, strip } from "../shared/photo.ts";
import { isArea, looksReg, match, names, split, toBroker } from "../shared/broker.ts";
import { clean as cleanL, lacks, lines, won } from "../shared/listing.ts";
import { banned, caption, checks, cleanDraft, extra, facts, paste, place, prompt, prune, script, strange, timing } from "../shared/draft.ts";
import { key, stateOf } from "../shared/approval.ts";
import { cleanUrl, placeOf, postState } from "../shared/post.ts";
import { lotOf, plain, read, toData } from "../shared/ledger.ts";
import { caret, tel } from "../shared/tel.ts";

const O = "https://app.test", good = { name: "망원하늘 공인중개사사무소", rep: "김하늘", reg: "11440-2024-00001", tel: "02-555-0142", addr: "서울 마포구 망원동 1-1" };
const lite = new DatabaseSync(":memory:");
const bin = (v: any[]) => v.map((x) => (x instanceof ArrayBuffer ? new Uint8Array(x) : x)); // node:sqlite는 ArrayBuffer를 바로 받지 않습니다
const lite2 = (lite: DatabaseSync): Store => ({
  key: lite,
  all: async (sql, ...v) => lite.prepare(sql).all(...bin(v)) as any,
  run: async (...list) => { lite.exec("begin"); try { let n = 0; for (const [sql, ...v] of list) n = Number(lite.prepare(sql).run(...bin(v)).changes); lite.exec("commit"); return n; } catch (e) { lite.exec("rollback"); throw e; } },
});
const DB = lite2(lite);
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
  assert.deepEqual(await (await call("/me", { env: { DB: env.DB } })).json(), { ready: false, missing: ["GOOGLE_CLIENT_ID", "GOOGLE_LOGIN_SECRET", "ADMIN_EMAILS"], secretShape: false, newSecret: false, user: null });
  assert.equal((await call("/auth/google", { env: { DB: env.DB } })).headers.get("location"), "/login?e=ready");
});
test("로그인하지 않으면 사무소를 볼 수 없다", async () => assert.equal((await call("/offices")).status, 401));
test("state가 다르면 거절한다", async () => assert.equal((await call("/auth/google/callback?code=1&state=bad", { cookie: "mh_o=good" })).headers.get("location"), "/login?e=again"));
test("운영자 목록에 없거나 확인되지 않은 이메일은 거절한다", async () => {
  who = { ...who, email: "other@test.kr" }; assert.equal((await login()).headers.get("location"), "/login?e=who");
  who = { ...who, email: "boss@test.kr", email_verified: false }; assert.equal((await login()).headers.get("location"), "/login?e=who");
  who = { ...who, email_verified: true };
});
test("보안 비밀번호가 틀리면 따로 알려 준다", async () => {
  const was = globalThis.fetch; globalThis.fetch = (async () => Response.json({ error: "invalid_client" }, { status: 401 })) as any;
  assert.equal((await login()).headers.get("location"), "/login?e=secret");
  globalThis.fetch = (async () => Response.json({ error: "invalid_grant" }, { status: 400 })) as any;
  assert.equal((await login()).headers.get("location"), "/login?e=fail"); globalThis.fetch = was;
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

test("전화번호에 줄표를 자동으로 넣는다", () => {
  for (const [a, b] of [["02", "02"], ["025550142", "02-555-0142"], ["0255501", "02-555-01"], ["0212345678", "02-1234-5678"], ["01012345678", "010-1234-5678"], ["0311234567", "031-123-4567"], ["15880000", "1588-0000"], ["050712345678", "0507-1234-5678"], ["010-1234-5678999", "010-1234-5678"], ["전화 02)555-0142", "02-555-0142"]]) assert.equal(tel(a), b, a);
  assert.equal(caret("02-5", "02-555-0142"), 4); assert.equal(caret("", "02-1"), 0);
});
test("우편번호와 상세 주소를 저장하고, 전에 만든 표에도 칸을 더한다", async () => {
  const old = new DatabaseSync(":memory:"); old.exec("create table offices (id text primary key, name text not null, rep text not null, reg text not null, reg_key text not null unique, tel text not null, addr text not null, memo text not null default '', created_by text not null, created_at integer not null, updated_at integer not null)");
  old.exec("insert into offices values ('a','옛 사무소','김','1-2345','12345','02-555-0142','서울 어딘가','','u',1,1)");
  const e2 = { ...env, DB: lite2(old) }; who = { ...who, email: "boss@test.kr" };
  const a = await call("/auth/google", { env: e2 }), st = a.headers.get("set-cookie")!.split(";")[0], state = new URL(a.headers.get("location")!).searchParams.get("state");
  const ck = /mh_s=[^;]+/.exec((await call(`/auth/google/callback?code=1&state=${state}`, { cookie: st, env: e2 })).headers.get("set-cookie")!)![0];
  const list = await (await call("/offices", { cookie: ck, env: e2 })).json() as any; assert.equal(list[0].name, "옛 사무소"); assert.equal(list[0].zip, "");
  const r = await (await call("/offices", { method: "POST", cookie: ck, env: e2, body: { ...good, tel: "025550142", zip: "04001", addr2: "1층" } })).json() as any;
  assert.deepEqual([r.tel, r.zip, r.addr2], ["02-555-0142", "04001", "1층"]); assert.equal(fullAddr(r), "(04001) 서울 마포구 망원동 1-1, 1층");
  assert.equal(clean({ ...good, zip: "12" }).zip, "");
});

const apt = { kind: "apt", deal: "month", jibun: "서울 마포구 망원동 1-1", dong: "101", ho: "1203", floor: "12", price: "5000", rent: "80", area: "59.94", ledger: "ok", total: "15", approved: "2010-05-20", rooms: "3", baths: "2", move: "now", parkBy: "home", park: "1.2", dir: "남", dirBase: "거실", fee: "flat", feeWon: "12", inc: "1,3", a1: "10", a3: "2", src: "의뢰인에게 확인", checked: "2026-12-30", office: "o" };
const L = (x: object = {}) => cleanL({ ...apt, ...x }), need = (x: object) => lacks(L(x)).map((l) => l.k), line = (x: object, k: string) => Object.fromEntries(lines(L(x)))[k];
test("매물 종류마다 필요한 항목만 묻는다", () => {
  assert.deepEqual(need({}), []); assert.deepEqual(need({ rent: "" }), ["rent"]); assert.deepEqual(need({ ledger: "" }), ["ledger"]); assert.deepEqual(need({ jibun: "서울 마포구 망원동" }), ["jibun"]);
  assert.deepEqual(need({ kind: "shop", rooms: "", fee: "" }), []); assert.deepEqual(need({ kind: "house", floor: "" }), []); assert.deepEqual(need({ kind: "house", jibun: "서울 마포구 망원동", hideLot: "1" }), []);
  assert.deepEqual(lacks(cleanL({ kind: "land", deal: "sale" })).map((l) => l.k), ["office", "jibun", "price", "area", "jimok", "src"]);
  assert.deepEqual(need({ hideFloor: "1", floor: "" }), ["band"]);
  // 다가구는 지번을 가릴 수 없고 층도 적는다. 건물 전체를 파는 매매만 층이 없다
  assert.deepEqual(need({ kind: "multi", jibun: "서울 마포구 망원동", hideLot: "1", floor: "" }), ["jibun", "floor"]); assert.deepEqual(need({ kind: "multi", deal: "sale", floor: "" }), []);
  assert.equal(line({ kind: "multi", dong: "", hideLot: "1", hideFloor: "1", band: "중" }, "소재지"), "서울 마포구 망원동 1-1 중층"); assert.equal(line({ kind: "multi", deal: "sale", dong: "" }, "소재지"), "서울 마포구 망원동 1-1");
});
test("정액 관리비가 월 10만 원 이상이면 비목별 금액과 합계를 본다", () => {
  assert.deepEqual(need({ a3: "" }), ["inc"]); assert.deepEqual(need({ a3: "3" }), ["inc"]); assert.deepEqual(need({ inc: "", feeUnknown: "1" }), []); assert.deepEqual(need({ feeWon: "9.9", inc: "" }), []); assert.deepEqual(need({ fee: "avg", feeWon: "20", inc: "" }), []);
});
test("광고에 나갈 소재지는 종류와 의뢰인 뜻을 따르고 호수는 빠진다", () => {
  assert.equal(line({}, "소재지"), "서울 마포구 망원동 1-1 101동 12층"); assert.equal(line({ hideFloor: "1", band: "고" }, "소재지"), "서울 마포구 망원동 1-1 101동 고층");
  assert.equal(line({ kind: "house", hideLot: "1" }, "소재지"), "서울 마포구 망원동"); assert.equal(line({ kind: "shop", floor: "지하 1층" }, "소재지"), "서울 마포구 망원동 지하 1층"); assert.equal(line({ kind: "land", jibun: "경기 양평군 서종면 문호리 산 12" }, "소재지"), "경기 양평군 서종면 문호리");
  assert.equal(line({ kind: "land", jibun: "경기 군포시 산본동 1-1" }, "소재지"), "경기 군포시 산본동");
  assert.ok(!JSON.stringify(lines(L())).includes("1203")); assert.equal(line({ ledger: "bad" }, "매물 종류"), "공동주택(아파트) · 위반건축물");
  assert.equal(line({}, "가격"), "보증금 5,000만 원 / 월세 80만 원"); assert.equal(won("35000"), "3억 5,000만 원"); assert.equal(won("12.5"), "12.5만 원"); assert.equal(line({}, "관리비"), "월 12만 원 · 일반(공용)관리비 10만 원, 수도료 2만 원");
});
test("매물을 저장하고 고치고 지우며, 매물이 있는 사무소는 못 지운다", async () => {
  assert.equal((await call("/listings", { cookie: "" })).status, 401); cookie = /mh_s=[^;]+/.exec((await login()).headers.get("set-cookie")!)![0];
  const o = await (await call("/offices", { method: "POST", body: good })).json() as any;
  assert.equal((await call("/listings", { method: "POST", body: {} })).status, 422); assert.equal((await call("/listings", { method: "POST", body: { ...apt, office: "없는곳" } })).status, 422); assert.equal((await call("/listings", { method: "POST", body: { ...apt, office: o.id, floor: "20" } })).status, 422);
  const r = await call("/listings", { method: "POST", body: { kind: "apt", deal: "sale", office: o.id, hack: "x" } }); assert.equal(r.status, 201); const l = await r.json() as any; assert.equal(l.data.hack, undefined);
  assert.equal((await call(`/offices/${o.id}`, { method: "DELETE" })).status, 409); assert.equal((await (await call("/offices")).json() as any).length, 1);
  assert.equal((await call(`/listings/${l.id}`, { method: "PUT", body: { ...apt, office: o.id } })).status, 200); assert.equal((await (await call("/listings")).json() as any)[0].data.rent, "80");
  await call(`/listings/${l.id}`, { method: "DELETE" }); assert.equal((await call(`/listings/${l.id}`, { method: "PUT", body: { ...apt, office: o.id } })).status, 404); assert.equal((await call(`/offices/${o.id}`, { method: "DELETE" })).status, 200);
});

const S = (a: string) => { const x = split(a); return [x.addr, x.addr2]; };
test("공공자료 주소를 상세 주소와 나눈다", () => {
  assert.deepEqual(S("경상북도 경산시 서상길 26 , 가동 103호"), ["경상북도 경산시 서상길 26", "가동 103호"]); assert.deepEqual(S("경상북도 경산시 대학로44길 5"), ["경상북도 경산시 대학로44길 5", ""]);
  assert.deepEqual(S("울산광역시 중구 곽남길 40 (남외동)"), ["울산광역시 중구 곽남길 40 (남외동)", ""]); assert.deepEqual(S("경상북도 경산시 경청로217길 11-12 , 101호 (백천동)"), ["경상북도 경산시 경청로217길 11-12 (백천동)", "101호"]);
  assert.deepEqual(S("경상북도 경산시 진량읍 공단2로3길 18-5"), ["경상북도 경산시 진량읍 공단2로3길 18-5", ""]); assert.deepEqual(S("경기도 어디 산 1"), ["경기도 어디 산 1", ""]);
});
test("불러온 사무소를 이름 일부, 대표, 길 이름으로 거른다", () => {
  const l = [["제일하늘공인중개사사무소", "김"], ["하늘 공인중개사사무소", "이순"], ["바다부동산", "하늘이"]].map(([medOfficeNm, rprsvNm]) => toBroker({ medOfficeNm, rprsvNm, estblRegNo: "1", lctnRoadNmAddr: "서울 마포구 망원로 1" }));
  assert.deepEqual(match(l, "하늘").map((b) => b.rep), ["이순", "김", "하늘이"]); assert.equal(match(l, "하늘공인 망원로").length, 2); assert.equal(match(l, "없음").length, 0); assert.equal(match(l, " ").length, 3);
  assert.ok(isArea("경상남도") && isArea("서울특별시 마포구") && !isArea("서울특별시 종로구")); assert.ok(names("하늘").includes("하늘공인중개사사무소")); assert.deepEqual(names("하늘공인중개사사무소"), ["하늘공인중개사사무소"]); assert.ok(looksReg("가31-11-289") && !looksReg("1등부동산"));
});
test("공공자료를 로그인한 사람에게만 주고, 실패하면 인증키 없이 까닭을 알린다", async () => {
  const was = globalThis.fetch, KEY = "se+cret/key=="; let asked = "", reply = () => Response.json({ header: { resultCode: "00" }, body: { items: { item: [{ medOfficeNm: "하늘", estblRegNo: "1-1", insttNm: "x" }] }, totalCount: "1" } }); const e = { ...env, DATA_GO_KR_KEY: encodeURIComponent(KEY) };
  assert.equal((await call("/brokers?area=서울특별시 마포구", { cookie: "", env: e })).status, 401); cookie = /mh_s=[^;]+/.exec((await login()).headers.get("set-cookie")!)![0];
  globalThis.fetch = (async (u: any) => { asked = String(u); return reply(); }) as any;
  try {
    assert.equal((await (await call("/brokers?area=서울특별시 마포구&p=2", { env: e })).json() as any).rows[0].name, "하늘"); const q = new URL(asked).searchParams; assert.equal(q.get("serviceKey"), KEY); assert.equal(q.get("instt_nm"), "서울특별시 마포구"); assert.equal(q.get("pageNo"), "2");
    assert.equal((await call("/brokers?area=없는곳", { env: e })).status, 400); assert.equal((await call("/brokers?q=가", { env: e })).status, 400); assert.equal((await (await call("/brokers?q=하늘", { env: e })).json() as any).total, 1); assert.equal((await call("/brokers?q=하늘")).status, 503);
    for (const r of [() => new Response("<OpenAPI_ServiceResponse><returnReasonCode>30</returnReasonCode></OpenAPI_ServiceResponse>"), () => { throw new Error(`fail ${asked}`); }]) { reply = r as any; const x = await call("/brokers?q=하늘", { env: e }), t = await x.text(); assert.equal(x.status, 503); assert.ok(!t.includes("cret")); }
    reply = () => Response.json({ header: { resultCode: "03" } }); assert.equal((await (await call("/brokers?q=하늘", { env: e })).json() as any).total, 0);
  } finally { globalThis.fetch = was; }
});

const jpg = (...b: number[]) => Uint8Array.from([0xff, 0xd8, 0xff, ...b, ...Array(200).fill(7)]);
test("사진의 원본과 가린 사진을 함께 보관하고, 매물을 지우면 같이 지운다", async () => {
  const dbs = new Map<string, DatabaseSync>(), FILES = (id: string) => { if (!dbs.has(id)) dbs.set(id, new DatabaseSync(":memory:")); return lite2(dbs.get(id)!); }, e = { ...env, FILES };
  cookie = /mh_s=[^;]+/.exec((await login()).headers.get("set-cookie")!)![0]; const l = await (await call("/listings", { method: "POST", body: { kind: "apt", deal: "sale" } })).json() as any;
  const send = (path: string, method: string, o: Uint8Array, m: Uint8Array, x: object = {}, ck = cookie) => app.request(`${O}/api${path}`, { method, headers: { cookie: ck, origin: O, "x-photo": JSON.stringify({ w: 800, h: 600, n: o.length, masks: [[0.1, 0.1, 0.2, 0.2]], ...x }) }, body: new Blob([o as any, m as any]) }, e);
  const A = jpg(0xdb, 1), M = jpg(0xdb, 2), up = `/listings/${l.id}/photos`, none = new Uint8Array();
  assert.equal((await send(up, "POST", A, M, {}, "")).status, 401); const r = await send(up, "POST", A, M); assert.equal(r.status, 201); const p = await r.json() as any; assert.equal(p.checked, false);
  assert.equal((await send(up, "POST", jpg(0xe1, 0, 10), M)).status, 422, "위치 정보가 남은 사진"); assert.equal((await send(up, "POST", none, M)).status, 422); assert.equal((await send(up, "POST", A, Uint8Array.from([1, 2, 3]))).status, 422); assert.equal((await send("/listings/none/photos", "POST", A, M)).status, 404);
  const get = async (k: string, ck = cookie) => { const x = await call(`/photos/${p.id}/${k}`, { env: e, cookie: ck }); return [x.status, x.headers.get("cache-control"), new Uint8Array(await x.arrayBuffer())] as const; };
  assert.deepEqual((await get("o"))[2], A); const m = await get("m"); assert.deepEqual(m[2], M); assert.match(m[1]!, /private/); assert.equal((await get("o", ""))[0], 401); assert.equal((await get("x"))[0], 404);
  const N = jpg(0xdb, 3), u = await (await send(`/photos/${p.id}`, "PUT", none, N, { checked: true, masks: [] })).json() as any; assert.deepEqual([u.checked, u.v, u.masks], [true, 2, []]); assert.deepEqual((await get("m"))[2], N); assert.deepEqual((await get("o"))[2], A);
  const q = await (await send(up, "POST", A, M)).json() as any; await call(up, { method: "PUT", env: e, body: { ids: [q.id, p.id] } }); assert.deepEqual((await (await call("/photos", { env: e })).json() as any).map((x: any) => x.id), [q.id, p.id]);
  await call(`/photos/${q.id}`, { method: "DELETE", env: e }); assert.equal(dbs.get(l.id)!.prepare("select count(*) as n from files").get()!.n, 2);
  for (let i = 0; i < 19; i++) await send(up, "POST", A, M); assert.equal((await send(up, "POST", A, M)).status, 409);
  // 용량은 바꾼 사진까지 셈하고, 사진만 비우기는 거래가 끝난 매물에서만 된다
  const ps = await (await call("/photos", { env: e })).json() as any[]; assert.equal(ps.length, 20); assert.ok(ps.every((x) => x.size === A.length + M.length));
  const other = await (await call("/listings", { method: "POST", body: { kind: "apt", deal: "sale" } })).json() as any; await send(`/listings/${other.id}/photos`, "POST", A, M);
  assert.equal((await call(up, { method: "DELETE", env: e, cookie: "" })).status, 401); assert.equal((await call(up, { method: "DELETE", env: e })).status, 409); await call(`/listings/${l.id}/done`, { method: "PUT", body: { done: true } });
  assert.equal((await call(up, { method: "DELETE", env: e })).status, 200); assert.deepEqual((await (await call("/photos", { env: e })).json() as any[]).map((x) => x.listing_id), [other.id]); assert.equal(dbs.get(other.id)!.prepare("select count(*) as n from files").get()!.n, 2); assert.ok((await (await call("/listings")).json() as any[]).some((x) => x.id === l.id)); await call(`/listings/${other.id}`, { method: "DELETE", env: e });
  await send(up, "POST", A, M); await call(`/listings/${l.id}`, { method: "DELETE", env: e }); assert.equal(dbs.get(l.id)!.prepare("select count(*) as n from files").get()!.n, 0); assert.equal((await get("m"))[0], 404);
});
test("가린 자리는 사진 안으로 맞추고 이상한 값은 버린다", () => {
  assert.deepEqual(cleanMasks([[-0.1, 0.5, 0.3, 0.9], [0.5, 0.5, 0.001, 0.2], ["a", 1, 1, 1], [0, 0, NaN, 1], "x"]), [[0, 0.5, 0.2, 0.5]]); assert.deepEqual(cleanMasks("x"), []); assert.equal(cleanMeta({ w: 0, h: 1, n: 1 }), null);
});
test("사진에 남은 찍은 곳·기기 정보를 떼어 낸다", () => {
  const body = [0xff, 0xdb, 0, 3, 9, 0xff, 0xda, 0, 2, 1, 2, 3], dirty = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 3, 5, 0xff, 0xe1, 0, 4, 8, 8, 0xff, 0xed, 0, 2, ...body]).buffer; assert.equal(hasExif(dirty), true);
  const c = strip(dirty); assert.equal(hasExif(c), false); assert.deepEqual([...new Uint8Array(c)], [0xff, 0xd8, 0xff, 0xe0, 0, 3, 5, ...body]);
});
test("새 로그인 키는 모양이 맞을 때만 쓰고, 옛 키를 지워도 된다", async () => {
  const good = "GOCSPX-" + "a".repeat(28), get = async (x: object) => (await call("/me", { cookie: "", env: { ...env, ...x } })).json() as Promise<Record<string, unknown>>;
  assert.equal((await get({ GOOGLE_LOGIN_SECRET: good })).newSecret, true);
  assert.deepEqual(await get({ GOOGLE_LOGIN_SECRET: good, GOOGLE_CLIENT_SECRET: undefined }), { ready: true, missing: [], secretShape: true, newSecret: true, user: null });
  const bad = await get({ GOOGLE_LOGIN_SECRET: "****abcd" }); assert.equal(bad.newSecret, false); assert.equal(bad.ready, true);
});
const full = cleanL({ kind: "apt", deal: "month", office: "o9", name: "하늘아파트", jibun: "서울 마포구 망원동 123-45", road: "서울 마포구 월드컵로 99", dong: "101", ho: "777", floor: "7", total: "15", price: "35000", rent: "80", area: "59.94", ledger: "ok", approved: "2018-05-21", rooms: "3", baths: "1", move: "now", parkBy: "home", park: "1.1", dir: "남", dirBase: "거실", fee: "flat", feeWon: "7", src: "현장에서 확인", checked: "2027-01-01", point: "망원역 걸어서 7분", memo: "비밀메모 010-9999-8888" });
test("근거 없는 문장만 빼고 나머지는 남긴다", () => {
  const x = prune("blog", { title: "t", tags: [], parts: [{ h: "", p: "거실 기준 남향이에요. 엘리베이터가 있어 편리해요. 총 15층이에요.\n\n18평이에요.", pics: [] }, { h: "h", p: "역세권이에요.", pics: [] }] }, full) as any;
  assert.deepEqual(x.parts.map((p: any) => p.p), ["거실 기준 남향이에요. 총 15층이에요."]);
});
const office = { id: "o9", ...good, reg: "11440-2024-00099", zip: "", addr2: "", memo: "" } as any;
test("AI에는 지번, 호수, 도로명, 메모, 사무소 정보를 보내지 않는다", () => {
  assert.deepEqual(lacks(full), []); const p = prompt("blog", "talk", full), s = p.user + p.system;
  for (const x of ["123-45", "777", "월드컵로", "비밀메모", "010-9999", "망원하늘", "0142"]) assert.ok(!s.includes(x), x);
  for (const x of ["마포구 망원동", "하늘아파트", "59.94㎡", "3억 5,000만 원", "망원역 걸어서 7분"]) assert.ok(s.includes(x), x);
  assert.ok(!facts(cleanL({ ...full, hideFloor: "1", band: "중" })).includes("7층"));
});
test("부풀린 표현과 없는 숫자를 찾는다", () => {
  assert.deepEqual(banned("최고층 15층").length, 0); assert.equal(banned("역세권 급매, 최고의 집").length, 3);
  assert.deepEqual(strange("보증금 3억 5,000만 원, 월세 80만 원, 전용 59.94㎡, 7층, 2018년 5월 21일", full), []); assert.deepEqual(strange("18평, 도보 7분, 1.1대", full), ["18"]);
  assert.deepEqual(extra("엘리베이터로 오르내려요. 망원역 걸어서 7분", full), ["엘리베이터"]); assert.deepEqual(extra("베란다를 넓혔어요", cleanL({ ...full, point: "베란다 확장" })), []);
});
test("대본 시간은 늘 30초이고 사진은 빠짐없이 들어간다", () => {
  for (const n of [1, 5, 8]) assert.equal(timing(Array.from({ length: n }, (_, i) => ({ pic: "", sec: 0, cap: "a", say: "가".repeat(i * 7) }))).reduce((a, s) => a + s.sec, 0), 30);
  const b = { title: "t", tags: [], parts: Array.from({ length: 6 }, () => ({ h: "h", p: "p", pics: [] })) };
  for (const n of [1, 5, 6, 7, 20]) { const ids = Array.from({ length: n }, (_, i) => `p${i}`); assert.deepEqual((place("blog", b, ids) as any).parts.flatMap((p: any) => p.pics), ids); }
});
test("초안을 만들고 고치고, 정보가 바뀌면 알려 준다", async () => {
  await login().then((r) => { cookie = /mh_s=[^;]+/.exec(r.headers.get("set-cookie")!)![0]; });
  const o = await (await call("/offices", { method: "POST", body: office })).json() as any, data = { ...full, office: o.id }, l = await (await call("/listings", { method: "POST", body: data })).json() as any, url = `/listings/${l.id}/drafts/blog`;
  assert.equal((await call(url, { method: "POST", body: {} })).status, 409); // 사진 없음
  lite.exec(`insert into photos values ('ph1','${l.id}',1,10,10,'[]',1,1,1,1),('ph2','${l.id}',2,10,10,'[]',0,1,1,1)`);
  assert.equal((await call(url, { method: "POST", body: {} })).status, 409); // 확인 안 한 사진
  lite.exec("update photos set checked = 1"); const was = globalThis.fetch, e2 = { ...env, GEMINI_API_KEY: "k" };
  assert.equal((await call(url, { method: "POST", body: {} })).status, 503); // 키 없음
  const long = "이 집은 거실 기준 남향입니다. ".repeat(30), ans = (p: string) => ({ title: "망원동 아파트 월세", parts: Array.from({ length: 6 }, (_, i) => ({ h: i ? "소제목" : "", p })), tags: ["#망원동 아파트", "월세"] });
  const sent: any[] = [], reply = (...list: [number, any][]) => { globalThis.fetch = (async (_: any, i: any) => { sent.push([String(_), JSON.parse(i.body), i.headers]); const [st, x] = list.shift()!; return Response.json(st === 200 ? { candidates: [{ content: { parts: [{ text: JSON.stringify(x) }] } }] } : x, { status: st }); }) as any; };
  reply([200, { ...ans(long), title: "역세권 아파트" }], [200, ans(long)]); const r = await call(url, { method: "POST", body: { tone: "info" }, env: e2 }); assert.equal(r.status, 201); const d = await r.json() as any;
  assert.equal(sent.length, 2); assert.match(sent[1][1].contents[0].parts[0].text, /"역세권" 표현을 빼라/); assert.ok(!sent[0][0].includes("key=")); assert.equal(sent[0][2]["x-goog-api-key"], "k");
  assert.deepEqual([d.tone, d.ver, d.data.tags, d.data.parts.flatMap((p: any) => p.pics)], ["info", 1, ["망원동아파트", "월세"], ["ph1", "ph2"]]);
  const all = (x: any, v = data) => checks(x, cleanL(v), { ...office, id: o.id }).filter((k) => !k.ok).map((k) => k.t.slice(0, 6)); assert.deepEqual(all(d), []);
  reply([503, {}], [429, {}], [200, ans(long)]); assert.equal((await call(url, { method: "POST", body: {}, env: e2 })).status, 201); assert.match(sent.at(-1)[0], /flash-lite/);
  reply([429, {}], [503, {}], [429, {}]); assert.match((await (await call(url, { method: "POST", body: {}, env: e2 })).json() as any).error, /횟수/);
  reply([400, { error: { details: [{ reason: "API_KEY_INVALID" }] } }]); assert.match((await (await call(url, { method: "POST", body: {}, env: e2 })).json() as any).error, /통하지/); globalThis.fetch = was;
  d.data.title = "고친 제목"; d.data.parts[0].pics = ["ph2", "nope"]; assert.equal((await call(url, { method: "PUT", body: { data: d.data, ver: 1 } })).status, 409);
  const u = await (await call(url, { method: "PUT", body: { data: d.data, ver: 2 } })).json() as any; assert.deepEqual([u.data.title, u.ver, u.data.parts[0].pics], ["고친 제목", 3, ["ph2"]]);
  const now = { ...data, rent: "85" }; await call(`/listings/${l.id}`, { method: "PUT", body: now }); assert.deepEqual(all(u, now), ["글을 만든 "]);
  const fit = await (await call(url, { method: "PUT", body: { data: u.data, ver: 3, fit: true } })).json() as any; assert.deepEqual(all(fit, now), []);
  const out = paste(fit.data, cleanL(now), office, ["ph1", "ph2"]); assert.match(out.text, /등록번호: 11440-2024-00099/); assert.equal(out.html.split("[사진 1]").length, 2); assert.ok(!out.html.includes("[사진 2]")); assert.ok(!out.text.includes("777"));
  assert.equal((await call(`/listings/${l.id}`, { method: "DELETE", env: { ...env, FILES: () => lite2(new DatabaseSync(":memory:")) } })).status, 200); assert.equal((await (await call("/drafts")).json() as any).length, 0);
});
test("붙여넣을 글에 태그를 심을 수 없고, 숏폼 설명에도 표시사항이 들어간다", () => {
  const b = cleanDraft("blog", { title: "t", parts: [{ h: "<img src=x>", p: "<script>1</script>", pics: [] }], tags: [] }, []) as any; assert.ok(!/<script|<img/.test(paste(b, full, office, []).html));
  const s = cleanDraft("short", { title: "영상", scenes: [{ cap: "가", say: "나", pic: "p" }], tags: ["월세"] }, ["p"]) as any; assert.match(script(s, ["p"]), /0~30초\) · 사진 1/); assert.match(caption(s, full, office), /등록번호.*[\s\S]*#월세/); assert.equal(cleanDraft("short", {}, []), null);
});
test("승인 링크: 번호 확인, 승인, 바뀌면 풀림, 잠금, 취소, 기한", async () => {
  const o = await (await call("/offices", { method: "POST", body: { ...office, reg: "11440-2024-00077" } })).json() as any, data = { ...full, office: o.id }, l = await (await call("/listings", { method: "POST", body: data })).json() as any, url = `/listings/${l.id}/drafts/blog`, fs = lite2(new DatabaseSync(":memory:")), e = { ...env, FILES: () => fs };
  lite.exec(`insert into photos values ('pa','${l.id}',1,10,10,'[]',1,1,1,1),('pb','${l.id}',2,10,10,'[]',1,1,1,1)`);
  const body = { title: "망원동 월세", parts: [{ h: "", p: "거실 기준 남향입니다.", pics: ["pa"] }], tags: ["월세"] };
  lite.prepare("insert into drafts values (?,?,?,?,?,?,1,1)").run("dx", l.id, "blog", "info", JSON.stringify(body), "old");
  const ask = (ver: number) => call(`${url}/ask`, { method: "POST", body: { ver } }), P = (t: string, p: string, b?: unknown, ck = "") => call(`/ok/${t}${p}`, { method: b === undefined ? "GET" : "POST", body: b, cookie: ck, env: e }), put = (data: unknown, ver: number, fit = false) => call(url, { method: "PUT", body: { data, ver, fit } });
  assert.match((await (await ask(1)).json() as any).error, /점검/); // 매물 정보와 맞지 않는 글은 보낼 수 없음
  const d = await (await put(body, 1, true)).json() as any; assert.equal((await ask(1)).status, 409);
  const a = await (await ask(d.ver)).json() as any; assert.match(a.code, /^\d{4}$/); assert.equal(a.pass, undefined); assert.equal((await ask(d.ver)).status, 409); assert.equal((await put({ ...body, title: "몰래" }, d.ver)).status, 409);
  // 번호를 넣기 전에는 아무 내용도 나가지 않음
  assert.deepEqual(await (await P(a.token, "")).json(), { ask: true }); assert.equal((await P(a.token, "/photo/pa")).status, 404); assert.equal((await P(a.token, "/answer", { ok: true, by: "김" })).status, 401); assert.equal((await P("x".repeat(43), "")).status, 410);
  const no = a.code === "0000" ? "1111" : "0000"; assert.match((await (await P(a.token, "/open", { code: no })).json() as any).error, /4번/);
  const r = await P(a.token, "/open", { code: a.code }), ck = r.headers.get("set-cookie")!; assert.equal(r.status, 200); assert.match(ck, /HttpOnly/i); assert.match(ck, new RegExp(`Path=/api/ok/${a.token}`)); const c1 = ck.split(";")[0], seen = JSON.stringify(await r.json());
  for (const x of ["777", "비밀메모", "월드컵로", a.token, a.code]) assert.ok(!seen.includes(x), x); assert.ok(seen.includes("02-555-0142"));
  await P(a.token, "", undefined, c1); await fs.run(["create table if not exists files (key text primary key, data blob not null)"], ["insert into files values ('pa/m', ?)", new ArrayBuffer(4)], ["insert into files values ('pa/o', ?)", new ArrayBuffer(8)], ["insert into files values ('pb/m', ?)", new ArrayBuffer(4)]);
  assert.equal((await (await P(a.token, "/photo/pa", undefined, c1)).arrayBuffer()).byteLength, 4); assert.equal((await P(a.token, "/photo/pb", undefined, c1)).status, 404); // 글에 없는 사진
  assert.equal((await P(a.token, "/answer", { ok: false, by: "이하늘" }, c1)).status, 422); assert.equal((await P(a.token, "/answer", { ok: true }, c1)).status, 422);
  assert.equal((await P(a.token, "/answer", { ok: true, by: "이하늘" }, c1)).status, 200); assert.equal((await P(a.token, "/answer", { ok: false, by: "이하늘", note: "x" }, c1)).status, 409);
  const now = async (dd = data) => { const ap = (await (await call("/approvals")).json() as any[]).find((x) => x.listing_id === l.id), dr = (await (await call("/drafts")).json() as any[]).find((x) => x.listing_id === l.id), ps = (await (await call("/photos")).json() as any[]), of = (await (await call("/offices")).json() as any[]).find((x) => x.id === o.id); return stateOf(ap, key(dr, cleanL(dd), of, ps)); };
  assert.equal(await now(), "ok"); assert.equal((await (await put(body, d.ver)).json() as any).ver, d.ver); assert.equal(await now(), "ok"); // 바뀐 것 없는 저장
  lite.exec("update photos set v = 2 where id = 'pb'"); assert.equal(await now(), "ok"); lite.exec("update photos set v = 2 where id = 'pa'"); assert.equal(await now(), "stale"); // 쓴 사진만 봄
  const b = await (await ask(d.ver)).json() as any; assert.equal(await now(), "wait"); assert.equal((await P(a.token, "", undefined, c1)).status, 410);
  await call(`/listings/${l.id}`, { method: "PUT", body: { ...data, rent: "90" } }); assert.match((await (await P(b.token, "/open", { code: b.code })).json() as any).error, /바뀌었어요/); await call(`/listings/${l.id}`, { method: "PUT", body: data });
  await Promise.all(Array.from({ length: 9 }, () => P(b.token, "/open", { code: b.code === "0000" ? "1111" : "0000" }))); assert.equal(await now(), "lock"); assert.equal((await P(b.token, "/open", { code: b.code })).status, 410);
  const f = await (await ask(d.ver)).json() as any, c2 = (await P(f.token, "/open", { code: f.code })).headers.get("set-cookie")!.split(";")[0]; await P(f.token, "/answer", { ok: false, by: "이하늘", note: "관리비를 고쳐 주세요" }, c2); assert.equal(await now(), "fix"); assert.equal((await put({ ...body, title: "고침" }, d.ver)).status, 200);
  const g = await (await ask(d.ver + 1)).json() as any; assert.equal((await call(`${url}/ask`, { method: "DELETE" })).status, 200); assert.equal(await now(), "none"); assert.equal((await P(g.token, "")).status, 410);
  const h = await (await ask(d.ver + 1)).json() as any; lite.exec(`update approvals set until = 1 where id = '${h.id}'`); assert.equal(await now(), "late"); assert.equal((await P(h.token, "/open", { code: h.code })).status, 410);
  const logs = await (await call(`${url}/log`)).json() as any[]; assert.deepEqual(logs.filter((x) => x.text).map((x) => [x.act, x.who, x.note]), [["수정 요청", "이하늘", "관리비를 고쳐 주세요"], ["승인", "이하늘", ""]]); assert.match(logs.at(-2).text + logs.find((x) => x.act === "승인").text, /망원동 월세[\s\S]*등록번호/);
  assert.equal((await call("/approvals", { cookie: "" })).status, 401); await call(`/listings/${l.id}`, { method: "DELETE", env: e }); assert.equal((await (await call("/approvals")).json() as any[]).length, 0); assert.equal((lite.prepare("select count(*) n from logs").get() as any).n, 0);
});
test("올린 글 주소를 다듬고 웹 주소가 아니면 받지 않는다", () => {
  assert.equal(cleanUrl(" blog.naver.com/abc/123 "), "https://blog.naver.com/abc/123"); assert.equal(cleanUrl("[네이버 블로그] 제목\nhttps://m.blog.naver.com/abc/1"), "https://m.blog.naver.com/abc/1");
  for (const x of ["javascript:alert(1)", "안녕", "", null, "http://localhost/a", "https://u:p@a.com/", "data:text/html,a.b"]) assert.equal(cleanUrl(x), null, String(x));
  assert.deepEqual(["https://blog.naver.com/a", "https://x.tistory.com/1", "https://youtu.be/a", "https://www.a.co.kr/b", "https://notnaver.com/"].map(placeOf), ["네이버", "티스토리", "유튜브", "a.co.kr", "notnaver.com"]);
});
test("글 지우기, 올린 글 고치기와 내리기, 거래 완료", async () => {
  const o = await (await call("/offices", { method: "POST", body: { ...office, reg: "11440-2024-00066" } })).json() as any, data = { ...full, office: o.id }, l = await (await call("/listings", { method: "POST", body: data })).json() as any, url = `/listings/${l.id}/drafts/blog`, e = { ...env, FILES: () => lite2(new DatabaseSync(":memory:")) };
  lite.exec(`insert into photos values ('qa','${l.id}',1,10,10,'[]',1,1,1,1)`); const body = { title: "망원동 월세", parts: [{ h: "", p: "거실 기준 남향입니다.", pics: ["qa"] }], tags: [] };
  const seed = () => lite.prepare("insert into drafts values (?,?,?,?,?,?,1,1)").run(crypto.randomUUID(), l.id, "blog", "info", JSON.stringify(body), "old"), put = async (d: unknown, ver: number, fit = false) => (await (await call(url, { method: "PUT", body: { data: d, ver, fit } })).json() as any).ver;
  const approve = async (ver: number) => { const a = await (await call(`${url}/ask`, { method: "POST", body: { ver } })).json() as any, ck = (await call(`/ok/${a.token}/open`, { method: "POST", body: { code: a.code }, cookie: "", env: e })).headers.get("set-cookie")!.split(";")[0]; assert.equal((await call(`/ok/${a.token}/answer`, { method: "POST", body: { ok: true, by: "김" }, cookie: ck, env: e })).status, 200); return a; };
  const one = async () => { const g = async (p: string) => await (await call(p)).json() as any[], p = (await g("/posts"))[0], x = (await g("/drafts")).find((i) => i.listing_id === l.id), li = (await g("/listings")).find((i) => i.id === l.id); return postState(p, !!li.done, x && key(x, li.data, (await g("/offices")).find((i) => i.id === o.id), await g("/photos"))); }, act = (a: string, id: string) => call(`/posts/${id}`, { method: "PUT", body: { act: a } });
  seed(); let v = await put(body, 1, true); await approve(v);
  assert.equal((await call(`${url}/posts`, { method: "POST", body: { url: "javascript:1" } })).status, 422); const p = await (await call(`${url}/posts`, { method: "POST", body: { url: "blog.naver.com/a/1" } })).json() as any; assert.equal((await call(`${url}/posts`, { method: "POST", body: { url: "https://blog.naver.com/a/1" } })).status, 409);
  assert.equal(await one(), "live"); v = await put({ ...body, title: "고침" }, v); assert.equal(await one(), "edit"); assert.equal((await act("fixed", p.id)).status, 409); await approve(v); assert.equal((await act("fixed", p.id)).status, 200); assert.equal(await one(), "live");
  // 글을 지워도 주소와 승인 기록은 남고, 열려 있던 링크는 닫힘
  v = await put(body, v); const w = await (await call(`${url}/ask`, { method: "POST", body: { ver: v } })).json() as any; assert.equal((await call(url, { method: "DELETE" })).status, 200); assert.equal((await call(url, { method: "DELETE" })).status, 404); assert.equal((await call(`/ok/${w.token}`, { cookie: "" })).status, 410); assert.equal(await one(), "live");
  const logs = await (await call(`${url}/log`)).json() as any[]; assert.equal(logs[0].act, "글 지움"); assert.equal(logs.filter((x) => x.act === "승인" && x.text).length, 2);
  seed(); v = await put(body, 1, true); const q = await (await call(`${url}/ask`, { method: "POST", body: { ver: v } })).json() as any;
  assert.equal((await call(`/listings/${l.id}/done`, { method: "PUT", body: { done: true } })).status, 200); assert.equal(await one(), "take"); assert.equal((await call(`/ok/${q.token}`, { cookie: "" })).status, 410); assert.equal((await call(`${url}/ask`, { method: "POST", body: { ver: v } })).status, 409); assert.equal((await call(url, { method: "POST", body: {} })).status, 409);
  assert.match((await (await call(`/listings/${l.id}`, { method: "DELETE", env: e })).json() as any).error, /내리지 않은 글이 1개/); await act("down", p.id); assert.equal(await one(), "down");
  await call(`/listings/${l.id}/done`, { method: "PUT", body: { done: false } }); await act("up", p.id); assert.equal(await one(), "edit"); await act("down", p.id);
  for (const x of ["/posts", `/posts/${p.id}`]) assert.equal((await call(x, { cookie: "", method: x === "/posts" ? "GET" : "DELETE" })).status, 401);
  assert.equal((await call(`/listings/${l.id}`, { method: "DELETE", env: e })).status, 200); assert.equal((await (await call("/posts")).json() as any[]).length, 0);
});
test("건축물대장에서 층수, 승인일, 주차, 전용면적을 찾고 모르는 값은 비워 둔다", async () => {
  assert.deepEqual(lotOf("서울 마포구 망원동 1-12"), { plat: "0", bun: "0001", ji: "0012" }); assert.deepEqual(lotOf("경기 양평군 서종면 문호리 산 12"), { plat: "1", bun: "0012", ji: "0000" }); assert.equal(lotOf("서울 마포구 망원동"), null);
  assert.equal(plain("제101동"), plain("101 동")); assert.equal(plain("B101호"), "B101");
  const T = (id: string, dongNm: string, x = {}) => ({ mgmBldrgstPk: id, bldNm: "하늘", dongNm, regstrGbCd: "2", mainAtchGbCd: 0, grndFlrCnt: 15, useAprDay: "20180521", ...x }), E = (o: object) => ({ mgmBldrgstPk: "u", dongNm: "101동", hoNm: "1203호", exposPubuseGbCd: "1", mainAtchGbCd: "0", flrGbCd: "20", flrNo: 12, area: 59.94, ...o });
  const two = [T("a", "101동"), T("b", "102동"), T("c", "관리동", { mainAtchGbCd: "1" })], r = read(two, [{ totPkngCnt: 300 }], [E({}), E({ exposPubuseGbCd: "2", area: 20 })], "101", "1203");
  assert.deepEqual(toData(r.list[0], r.unit), { total: "15", approved: "2018-05-21", park: "300", parkBy: "all", area: "59.94", floor: "12" }); assert.equal(r.list.length, 1); assert.equal(r.list[0].shared, true);
  assert.equal(read(two, [], [E({}), E({ mgmBldrgstPk: "u2", dongNm: "102동" })], "", "1203").why, "many"); assert.equal(read(two, [], [], "", "").list.length, 2); assert.equal(read(two, [], [], "", "9").why, "none");
  const home = read([T("h", "", { regstrGbCd: "1", useAprDay: " ", grndFlrCnt: 0, indrAutoUtcnt: 1, oudrAutoUtcnt: 2 })], [], [], "", "201"); assert.equal(home.why, "single"); assert.deepEqual(toData(home.list[0], home.unit), { park: "3", parkBy: "all" });
  assert.equal(read([T("s", "")], [], [E({ dongNm: " ", flrGbCd: "10", flrNo: 1 })], "", "1203").unit!.floor, "B1");
  // 진짜 자료에서 본 모양: 건물명에 동이 들어 있음, 동 칸에 건물명이 또 있음, 주차 0
  assert.deepEqual(read([T("1", "219", { bldNm: "대치아파트219동" }), T("2", "대림빌라", { bldNm: "대림빌라" }), T("3", "9", { bldNm: "하늘" })], [], []).list.map((b) => b.name), ["대림빌라", "대치아파트219동", "하늘 9동"]);
  const solo = [T("s", "대림빌라", { bldNm: "대림빌라" })], su = [E({ dongNm: "대림빌라" })]; assert.equal(read(solo, [], su, "가", "1203").unit!.area, "59.94"); assert.equal(read(two, [], [E({})], "109", "1203").why, "none");
  // 서버: 로그인, 주소 확인, 호수 표기를 바꿔 다시 찾기, 활용신청 안내
  const was = globalThis.fetch, asked: string[] = [], e = { ...env, DATA_GO_KR_KEY: "se/cret" }, P = "/ledger?bcode=1144012300&jibun=" + encodeURIComponent("서울 마포구 망원동 1-12") + "&dong=101&ho=1203"; assert.equal((await call(P, { cookie: "", env: e })).status, 401);
  let deny = false; const body = (item: object[]) => Response.json({ response: { header: { resultCode: "00" }, body: { items: item.length ? { item } : "", totalCount: item.length } } });
  globalThis.fetch = (async (u: any) => { const x = new URL(String(u)); asked.push(x.pathname.split("/").pop() + (x.searchParams.get("hoNm") ?? "")); assert.equal(x.searchParams.get("sigunguCd"), "11440"); assert.equal(x.searchParams.get("bjdongCd"), "12300"); assert.equal(x.searchParams.get("ji"), "0012"); return deny ? new Response("Forbidden", { status: 403 }) : body(x.pathname.endsWith("TitleInfo") && !x.pathname.includes("Recap") ? two : x.searchParams.get("hoNm") === "1203" ? [E({ hoNm: "1203" })] : []); }) as any;
  try {
    const x = await (await call(P, { env: e })).json() as any; assert.equal(x.unit.area, "59.94"); assert.ok(asked.includes("getBrExposPubuseAreaInfo1203호") && asked.includes("getBrExposPubuseAreaInfo1203"));
    assert.equal((await call("/ledger?bcode=1&jibun=x", { env: e })).status, 422); deny = true; const d = await call(P, { env: e }), t = await d.text(); assert.equal(d.status, 503); assert.match(t, /활용신청/); assert.ok(!t.includes("cret"));
  } finally { globalThis.fetch = was; }
});
