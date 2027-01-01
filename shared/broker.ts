import { regKey } from "./office.ts";
// 중개사무소 불러오기. 공공자료는 지역 이름이 정확히 같아야 찾아져서, 자료에 든 지역만 여기에 적어 둡니다.
// 2027-01-01에 76,240곳 전체를 훑어 뽑았습니다. 지역이 늘면 이 목록에 더하세요. "전체"는 시·도가 직접 올린 묶음입니다.
const LIST = `서울특별시:강남구 강서구 관악구 구로구 노원구 동대문구 동작구 마포구 서초구 성북구 양천구 용산구 중랑구
부산광역시:기장군 남구 부산진구 북구 사상구 사하구 서구 수영구 연제구 영도구 중구 해운대구
대구광역시:달성군 북구 서구 중구
인천광역시:강화군 계양구 남동구 미추홀구 연수구 영종구 제물포구
대전광역시:서구 유성구
울산광역시:남구 울주군 중구
전남광주통합특별시:광산구 구례군 남구 목포시 서구 순천시 신안군 여수시 영광군 완도군 장성군 함평군 화순군
경기도:가평군 과천시 광주시 구리시 군포시 남양주시 동두천시 부천시 성남시 수원시 시흥시 안산시 안성시 양평군 여주시 연천군 오산시 용인시 의정부시 이천시 파주시 평택시 포천시 하남시 화성시
강원특별자치도:강릉시 고성군 동해시 삼척시 속초시 양구군 영월군 원주시 인제군 철원군 춘천시 태백시 평창군 홍천군 화천군
충청북도:괴산군 단양군 보은군 영동군 옥천군 제천시 진천군 청주시 충주시
충청남도:공주시 금산군 당진시 보령시 부여군 서산시 예산군 천안시 청양군 홍성군
전북특별자치도:고창군 군산시 남원시 무주군 순창군 완주군 임실군 장수군 정읍시 진안군
경상북도:경산시 고령군 구미시 김천시 문경시 봉화군 상주시 성주군 영덕군 영양군 영주시 영천시 예천군 울진군 청도군
경상남도:전체 거창군 김해시 남해군 사천시 산청군 의령군 진주시 창녕군 창원시 하동군 함안군 함양군 합천군
제주특별자치도:서귀포시`;
export const REGIONS: Record<string, string[]> = Object.fromEntries(LIST.split("\n").map((l) => { const [a, b] = l.split(":"); return [a, b.split(" ")]; }));
/** 자료에서 쓰는 기관 이름. 목록에 없는 지역이면 빈 글자 */
export const areaName = (sido: string, gu: string) => (REGIONS[sido]?.includes(gu) ? (gu === "전체" ? sido : `${sido} ${gu}`) : "");
export const isArea = (s: string) => Object.entries(REGIONS).some(([a, l]) => l.some((g) => areaName(a, g) === s));
export const PAGE = 1000;
export type Broker = { name: string; rep: string; reg: string; tel: string; addr: string; addr2: string; date: string };
/** 도로명 주소를 앞부분과 상세 주소로 나눕니다: "서상길 26 , 가동 103호 (중동)" → "서상길 26 (중동)" + "가동 103호" */
export function split(s: string): { addr: string; addr2: string } {
  const t = s.replace(/\s+/g, " ").replace(/ ,/g, ",").trim(), m = /^(.*?(?:로|길)\s?(?:지하\s?)?\d+(?:-\d+)?)(?=$|[\s,(])[\s,]*(.*)$/.exec(t);
  if (!m) return { addr: t, addr2: "" };
  const dong = /\([^()]*\)/.exec(m[2])?.[0] ?? "";
  return { addr: [m[1], dong].filter(Boolean).join(" "), addr2: m[2].replace(dong, "").replace(/^[\s,]+|[\s,]+$/g, "").replace(/\s+/g, " ") };
}
export const toBroker = (r: Record<string, string>): Broker => ({ name: r.medOfficeNm ?? "", rep: r.rprsvNm ?? "", reg: r.estblRegNo ?? "", tel: r.telno ?? "", ...split(r.lctnRoadNmAddr || r.lctnLotnoAddr || ""), date: r.crtrYmd ?? "" });
const flat = (s: string) => s.toLowerCase().replace(/[\s()·.-]/g, "");
/** 이름·대표·등록번호·주소 어디든 들어 있으면 찾습니다. 띄어 쓴 말은 모두 맞아야 합니다 */
export function match(list: Broker[], q: string): Broker[] {
  const w = q.trim().split(/\s+/).map(flat).filter(Boolean); if (!w.length) return list;
  const hit = list.filter((b) => { const t = [b.name, b.rep, b.reg, b.addr, b.addr2].map(flat).join("|"); return w.every((x) => t.includes(x)); });
  const head = (b: Broker) => (flat(b.name).startsWith(w[0]) ? 0 : flat(b.name).includes(w[0]) ? 1 : 2);
  return hit.sort((a, b) => head(a) - head(b) || a.name.localeCompare(b.name, "ko"));
}
/** 전국 찾기는 이름이 정확히 같아야 해서, 흔한 끝말을 붙여 함께 물어봅니다 */
export const names = (q: string) => { const t = q.trim().replace(/\s+/g, " "); return [...new Set([t, t.replace(/ /g, ""), ...(/(중개|사무소|부동산)/.test(t) ? [] : ["공인중개사사무소", "부동산공인중개사사무소", "부동산중개사무소"].map((x) => t.replace(/ /g, "") + x))])]; };
export const looksReg = (q: string) => /\d/.test(q) && /^[\d가-힣\- ]+$/.test(q) && regKey(q).replace(/\D/g, "").length >= 5;
