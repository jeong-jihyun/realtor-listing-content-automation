// 구글 Gemini 호출. 키는 서버에서만 쓰고 화면이나 기록에 남기지 않습니다.
import { SourceError } from "./brokers.ts";
// 앞의 것이 바쁘거나 한도에 걸리면 다음 것을 씁니다. 모델이 없어지면 여기 이름만 바꾸세요
const MODELS = ["gemini-3.6-flash", "gemini-3.5-flash-lite"];
export async function write(raw: string | undefined, p: { system: string; user: string; schema: object }): Promise<unknown> {
  const key = raw?.trim(); if (!key) throw new SourceError("nokey");
  let why: "limit" | "down" = "down";
  for (const m of MODELS) {
    let r: Response, j: any;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: "POST", signal: AbortSignal.timeout(75000), headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: p.system }] }, contents: [{ role: "user", parts: [{ text: p.user }] }], generationConfig: { responseMimeType: "application/json", responseJsonSchema: p.schema, maxOutputTokens: 16000, thinkingConfig: { thinkingLevel: "low" } } }) });
      j = await r.json();
    } catch { console.error(`[ai] ${m} no answer`); continue; }
    if (!r.ok) {
      console.error(`[ai] ${m} ${r.status} ${j?.error?.status ?? ""}`);
      if (r.status === 401 || r.status === 403 || JSON.stringify(j?.error?.details ?? "").includes("API_KEY_INVALID")) throw new SourceError("key");
      if (r.status === 429) why = "limit";
      continue;
    }
    const c = j?.candidates?.[0], text = (c?.content?.parts ?? []).filter((x: any) => !x.thought).map((x: any) => x.text ?? "").join("");
    try { return JSON.parse(text); } catch { console.error(`[ai] ${m} unreadable ${c?.finishReason ?? ""}`); }
  }
  throw new SourceError(why);
}
