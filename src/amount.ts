/**
 * 지원 내용 글에서 받을 수 있는 금액을 읽는다.
 * 원자료 금액은 "월 최대 20만원(최대 24개월)", "1인당 400만원", "등록금 전액"처럼 글로 적혀 있어
 * 읽을 수 있는 것만 숫자로 바꾸고, 못 읽으면 undefined(금액 미정)로 둔다.
 */
import type { Benefit } from "./types.js";

export type AmountKind = "cash" | "loan";
export type AmountPer = "once" | "month" | "semester" | "year";

export interface AmountInfo {
  /** 한 번(한 달·한 학기·1년)에 받는 금액 (원) */
  unitWon: number;
  per: AmountPer;
  /** 받는 횟수 (개월 수·학기 수·햇수). 모르면 undefined */
  count?: number;
  /** 전체 기간 합계 (원). 횟수를 모르면 1년치 */
  totalWon: number;
  /** 1년에 받는 금액 (원), 순위 점수용 */
  yearWon: number;
  /** 현금·바우처는 cash, 대출·보증 한도는 loan */
  kind: AmountKind;
  /** 조건(학년·자녀 순서 등)에 따라 다른 금액이 함께 적혀 있음 */
  varies: boolean;
  /** 사람이 읽는 설명 (예: "월 20만원 × 24개월 = 총 480만원") */
  label: string;
}

const NUM = String.raw`(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)`;
// "출생시 100만, 월10만ⅹ20회"처럼 '원'이 빠진 만 단위도 뒤에 쉼표·곱하기가 오면 금액으로 본다
const AMOUNT_RE = new RegExp(`${NUM}\\s*(억\\s*원|억|천만\\s*원|백만\\s*원|만\\s*원|천\\s*원|원|만(?=\\s*[,ⅹx×]))`, "g");
const UNIT_WON: Record<string, number> = { 억: 1e8, 천만: 1e7, 백만: 1e6, 만: 1e4, 천: 1e3, "": 1 };

