import { DurableObject } from "cloudflare:workers";
import { app, type Env } from "./app.ts";
import type { Statement, Value } from "./store.ts";

/** 앱의 모든 데이터가 든 SQLite. 배포할 때 자동으로 만들어져 따로 준비할 것이 없습니다. */
export class Data extends DurableObject {
  all(sql: string, values: Value[]) { return this.ctx.storage.sql.exec(sql, ...values).toArray(); }
  run(list: Statement[]) {
    return this.ctx.storage.transactionSync(() => {
      for (const [sql, ...values] of list) this.ctx.storage.sql.exec(sql, ...values);
      return Number(this.ctx.storage.sql.exec("select changes() as n").one().n);
    });
  }
}

type Bindings = Omit<Env, "DB"> & { DATA: DurableObjectNamespace<Data> };
export default {
  fetch(req: Request, env: Bindings, ctx: ExecutionContext) {
    const data = env.DATA.get(env.DATA.idFromName("main"), { locationHint: "apac" });
    const DB: Env["DB"] = { key: env.DATA, all: async (sql, ...v) => (await data.all(sql, v)) as any, run: async (...list) => await data.run(list) };
    return app.fetch(req, { ...env, DB }, ctx);
  },
};
