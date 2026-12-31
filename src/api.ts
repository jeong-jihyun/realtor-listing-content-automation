export class ApiError extends Error { constructor(public status: number, public errors: Record<string, string> | null, message: string) { super(message); } }
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api${path}`, { method, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new ApiError(0, null, "인터넷 연결을 확인해 주세요."); }
  const j = await r.json().catch(() => null) as any;
  if (!r.ok) throw new ApiError(r.status, j?.errors ?? null, j?.error ?? "잠시 문제가 생겼습니다. 조금 뒤 다시 해 주세요.");
  return j as T;
}
export type Me = { ready: boolean; user: { name: string; email: string } | null };
