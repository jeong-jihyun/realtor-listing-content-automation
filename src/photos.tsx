import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type PointerEvent } from "react";
import { MAX, MIN, cleanMasks, src, type Mask, type Photo } from "../shared/photo.ts";
import { api } from "./api";
import { faces, paint, picture, save, upload } from "./image";
import { A, Top, go, toast } from "./ui";
const pageOf = (p: Photo) => `/listings/${p.listing_id}/photos/${p.id}`;
export function Photos({ listing, list, reload }: { listing: string; list: Photo[]; reload: () => Promise<void> }) {
  const [now, setNow] = useState(""), [bad, setBad] = useState<string[]>([]), input = useRef<HTMLInputElement>(null), todo = list.filter((p) => !p.checked), room = MAX - list.length;
  useEffect(() => { if (!now) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", f); return () => removeEventListener("beforeunload", f); }, [now]);
  async function add(e: ChangeEvent<HTMLInputElement>) {
    const all = [...(e.target.files ?? [])], files = all.slice(0, room), no: string[] = []; e.target.value = ""; if (!files.length) return;
    let n = 0, blind = false; if (all.length > room) no.push(`${MAX}장까지라 ${all.length - room}장은 빼고 올렸어요.`);
    for (const [i, f] of files.entries()) { setNow(`${files.length}장 가운데 ${i + 1}번째를 올리는 중이에요. 얼굴도 함께 찾고 있어요.`); try { if (!(await upload(listing, f)).looked) blind = true; n++; } catch (x) { no.push(`${f.name}: ${(x as Error).message}`); } }
    if (blind) no.push("이 기기에서는 얼굴을 자동으로 찾지 못했어요. 사진마다 직접 확인해 주세요.");
    await reload().catch(() => {}); setBad(no); setNow(""); if (n) toast(`${n}장을 올렸어요. 한 장씩 확인해 주세요.`);
  }
  const sample = async () => { const d = new DataTransfer(); for (const n of ["mangwon-a", "nowon-a", "seongsu-a", "sangam-a", "eunpyeong-a"]) d.items.add(new File([await (await fetch(`/photo/${n}.jpg`)).blob()], `${n}.jpg`)); add({ target: { files: d.files, value: "" } } as never); };
  return <section className="card col"><button type="button" onClick={sample}>시험 사진 5장</button><div className="hd" style={{ margin: 0 }}><h2>사진 {list.length}장</h2>{room > 0 && <button type="button" className="btn t" disabled={!!now} onClick={() => input.current?.click()}>사진 올리기</button>}</div>
    <input ref={input} type="file" accept="image/*" multiple hidden onChange={add} aria-label="사진 고르기" />
    {now && <p className="note" role="status">{now} 이 화면을 닫지 마세요.</p>}
    {bad.length > 0 && <div className="note bad" role="alert">{bad.map((x) => <p key={x}>{x}</p>)}</div>}
    {!list.length && !now && <p className="m">{MIN}장에서 {MAX}장을 올려 주세요. 찍은 위치 정보는 지우고, 얼굴은 앱이 먼저 찾아 가려 드려요.</p>}
    {todo.length > 0 && !now && <div className="col" style={{ gap: 10 }}><p className="note">{todo.length}장은 아직 확인하지 않았어요. 얼굴, 호수, 차량번호, 우편물이 보이는지 봐 주세요.</p><A to={pageOf(todo[0])} className="btn">사진 확인 시작하기</A></div>}
    {list.length > 0 && <div className="tiles">{list.map((p, i) => <A key={p.id} to={pageOf(p)} className="tile" aria-label={`${i + 1}번째 사진${p.checked ? "" : ", 확인 필요"}`}><img src={src(p)} alt="" loading="lazy" />{i === 0 && <span className="bdg">대표</span>}{!p.checked && <span className="bdg no">확인 필요</span>}</A>)}</div>}
    {list.length > 0 && list.length < MIN && !now && <p className="m">광고에는 사진 {MIN}장 이상을 권해요. {MIN - list.length}장 더 올려 보세요.</p>}</section>;
}
type Drag = { kind: "new" | "move" | "size"; i: number; x: number; y: number; from: Mask };
export function PhotoReview({ photo, list, reload }: { photo: Photo; list: Photo[]; reload: () => Promise<void> }) {
  const [pic, setPic] = useState<HTMLCanvasElement | null>(null), [masks, setMasks] = useState<Mask[]>(photo.masks), [sel, setSel] = useState(-1), [fail, setFail] = useState(""), [busy, setBusy] = useState(""), [ask, setAsk] = useState(false), [show, setShow] = useState(true);
  const stage = useRef<HTMLDivElement>(null), view = useRef<HTMLCanvasElement>(null), drag = useRef<Drag | null>(null), at = list.findIndex((p) => p.id === photo.id), back = `/listings/${photo.listing_id}`, dirty = JSON.stringify(masks) !== JSON.stringify(photo.masks);
  async function open() { setFail(""); try { const r = await fetch(src(photo, "o")); if (!r.ok) throw new Error(); setPic(await picture(await r.blob())); } catch { setFail("사진을 불러오지 못했어요."); } }
  useEffect(() => { open(); }, []);
  useEffect(() => { if (!pic || !view.current) return; const id = requestAnimationFrame(() => { const c = paint(pic, show ? masks : [], 1200), v = view.current!; v.width = c.width; v.height = c.height; v.getContext("2d")!.drawImage(c, 0, 0); }); return () => cancelAnimationFrame(id); }, [pic, masks, show]);
  const spot = (e: PointerEvent) => { const r = stage.current!.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))] as const; };
  const put = (i: number, m: Mask) => setMasks((l) => l.map((x, n) => (n === i ? m : x)));
  const keepIn = ([x, y, w, h]: Mask): Mask => [Math.min(1 - w, Math.max(0, x)), Math.min(1 - h, Math.max(0, y)), w, h];
  function down(e: PointerEvent) {
    if (!pic || e.button > 0 || drag.current) return; const t = (e.target as HTMLElement).closest<HTMLElement>("[data-i]"), [x, y] = spot(e); e.preventDefault(); stage.current!.setPointerCapture(e.pointerId); setShow(true);
    if (t) { const i = Number(t.dataset.i); setSel(i); drag.current = { kind: (e.target as HTMLElement).dataset.size ? "size" : "move", i, x, y, from: masks[i] }; }
    else { drag.current = { kind: "new", i: masks.length, x, y, from: [x, y, 0, 0] }; setSel(-1); }
  }
  function move(e: PointerEvent) {
    const d = drag.current; if (!d) return; const [x, y] = spot(e), [a, b, w, h] = d.from;
    if (d.kind === "move") put(d.i, keepIn([a + x - d.x, b + y - d.y, w, h]));
    else if (d.kind === "size") put(d.i, [a, b, Math.min(1 - a, Math.max(0.015, w + x - d.x)), Math.min(1 - b, Math.max(0.015, h + y - d.y))]);
    else { const m: Mask = [Math.min(x, d.x), Math.min(y, d.y), Math.abs(x - d.x), Math.abs(y - d.y)]; if (Math.max(m[2], m[3]) > 0.015) { setMasks((l) => [...l.slice(0, d.i), [m[0], m[1], Math.max(0.01, m[2]), Math.max(0.01, m[3])]]); setSel(d.i); } }
  }
  const up = () => { if (!drag.current) return; drag.current = null; setMasks((l) => l.map(keepIn)); };
  const drop = (i: number) => { setMasks((l) => l.filter((_, n) => n !== i)); setSel(-1); };
  function key(e: KeyboardEvent, i: number) { const [x, y, w, h] = masks[i], s = 0.01, k = ({ ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] } as Record<string, number[]>)[e.key]; if (k) { e.preventDefault(); put(i, e.shiftKey ? [x, y, Math.min(1 - x, Math.max(0.015, w + k[0])), Math.min(1 - y, Math.max(0.015, h + k[1]))] : keepIn([x + k[0], y + k[1], w, h])); } else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); drop(i); } }
  async function again() { if (!pic) return; setBusy("얼굴을 찾는 중이에요"); const f = await faces(pic); setBusy(""); if (!f) return toast("이 기기에서는 얼굴을 자동으로 찾지 못해요."); const has = (m: Mask) => masks.some((k) => Math.min(k[0] + k[2], m[0] + m[2]) - Math.max(k[0], m[0]) > m[2] * 0.5 && Math.min(k[1] + k[3], m[1] + m[3]) - Math.max(k[1], m[1]) > m[3] * 0.5), more = f.filter((m) => !has(m)); setMasks((l) => cleanMasks([...l, ...more])); toast(more.length ? `${more.length}곳을 더 찾았어요.` : "더 찾은 얼굴이 없어요."); }
  async function done() {
    if (!pic) return; setBusy("저장하는 중"); setFail("");
    try { await save(photo, pic, cleanMasks(masks)); const next = [...list.slice(at + 1), ...list.slice(0, at)].find((p) => !p.checked); await reload(); go(next ? pageOf(next) : back, true); toast(next ? "저장했어요. 다음 사진이에요." : "사진을 모두 확인했어요."); } catch (e) { setFail((e as Error).message); setBusy(""); }
  }
  async function order(to: number) { const ids = list.map((p) => p.id); ids.splice(at, 1); ids.splice(to, 0, photo.id); setBusy("순서를 바꾸는 중"); try { await api(`/listings/${photo.listing_id}/photos`, "PUT", { ids }); await reload(); toast(to === 0 ? "대표 사진으로 바꿨어요." : `${to + 1}번째로 옮겼어요.`); } catch (e) { toast((e as Error).message); } setBusy(""); }
  async function remove() { setBusy("지우는 중"); try { await api(`/photos/${photo.id}`, "DELETE"); await reload(); go(back, true); toast("사진을 지웠어요."); } catch (e) { toast((e as Error).message); setBusy(""); } }
  return <><Top title={`사진 ${at + 1} / ${list.length}`} sub={photo.checked ? "확인한 사진이에요" : "아직 확인하지 않은 사진이에요"} back={back} />
    <div className="rv"><div className="col">
      <div className="stage" ref={stage} style={{ "--ar": photo.w / photo.h } as never} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}><canvas ref={view} aria-label="가린 모습 미리보기" />{!pic && !fail && <p className="m">사진을 여는 중이에요.</p>}
        {pic && show && masks.map(([x, y, w, h], i) => <div key={i} data-i={i} tabIndex={0} role="button" aria-label={`가린 자리 ${i + 1}`} aria-pressed={sel === i} className={sel === i ? "mk on" : "mk"} style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }} onFocus={() => setSel(i)} onKeyDown={(e) => key(e, i)}>{sel === i && <span data-i={i} data-size="1" aria-hidden="true" />}</div>)}</div>
      {fail && <p className="note bad" role="alert">{fail} {!pic && <button type="button" style={{ fontWeight: 600, minHeight: 44 }} onClick={open}>다시 열기</button>}</p>}
      <p className="m">가릴 곳을 손가락으로 문질러 네모를 그리세요. 네모를 누르면 옮기거나 크기를 바꾸고 지울 수 있어요.</p>
      <div className="chips"><button type="button" className="chip" disabled={sel < 0 || !pic} onClick={() => drop(sel)}>고른 네모 지우기</button><button type="button" className="chip" disabled={!pic} onClick={() => { setMasks((l) => [...l, [0.4, 0.4, 0.2, 0.2]]); setSel(masks.length); setShow(true); }}>네모 더하기</button><button type="button" className="chip" disabled={!pic || !!busy} onClick={again}>얼굴 다시 찾기</button><button type="button" className="chip" aria-pressed={!show} disabled={!pic} onClick={() => setShow(!show)}>원본 보기</button></div></div>
      <div className="col"><div className="card col sky" style={{ gap: 8 }}><h2>이것이 보이면 가려 주세요</h2><ul className="see"><li>사람 얼굴, 가족사진</li><li>현관 호수, 우편함 번호</li><li>차량번호</li><li>우편물, 택배 송장</li></ul><p className="m">가린 자리 {masks.length}곳{dirty ? " · 아직 저장하지 않았어요" : ""}</p></div>
        <button type="button" className="btn" disabled={!pic || !!busy} onClick={done}>{busy || (dirty || !photo.checked ? "확인했어요, 저장하기" : "다시 저장하기")}</button>
        <div className="two">{at > 0 ? <><button type="button" className="btn s t" disabled={!!busy} onClick={() => order(0)}>대표로</button><button type="button" className="btn s t" disabled={!!busy} onClick={() => order(at - 1)}>앞으로</button></> : <p className="note" style={{ gridColumn: "1/-1" }}>목록에 보이는 대표 사진이에요.</p>}</div>
        {ask ? <><p className="note bad">원본과 가린 사진이 함께 지워져요. 지울까요?</p><div className="two" ref={(el) => el?.scrollIntoView({ block: "center" })}><button type="button" className="btn s t" onClick={() => setAsk(false)}>그대로 두기</button><button type="button" className="btn bad t" disabled={!!busy} onClick={remove}>지우기</button></div></> : <button type="button" className="btn s" disabled={!!busy} onClick={() => setAsk(true)}>이 사진 지우기</button>}</div></div></>;
}
