import { DurableObject } from "cloudflare:workers";
import { app, type Env } from "./app.ts";
import type { Statement, Value } from "./store.ts";

/** 앱의 모든 데이터가 든 SQLite. 배포할 때 자동으로 만들어져 따로 준비할 것이 없습니다. */
export class Data extends DurableObject {
  all(sql: string, values: Value[]) { return this.ctx.storage.sql.exec(sql, ...values).toArray(); }
  clear() { return this.ctx.storage.deleteAll(); }
  run(list: Statement[]) {
    return this.ctx.storage.transactionSync(() => {
      for (const [sql, ...values] of list) this.ctx.storage.sql.exec(sql, ...values);
      return Number(this.ctx.storage.sql.exec("select changes() as n").one().n);
    });
  }
}

type Bindings = Omit<Env, "DB" | "FILES"> & { DATA: DurableObjectNamespace<Data> };
export default {
  fetch(req: Request, env: Bindings, ctx: ExecutionContext) {
    const at = (name: string) => env.DATA.get(env.DATA.idFromName(name), { locationHint: "apac" }), open = (name: string): Env["DB"] => { const d = at(name); return { key: env.DATA, all: async (sql, ...v) => (await d.all(sql, v)) as any, run: async (...list) => await d.run(list) }; };
    // 사진은 매물마다 저장소를 따로 둡니다. 저장소 하나의 크기 한도(무료 1GB)에 걸리지 않게 하려는 것입니다
    return app.fetch(req, { ...env, DB: open("main"), FILES: (id: string) => ({ ...open(`photos:${id}`), clear: async () => { await at(`photos:${id}`).clear(); } }) }, ctx);
  },
};