/** 금액 뒤에 오면 받는 돈이 아니라 기준선 */
const AFTER_LIMIT = /^\s*(?:\)\s*)?(이하|미만|이상|초과|이내인|넘는|넘지)/;
/** 금액 앞에 오면 소득·재산 기준이나 단가 */
const BEFORE_EXCLUDE = /(소득|급여|매출|재산|자산|보증금|전세금|임차보증금|시가|주택가격|공시가격|부채|분양가|납입|(?<!지)원금|이자소득|비과세|공제|납입\s*한도|구매\s*한도|보유\s*한도|충전\s*한도|기업당|업체당|단체별|건당|과제당|사업당|프로젝트당|시설당|센터당|평균|운영비|장비비|기관당|사업장당|사업체당|팀당|팀별|개소당|단체당|총\s*사업비|사업비|예산\s*[:：]|총\s*예산|이용\s*비용|이용료|기숙사비|식비|참가비|회비|입소비|관리비|임대료가|월세가|월세\s*\d|시급|일급|일당|단가|수수료(?!\s*지원)|납부)[^○ㅇ·\-\n※]{0,8}$/;
/** 금액 뒤에 오면 단가 (하루·시간·끼니당) */
const AFTER_RATE = /^\s*(?:\/\s*(?:일|시간|식|회|건|박|명)|\/\s*1?\s*(?:봉|포|kg|㎏|㎡|두|마리|본|병|박스|kW|kw)|per|×\s*\d+\s*일|씩\s*(?:매일|하루))/;
/** "연소득 (청년) 5천만원 (청년 외) 6천만원 이하"처럼 기준선이 이어서 나열된 것 */
const LIST_BASE = /(소득|매출|재산|자산|보증금|전세금|주택가격|거래금액)[^○ㅇ·\n※□❍\-]{0,30}$/;
const LIST_LIMIT = /^[^○ㅇ·\n※□❍\-]{0,25}(이하|미만|초과)/;
/** 금액 앞에 오면 받는 돈이 아니라 내가 내는 값 (서비스 가격·이용료·요금·월세·한도) */
const COST_BEFORE = /(서비스\s*(?:가격|금액|비용|단가)|이용\s*(?:료|요금|금액|가격)|기본\s*요금|요금\s*(?:은|는|:|：)|정가|판매\s*가|입장\s*료|입장\s*요금|연?회비|월세\s*$|임대료\s*[:：]|할인\s*한도|구매\s*한도|충전\s*한도|월\s*구매|(?:입주자|이용자|신청자)\s*부담\s*(?:금|액)?)(?:(?!지원|지급|감면|면제|환급)[^○ㅇ\n※□❍]){0,16}$/;
/** 금액 뒤에 오면 받는 사람이 내는 돈 */
const AFTER_COST = /^\s*\)?\s*\(?\s*(자부담|본인\s*부담|신청자\s*부담|자기\s*부담|개인\s*부담)|^\s*만\s*(?:지출|부담|납부|내)|^\s*(?:을|를)?\s*(?:충전|구매|결제|납입)\s*(?:시|하면|할\s*때)|^\s*(?:의|에)?\s*(?:임대료|월세|이용료)로/;
/** 금액 앞 20자 안에 있으면 단가 (시급 14,000원 / 18,000원처럼 이어지는 것 포함) */
const RATE_WORD = /(시급|일급|일당|시간당|1일당|하루당|단가)/;
const LOAN_WORD = /(대출(?!\s*이자)|대부|융자|보증(?!료|금))/;
/** 대출 이야기여도 이자·보증료를 대신 내 주는 건 현금 지원 */
const INTEREST_WORD = /(?<!무)이자|이차보전|보증료/;

function toWon(n: string, unit: string): number {
  const u = unit.replace(/\s*원$/, "").replace(/\s+/g, "");
  return Math.round(Number(n.replace(/,/g, "")) * (UNIT_WON[u] ?? 1));
}

export function wonLabel(won: number): string {
  if (won >= 1e8) {
    const eok = Math.floor(won / 1e8);
    const man = Math.round((won % 1e8) / 1e4);
    return man ? `${eok}억 ${man.toLocaleString("ko-KR")}만원` : `${eok}억원`;
  }
  if (won >= 1e4) {
    const man = won / 1e4;
    return `${Number.isInteger(man) ? man.toLocaleString("ko-KR") : man.toFixed(1)}만원`;
  }
  return `${won.toLocaleString("ko-KR")}원`;
}

interface Cand {
  won: number;
  per: AmountPer;
  count?: number;
  kind: AmountKind;
  max: boolean;
  index: number;
}

function perOf(before: string, after: string): AmountPer {
  if (/^\s*\/\s*월|^\s*씩\s*매월|^\s*\(월\)|^\s*(?:씩\s*)?(?:월별|매월|매달)\s*지급/.test(after)) return "month";
  if (/^\s*\/\s*학기/.test(after)) return "semester";
  if (/^\s*\/\s*(?:년|연)/.test(after)) return "year";
  const b = before.slice(-14);
  if (/(?:^|[^\d년])(?:매\s*)?월\s*(?:최대|평균|약|정액|기본)?\s*(?:\d+\s*%\s*)?$|매월\s*(?:최대)?\s*$|월간\s*$|월\s*최대\s*$/.test(b)) return "month";
  if (/(?:^|[^\d])(?:매\s*)?월\s*(?:보수|급여|임금|수당|지급액|지원금|지원액)?\s*[:：]\s*$|(?:매월|매달|월)\s*1인\s*(?:당)?\s*$/.test(b)) return "month";
  if (/학기\s*(?:당|별|마다)?\s*(?:최대)?\s*$|매\s*학기\s*(?:최대)?\s*$/.test(b)) return "semester";
  if (/(?:^|[^\d])(?:연간|연|년간|1년\s*기준|매년|1년에|연\s*최대)\s*(?:최대|약)?\s*$/.test(b)) return "year";
  return "once";
}

function countOf(per: AmountPer, before: string, after: string): number | undefined {
  // 금액 뒤쪽을 먼저 본다 ("월 50만원 x 최대 6개월"), 없으면 앞쪽 ("최대 12개월 간 월 20만원")
  const win = after.slice(0, 40) + " | " + before.slice(-30);
  if (per === "month") {
    const m = win.match(/(\d{1,2})\s*개월/) ?? win.match(/^\s*[ⅹx×]\s*(\d{1,3})\s*회/) ?? win.match(/(\d)\s*년\s*(?:간|동안)/);
    if (!m) return undefined;
    const n = Number(m[1]);
    return /개월|회/.test(m[0]) ? n : n * 12;
  }
  if (per === "semester") {
    const m = win.match(/(\d{1,2})\s*학기/);
    if (m) return Number(m[1]);
    const y = win.match(/(\d)\s*년\s*(?:간|동안)/);
    return y ? Number(y[1]) * 2 : undefined;
  }
  if (per === "year") {
    const y = win.match(/(\d{1,2})\s*년\s*(?:간|동안)/);
    return y ? Number(y[1]) : undefined;
  }
  return undefined;
}

const INSTITUTION = /운영비|장비비|시설비|사업비|법인|기업|협회|단체|공동훈련|훈련센터|지자체|시군/;
const SEG_SPLIT = /[○ㅇ※□❍◎●▶\n]|(?:^|\s)\d{1,2}\.\s|(?:^|\s)-/g;
function segmentAround(text: string, start: number, len: number): string {
  let s = 0;
  let e = text.length;
  SEG_SPLIT.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SEG_SPLIT.exec(text))) {
    if (m.index <= start) s = m.index + m[0].length;
    else if (m.index >= start + len) {
      e = m.index;
      break;
    }
  }
  return text.slice(s, e);
}

