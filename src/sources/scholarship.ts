/**
 * 한국장학재단_학자금지원정보(대학생) CSV (월간 갱신)
 * https://www.data.go.kr/data/15028252/fileData.do
 * 키 없이 내려받는 파일. 경로나 URL을 주면 읽는다.
 */
import { readFile } from "node:fs/promises";
import type { Benefit, TagGroup } from "../types.js";
import { findSidoMentions, parseLeadingRegion } from "../regions.js";
import { findSigunguMentions, placeFromOrgName } from "../sigungu.js";
import { csvToObjects, decodeKorean } from "../csv.js";
import { extractDates, str } from "../util.js";

const NONE = /^(해당\s*없음|없음|무관|제한\s*없음|-|)$/;
/** "○ 해당없음" 같은 글머리표를 걷어 낸다 */
const clean = (v: unknown) => str(v).replace(/^[○※•\-\s]+/, "").trim();
const isNone = (v: unknown) => NONE.test(clean(v));

/** "학자금 지원구간 8구간 이하", "1~6구간 이내", "9분위 이하", "3구간)이하" → 상한 구간 */
export function parseBracketMax(text: string): number | undefined {
  const re = /(?:(\d{1,2})\s*[~∼\-]\s*)?(\d{1,2})\s*(?:구간|분위)\s*\)?\s*(?:이내|이하|까지)/g;
  let max: number | undefined;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const n = Number(m[2]);
    if (n >= 0 && n <= 10) max = Math.max(max ?? 0, n);
  }
  return max;
}

/** "기준 중위소득 120% 이하" → 120 */
export function parseMedianMax(text: string): number | undefined {
  const m = text.match(/중위\s*소득\s*(\d{2,3})\s*%\s*(?:이하|이내|미만)/);
  return m ? Number(m[1]) : undefined;
}

/** 거주 지역 판정: 텍스트의 시군구·시도, 그다음 지자체 장학회 이름 */
export function scholarshipRegion(regionText: string, org: string, orgType: string): Benefit["region"] {
  const text = isNone(regionText) ? "" : regionText;
  const sidos = findSidoMentions(text);
  const sgg = findSigunguMentions(text, sidos);
  if (sgg.length) {
    return { scope: "local", sido: [...new Set(sgg.map((x) => x.sido))], sigungu: [...new Set(sgg.map((x) => x.sigungu!))], text };
  }
  if (sidos.length) return { scope: "local", sido: sidos, sigungu: [], text };
  const lead = parseLeadingRegion(org);
  const orgPlace = lead ? { sido: lead.sido, sigungu: lead.sigungu } : placeFromOrgName(org);
  const isLocalOrg = /지자체/.test(orgType);
  const saysLocal = /관내|군민|시민|구민|도민|본\s*(군|시|구)|해당\s*(군|시|구)|지역\s*내/.test(text);
  if (orgPlace && (saysLocal || (isLocalOrg && (!text || !/국내|전국/.test(text))))) {
    return { scope: "local", sido: [orgPlace.sido], sigungu: orgPlace.sigungu ? [orgPlace.sigungu] : [], text: text || `${org} (기관 이름으로 추정)` };
  }
  if (text) return { scope: "unknown", sido: [], sigungu: [], text };
  return { scope: "national", sido: [], sigungu: [] };
}

