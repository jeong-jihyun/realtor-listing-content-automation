// 구글 Gemini 호출. 키는 서버에서만 쓰고 화면이나 기록에 남기지 않습니다.
import { SourceError, type Why } from "./brokers.ts";
// 앞의 것이 실패하거나 20초 안에 답하지 않으면 다음 것도 부르고, 먼저 온 답을 씁니다. 모델이 없어지면 여기 이름만 바꾸세요
const MODELS = ["gemini-3.8-flash", "gemini-3-flash-preview", "gemini-3.5-flash-lite"], WAIT = 20000, LIMIT = 75000;
type Ask = { system: string; user: string; schema: object };
async function one(m: string, key: string, p: Ask, signal: AbortSignal): Promise<{ x: unknown } | { why: Why }> {
  const no = (why: Why, s: string) => { if (!signal.aborted) console.error(`[ai] ${m} ${s}`); return { why }; };
  let r: Response, j: any;
  try {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: "POST", signal, headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: p.system }] }, contents: [{ role: "user", parts: [{ text: p.user }] }], generationConfig: { responseMimeType: "application/json", responseJsonSchema: p.schema, maxOutputTokens: 16000, thinkingConfig: { thinkingLevel: "low" } } }) });
    j = await r.json();
  } catch { return no("down", "no answer"); }
  if (!r.ok) return no(r.status === 401 || r.status === 403 || JSON.stringify(j?.error?.details ?? "").includes("API_KEY_INVALID") ? "key" : r.status === 429 ? "limit" : "down", `${r.status} ${j?.error?.status ?? ""}`);
  const c = j?.candidates?.[0], text = (c?.content?.parts ?? []).filter((x: any) => !x.thought).map((x: any) => x.text ?? "").join("");
  try { return { x: JSON.parse(text) }; } catch { return no("down", `unreadable ${c?.finishReason ?? ""}`); }
}
export async function write(raw: string | undefined, p: Ask): Promise<unknown> {
  const key = raw?.trim(); if (!key) throw new SourceError("nokey");
  const stop = new AbortController(), end = setTimeout(() => stop.abort(), LIMIT);
  let why: Why = "down", won: { x: unknown } | null = null; const runs: Promise<void>[] = [];
  try {
    let hit = () => {}; const win = new Promise<void>((r) => { hit = r; });
    for (const m of MODELS) {
      const run = one(m, key, p, stop.signal).then((a) => { if ("x" in a) { won ??= a; hit(); } else if (a.why !== "down" && why !== "key") why = a.why; }); runs.push(run);
      let t: ReturnType<typeof setTimeout>; await Promise.race([win, run, new Promise<void>((r) => { t = setTimeout(r, WAIT); })]); clearTimeout(t!);
      if (won || why === ("key" as Why)) break;
    }
    if (!won && why !== ("key" as Why)) await Promise.race([win, Promise.all(runs)]);
  } finally { clearTimeout(end); stop.abort(); }
  if (won) return (won as { x: unknown }).x;
  throw new SourceError(why);
}