function candidates(text: string, title: string): Cand[] {
  const out: Cand[] = [];
  const titleLoan = LOAN_WORD.test(title);
  let m: RegExpExecArray | null;
  let costEnd = -1;
  AMOUNT_RE.lastIndex = 0;
  while ((m = AMOUNT_RE.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 50);
    // "최대 50만원 이하"는 상한이 아니라 지원 한도
    const limitWord = AFTER_LIMIT.test(after) && !/(최대|한도|까지)\s*$/.test(before.slice(-6));
    if (limitWord || BEFORE_EXCLUDE.test(before) || AFTER_RATE.test(after) || RATE_WORD.test(before.slice(-20))) continue;
    if ((LIST_BASE.test(before) && LIST_LIMIT.test(after)) || AFTER_COST.test(after)) continue;
    // 이용료·서비스 가격 뒤에 이어 나열된 금액도 같은 항목(○ 등 다음 줄 표시 전까지)이면 함께 뺀다
    if (COST_BEFORE.test(before) || (costEnd >= 0 && !/[○ㅇ※□❍\n]|지원|지급/.test(text.slice(costEnd, m.index)))) {
      costEnd = m.index + m[0].length;
      continue;
    }
    if (/1일\s*(?:상한액?|최대|한도|기준)?\s*$/.test(before.slice(-10))) continue;
    // 같은 항목(○, 1., - 로 나뉜 한 덩어리) 안에 기관·기업 운영비 이야기가 있으면 개인이 받는 돈이 아니다
    if (INSTITUTION.test(segmentAround(text, m.index, m[0].length))) continue;
    // "1/2", "50%" 같은 비율 뒤 숫자, 날짜 조각("2026. 4")은 금액 아님
    if (/(?:\d|원)\s*[%/]\s*$/.test(before.slice(-3))) continue;
    const won = toWon(m[1], m[2]);
    if (won < 10_000) continue; // 만원 미만(시급·식비 등)은 받을 금액으로 보지 않는다
    if (won > 5e9) continue;
    // 개인이 현금으로 받기엔 너무 큰 금액(사업비·건립비 등)은 대출·보증이 아니면 뺀다
    if (won > 2e8 && !(titleLoan || LOAN_WORD.test(before.slice(-25) + after.slice(0, 6)))) continue;
    const per = perOf(before, after);
    const near = before.slice(-25) + after.slice(0, 6);
    const loan = (titleLoan || LOAN_WORD.test(near)) && !INTEREST_WORD.test(near);
    out.push({ won, per, count: countOf(per, before, after), kind: loan ? "loan" : "cash", max: /최대|까지|한도/.test(before.slice(-8) + after.slice(0, 6)), index: m.index });
  }
  return out;
}

function yearOf(c: Cand): number {
  if (c.per === "month") return c.won * Math.min(c.count ?? 12, 12);
  if (c.per === "semester") return c.won * Math.min(c.count ?? 2, 2);
  return c.won;
}

