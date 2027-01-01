/** 숫자만 쳐도 지역번호에 맞춰 줄표를 넣습니다. 적는 중간에도 씁니다 */
export function tel(v: string): string {
  const d = v.replace(/\D/g, ""), head = /^02/.test(d) ? 2 : /^(1[568]|050)/.test(d) ? 4 : 3;
  if (/^1[568]/.test(d)) return [d.slice(0, 4), d.slice(4, 8)].filter(Boolean).join("-");
  const n = d.slice(0, head + 8), rest = n.slice(head);
  return [n.slice(0, head), ...(rest.length <= 3 ? [rest] : rest.length <= 7 ? [rest.slice(0, 3), rest.slice(3)] : [rest.slice(0, 4), rest.slice(4)])].filter(Boolean).join("-");
}
/** 줄표가 들어가도 커서가 제자리에 있도록, 커서 앞 숫자 개수로 새 자리를 찾습니다 */
export function caret(before: string, next: string): number {
  let n = before.replace(/\D/g, "").length, i = 0;
  while (n > 0 && i < next.length) if (/\d/.test(next[i++])) n--;
  return i;
}
