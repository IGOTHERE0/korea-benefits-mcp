import type { Benefit } from "./types.js";

/**
 * 공공데이터가 공식 공고보다 늦거나 틀린 것이 원문으로 확인된 항목만 바로잡는다.
 * 새 줄을 넣을 때는 공식 원문 주소와 확인한 날짜를 같이 적는다. 기사만 있으면 넣지 않는다.
 */
interface Correction {
  /** 신청 기간. 출처 자료의 마감일이 start 보다 앞일 때만 쓴다 (출처가 새 기간으로 바뀌면 출처를 따름) */
  period?: { start: string; end: string; text: string };
  /** 출처에 이 나이 상한이 적혀 있을 때만 지운다 */
  dropMaxAge?: number;
}

// 2027년 1학기 국가장학금 1차 신청. 2026-12-31 확인
//  신청 기간: https://www.kosaf.go.kr/ko/notice.do?mode=view&seqNo=21508
//  Ⅰ유형: https://www.kosaf.go.kr/ko/scholar.do?pg=scholarship05_12_01_01
//  다자녀: https://www.kosaf.go.kr/ko/scholar.do?pg=scholarship05_12_10
//  지역인재: https://www.kosaf.go.kr/ko/scholar.do?pg=scholarship05_12_11
//  Ⅱ유형은 해당 학기 국가장학금 신청을 마친 학생 중에서 대학이 뽑는다: https://www.kosaf.go.kr/ko/scholar.do?pg=scholarship05_12_01_02
const KOSAF_2027_1 = {
  start: "2026-11-24",
  end: "2027-01-07",
  text: "2027년 1학기 1차: 2026-11-24 ~ 2027-01-07 18시, 서류·가구원 동의는 01-14 18시까지",
};

export const CORRECTIONS: Record<string, Correction> = {
  // 나이: "만 40세 이상은 국가장학금 Ⅰ유형 지원" (다자녀 지원대상 페이지). 정부24 조건 코드의 34세 상한은 원문에 없음
  "gov24:SD0000004508": { period: KOSAF_2027_1, dropMaxAge: 34 },
  "gov24:134200005002": { period: KOSAF_2027_1 },
  "gov24:999000000090": { period: KOSAF_2027_1 },
  "gov24:999000000015": { period: KOSAF_2027_1 },
  "youth:20250114005400110236": { period: KOSAF_2027_1 },
  "scholarship:331": { period: KOSAF_2027_1 },
  "scholarship:333": { period: KOSAF_2027_1 },
  "scholarship:334": { period: KOSAF_2027_1 },
  "scholarship:335": { period: KOSAF_2027_1 },
};

export function applyCorrection(b: Benefit): Benefit {
  const c = Object.hasOwn(CORRECTIONS, b.id) ? CORRECTIONS[b.id] : undefined;
  if (!c || b.sample) return b;
  let out = b;
  if (c.period && b.applyEnd && b.applyEnd < c.period.start) {
    out = { ...out, applyStart: c.period.start, applyEnd: c.period.end, applyPeriodText: c.period.text, alwaysOpen: false, closedFlag: undefined };
  }
  if (c.dropMaxAge !== undefined && b.eligibility.maxAge === c.dropMaxAge) {
    out = { ...out, eligibility: { ...out.eligibility, maxAge: undefined } };
  }
  return out;
}