function totalOf(c: Cand): number {
  if (c.per === "month") return c.won * (c.count ?? 12);
  if (c.per === "semester") return c.won * (c.count ?? 2);
  if (c.per === "year") return c.won * (c.count ?? 1);
  return c.won;
}

function labelOf(c: Cand, total: number, varies: boolean): string {
  const unit = wonLabel(c.won);
  let s: string;
  if (c.per === "month") s = c.count ? `월 ${unit} × ${c.count}개월 = 총 ${wonLabel(total)}` : `월 ${unit} (1년이면 ${wonLabel(total)})`;
  else if (c.per === "semester") s = c.count ? `학기당 ${unit} × ${c.count}학기 = 총 ${wonLabel(total)}` : `학기당 ${unit} (1년이면 ${wonLabel(total)})`;
  else if (c.per === "year") s = c.count && c.count > 1 ? `연 ${unit} × ${c.count}년 = 총 ${wonLabel(total)}` : `연 ${unit}`;
  else s = `${c.max ? "최대 " : ""}${unit}`;
  if (c.kind === "loan") s = `대출·보증 한도 ${s}`;
  if (varies) s += " (조건에 따라 다름)";
  return s;
}

/** "1천5백만원", "1억 2천만원" 같은 한글 섞인 금액을 숫자 만원으로 바꾼다 */
export function normalizeKoreanAmounts(t: string): string {
  return t
    .replace(/(\d+)\s*만\s*(\d{1,3}(?:,\d{3})|\d{1,4})\s*원/g, (_, a, b) => `${Number(a) * 10000 + Number(String(b).replace(/,/g, ""))}원`)
    .replace(/(\d+)\s*억\s*(\d+)\s*천\s*(?:(\d+)\s*백\s*)?만\s*원/g, (_, a, b, c) => `${Number(a) * 10000 + Number(b) * 1000 + Number(c ?? 0) * 100}만원`)
    .replace(/(\d+)\s*억\s*(\d[\d,]*)\s*만\s*원/g, (_, a, b) => `${Number(a) * 10000 + Number(String(b).replace(/,/g, ""))}만원`)
    .replace(/(\d+)\s*천\s*(\d+)\s*백\s*만\s*원/g, (_, a, b) => `${Number(a) * 1000 + Number(b) * 100}만원`)
    .replace(/(\d+)\s*천\s*(\d+)\s*백\s*원/g, (_, a, b) => `${Number(a) * 1000 + Number(b) * 100}원`);
}

/** 숫자는 없지만 금액을 짐작할 수 있는 말 (예: 등록금 전액) */
export function amountHint(b: Pick<Benefit, "support" | "summary">): string | undefined {
  const t = (b.support || b.summary || "").replace(/\s+/g, " ");
  const m = t.match(/(등록금|수업료|학비|입학금|주거비|이자|임차료|월세|치료비|의료비|교육비)[^○ㅇ※,.]{0,6}?(전액|반액|일부|\d{1,3}\s*%)/);
  if (m) return `${m[1]} ${m[2].replace(/\s+/g, "")}`;
  if (/실비/.test(t)) return "실비 지원";
  return undefined;
}

/** 지원 금액 읽기. 못 읽으면 undefined */
export function parseAmount(b: Pick<Benefit, "title" | "support" | "summary">): AmountInfo | undefined {
  const text = normalizeKoreanAmounts((b.support || b.summary || "").replace(/\s+/g, " "));
  if (!text) return undefined;
  const cs = candidates(text, b.title);
  if (!cs.length) return undefined;
  // 현금이 있으면 현금을 먼저 본다. 그 안에서는 처음 나온 금액 (원문이 대개 대표 금액을 먼저 쓴다)
  const cash = cs.filter((c) => c.kind === "cash");
  const pool = cash.length ? cash : cs;
  const pick = pool[0];
  const distinct = new Set(pool.map((c) => `${c.won}|${c.per}`));
  const varies = distinct.size > 1 && pool.some((c) => c !== pick && c.per === pick.per && c.won !== pick.won);
  const total = totalOf(pick);
  return {
    unitWon: pick.won,
    per: pick.per,
    count: pick.count,
    totalWon: total,
    yearWon: yearOf(pick),
    kind: pick.kind,
    varies,
    label: labelOf(pick, total, varies),
  };
}
