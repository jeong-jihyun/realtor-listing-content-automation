import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
const P = { home: "m3 11 9-7 9 7v9H4v-9M10 20v-6h4v6", list: "M4 5h16v15H4zM8 10h8M8 14h8", make: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4", ok: "M5 4h14v16H5zM9 12l2 2 4-4", set: "M4 7h10M18 7h2M4 17h2M10 17h10M14 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M6 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0", back: "m15 5-7 7 7 7" };
export const Icon = ({ n }: { n: keyof typeof P }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={P[n]} /></svg>;
export function go(to: string, replace = false) { history[replace ? "replaceState" : "pushState"](null, "", to); dispatchEvent(new Event("mh:go")); scrollTo(0, 0); }
export function usePath() {
  const [p, set] = useState(location.pathname);
  useEffect(() => { const f = () => set(location.pathname); addEventListener("popstate", f); addEventListener("mh:go", f); return () => { removeEventListener("popstate", f); removeEventListener("mh:go", f); }; }, []);
  return p;
}
type LinkProps = { to: string; className?: string; children: ReactNode; "aria-label"?: string; "aria-current"?: "page" };
export const A = ({ to, ...p }: LinkProps) => <a href={to} {...p} onClick={(e: MouseEvent) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(to); }} />;
export const Logo = () => <A to="/" className="logo" aria-label="매물한장 홈"><svg viewBox="0 0 32 32" aria-hidden="true"><path className="sk" d="M4 5h24v22H4z" /><path d="M10 27V16l6-5 6 5v11" /></svg>매물한장</A>;
export const Top = ({ title, sub, back }: { title: string; sub?: string; back?: string }) => <div className="top">{back && <A to={back} className="back" aria-label="뒤로"><Icon n="back" /></A>}<div><h1>{title}</h1>{sub && <p className="m">{sub}</p>}</div></div>;
export const Photo = ({ id, alt = "" }: { id: string; alt?: string }) => <img src={`/photo/${id}.jpg`} alt={alt} />;
let say: (m: string) => void = () => {};
export const toast = (m: string) => say(m);
export function Toast() {
  const [m, set] = useState("");
  useEffect(() => { let t = 0; say = (x) => { clearTimeout(t); set(x); t = window.setTimeout(() => set(""), 2800); }; return () => clearTimeout(t); }, []);
  return <div role="status">{m && <div id="toast">{m}</div>}</div>;
}