export function normalizeScholarship(r: Record<string, string>): Benefit {
  const no = str(r["번호"]);
  const org = str(r["운영기관명"]);
  const name = str(r["상품명"]);
  const id = no || `${org}-${name}`.replace(/\s+/g, "");
  const notes: string[] = [];
  const groups: TagGroup[] = [];

  const univ = str(r["대학구분"]);
  const gradeYear = str(r["학년구분"]);
  const both = `${univ} ${gradeYear}`;
  const levels = new Set<string>();
  if (/대학원|석사|박사/.test(both)) levels.add("student:graduate");
  if (/4년제|전문대(?!학원)|기술대학|원격대학|특정대학|학점은행|해외대학|대학\d|대학신입생/.test(both)) levels.add("student:university");
  if (!levels.size) {
    levels.add("student:university");
    levels.add("student:graduate");
  }
  groups.push({ label: "학생 구분", anyOf: [...levels] });
  if (/특정대학/.test(univ)) notes.push("특정 대학 재학생만 해당");
  if (/^대학신입생$|^석사신입생/.test(gradeYear.replace(/\(1학기\)/, ""))) notes.push("신입생 대상");
  else if (gradeYear && !isNone(gradeYear) && !/대학2학기/.test(gradeYear) && /대학\d/.test(gradeYear)) notes.push(`학년: ${gradeYear.replace(/(대학|석사|박사)/g, " $1").trim().slice(0, 80)}`);

  // 소득: 구간·분위·중위소득 % 를 읽는다
  const income = clean(r["소득기준 상세내용"]);
  let scholarshipBracketMax: number | undefined;
  let medianIncomeMaxPercent: number | undefined;
  if (!isNone(income)) {
    scholarshipBracketMax = parseBracketMax(income);
    // 구간과 중위소득이 함께 있으면 보통 "신입생은 중위소득, 재학생은 구간" 같은 OR 조건이라 구간만 판정한다
    if (scholarshipBracketMax === undefined) medianIncomeMaxPercent = parseMedianMax(income);
    if (scholarshipBracketMax === undefined && medianIncomeMaxPercent === undefined && /기초생활|차상위/.test(income) && !/구간|분위|중위|가정형편|어려운/.test(income)) {
      groups.push({ label: "소득", anyOf: ["special:basic_livelihood", "special:near_poor"] });
    }
    notes.push(`소득 기준: ${income.slice(0, 160)}`);
  }

  const grade = clean(r["성적기준 상세내용"]);
  if (!isNone(grade)) notes.push(`성적 기준: ${grade.slice(0, 160)}`);
  const special = clean(r["특정자격 상세내용"]);
  if (!isNone(special)) notes.push(`특정 자격: ${special.slice(0, 160)}`);
  const limit = clean(r["자격제한 상세내용"]);
  if (!isNone(limit)) notes.push(`자격 제한: ${limit.slice(0, 160)}`);
  const rec = clean(r["추천필요여부 상세내용"]);
  if (!isNone(rec)) notes.push(`추천 필요: ${rec.slice(0, 120)}`);

  const regionText = clean(r["지역거주여부 상세내용"]);
  const region = scholarshipRegion(regionText, org, str(r["운영기관구분"]));
  if (!isNone(regionText)) notes.push(`거주 지역: ${regionText.slice(0, 120)}`);

  const start = extractDates(str(r["모집시작일"]))[0];
  const end = extractDates(str(r["모집종료일"]))[0];

  return {
    id: `scholarship:${id}`,
    source: "scholarship",
    sourceId: id,
    title: name,
    summary: str(r["지원내역 상세내용"]).slice(0, 300),
    category: [str(r["학자금유형구분"]), str(r["상품구분"])].filter(Boolean).join(" · "),
    provider: org,
    providerType: str(r["운영기관구분"]),
    region,
    target: [univ, gradeYear, str(r["학과구분"])].filter((x) => x && !isNone(x)).join(" / "),
    criteria: [grade, income].filter((x) => !isNone(x)).join(" / "),
    support: str(r["지원내역 상세내용"]),
    applyMethod: str(r["선발방법 상세내용"]),
    applyPeriodText: [str(r["모집시작일"]), str(r["모집종료일"])].filter(Boolean).join(" ~ "),
    applyStart: start,
    applyEnd: end,
    url: str(r["홈페이지 주소"]) || undefined,
    keywords: ["장학금", str(r["학자금유형구분"]), str(r["상품구분"]), str(r["운영기관구분"])].filter(Boolean),
    eligibility: { scholarshipBracketMax, medianIncomeMaxPercent, groups, notes },
    details: {
      운영기관구분: str(r["운영기관구분"]),
      대학구분: univ,
      학년구분: str(r["학년구분"]),
      학과구분: str(r["학과구분"]),
      성적기준: grade,
      소득기준: income,
      특정자격: special,
      지역거주: regionText,
      선발인원: str(r["선발인원 상세내용"]),
      자격제한: limit,
      추천필요: rec,
      제출서류: str(r["제출서류 상세내용"]),
    },
  };
}

export function parseScholarshipCsv(bytes: Uint8Array): Benefit[] {
  const rows = csvToObjects(decodeKorean(bytes));
  if (rows.length && !("상품명" in rows[0])) {
    throw new Error(`장학금 CSV 형식이 예상과 다릅니다. 열: ${Object.keys(rows[0]).slice(0, 8).join(", ")}`);
  }
  return rows.filter((r) => str(r["상품명"])).map(normalizeScholarship);
}

/** 로컬 경로 또는 http(s) URL */
export async function loadScholarship(pathOrUrl: string): Promise<Benefit[]> {
  let bytes: Uint8Array;
  if (/^https?:\/\//.test(pathOrUrl)) {
    const res = await fetch(pathOrUrl, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`장학금 CSV 다운로드 실패: HTTP ${res.status}`);
    bytes = new Uint8Array(await res.arrayBuffer());
  } else {
    bytes = await readFile(pathOrUrl);
  }
  return parseScholarshipCsv(bytes);
}
