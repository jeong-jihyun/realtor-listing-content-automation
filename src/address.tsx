import { useEffect, useRef, useState } from "react";
// 카카오 우편번호 서비스(키 없음). 옛 주소 t1.daumcdn.net은 종료되어 꼭 t1.kakaocdn.net을 씁니다
const SRC = "https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
type Data = { zonecode: string; bcode?: string; address: string; roadAddress: string; jibunAddress: string; autoJibunAddress: string; buildingName: string };
type Maker = new (o: object) => { embed(el: HTMLElement, o?: object): void };
const maker = () => { const w = window as unknown as { kakao?: { Postcode?: Maker }; daum?: { Postcode?: Maker } }; return w.kakao?.Postcode ?? w.daum?.Postcode; };
let loading: Promise<Maker> | null = null;
const load = () => (loading ??= new Promise<Maker>((ok, no) => {
  const s = document.createElement("script"), fail = () => { loading = null; s.remove(); no(new Error("load")); }, t = setTimeout(fail, 10000);
  s.src = SRC; s.onerror = () => { clearTimeout(t); fail(); }; s.onload = () => { clearTimeout(t); const m = maker(); m ? ok(m) : fail(); };
  document.head.appendChild(s);
}));
export function AddressSearch({ onPick, onClose }: { onPick: (a: { zip: string; bcode: string; addr: string; jibun: string; road: string; name: string }) => void; onClose: () => void }) {
  const dlg = useRef<HTMLDialogElement>(null), box = useRef<HTMLDivElement>(null), pick = useRef(onPick), [st, setSt] = useState<"wait" | "ok" | "fail">("wait");
  pick.current = onPick;
  useEffect(() => {
    let on = true; dlg.current?.showModal(); document.body.style.overflow = "hidden";
    load().then((Postcode) => {
      if (!on || !box.current) return;
      box.current.replaceChildren();
      new Postcode({ width: "100%", height: "100%", maxSuggestItems: 5, hideMapBtn: true, hideEngBtn: true, theme: { bgColor: "#ffffff", searchBgColor: "#ffffff", contentBgColor: "#ffffff", pageBgColor: "#f9fcfe", textColor: "#14222c", queryTextColor: "#14222c", postcodeTextColor: "#0a689f", emphTextColor: "#0a689f", outlineColor: "#e9eff3" },
        oncomplete: (d: Data) => pick.current({ zip: d.zonecode, bcode: d.bcode ?? "", jibun: d.jibunAddress || d.autoJibunAddress || d.address, road: d.roadAddress, name: d.buildingName, addr: [d.roadAddress || d.jibunAddress || d.autoJibunAddress || d.address, d.buildingName && `(${d.buildingName})`].filter(Boolean).join(" ") }) }).embed(box.current, { autoClose: false });
      setSt("ok");
    }, () => on && setSt("fail"));
    return () => { on = false; document.body.style.overflow = ""; };
  }, []);
  return <dialog ref={dlg} className="find" aria-labelledby="find-t" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === dlg.current && onClose()}><div className="in">
    <div className="hd"><h2 id="find-t">주소 검색</h2><button type="button" className="btn s t" onClick={onClose}>닫기</button></div>
    {st === "wait" && <p className="m">주소 검색을 여는 중이에요.</p>}
    {st === "fail" && <p className="note bad" role="alert">주소 검색을 열지 못했어요. 닫고 주소 칸에 직접 적어 주세요.</p>}
    <div ref={box} className="box" hidden={st === "fail"} /></div></dialog>;
}
