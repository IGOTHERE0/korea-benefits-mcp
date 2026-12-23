/**
 * 받을 금액, 조건이 맞는 정도, 마감까지 남은 기간을 합쳐 순위를 매긴다.
 *  - 조건 (최대 50점): "조건 맞음" 26점, "확인 필요" 12점에 내 조건과 실제로 맞춘 정도(지역·나이·대상·소득이
 *    맞을수록 높은 기존 판정 점수, 최대 24점·16점)를 더하고, 아직 확인 못 한 조건만큼 뺌.
 *    아무 조건도 없는 사업은 누구에게나 '조건 맞음'이라 맞춘 점수가 없어 뒤로 간다
 *    (특정 자격·학년·학력·전공처럼 대상이 좁은 조건 6점, 그 밖의 조건 3점, 최대 20점)
 *  - 금액 (최대 40점): 1년에 받는 금액 기준 로그 눈금. 10만원 0점, 100만원 ≈ 13점, 1,000만원 ≈ 27점, 1억 40점.
 *    대출·보증은 갚아야 하는 돈이라 한도의 5%(대략 이자 아끼는 몫)만 치고, 현금 100만원 점수를 넘지 않게 한다.
 *    금액을 못 읽으면 50만원과 같은 점수(≈ 9점).
 *  - 마감 (최대 10점): 모집 중이고 30일 안에 마감 10점, 그 밖의 모집 중 7점, 상시 6점, 모집 예정 3점, 기간 모름 2점, 마감 0점
 *  - 관심 단어를 넣었는데 맞지 않으면 15점 뺌
 *  - 명장·의료인·어업인처럼 특정 직업·자격 대상으로 보이는데 내 조건에 그 직업이 없으면 25점 뺌
 */
import type { MatchResult } from "./engine.js";
import { profileTags } from "./engine.js";
import type { Benefit, Profile } from "./types.js";
import { AmountInfo, amountHint, parseAmount, wonLabel } from "./amount.js";
import { todayKST } from "./util.js";

/**
 * 제목·지원 대상 글로 보이는 직업·자격 대상. 원자료에 코드로 없어 '조건 맞음'으로 나오지만
 * 해당 직업이 아닌 사람은 대개 못 받는다 (예: 대한민국명장, 지역필수의사).
 * anyOf 태그 중 하나가 내 조건에 있으면 깎지 않는다.
 */
const JOB_TARGETS: { re: RegExp; label: string; anyOf?: string[] }[] = [
  { re: /명장(?!\s*\d?\s*동)|숙련\s*기술|기능\s*경기|기능\s*장려|기능한국인/, label: "숙련기술인·명장" },
  { re: /의사(?![상자])|전문의|의료인|간호사|간호인력|약사|한의사|치과의사|의대생|간호대/, label: "의료인" },
  { re: /교사|교원|교직원|보육교사|강사\s*(?:처우|수당)/, label: "교사·교원" },
  { re: /공무원|(?<!제대|전역|예비역)군인(?!재)|장병|부사관|간부|소방관|경찰관|군\s*복무/, label: "공무원·군인", anyOf: ["special:military"] },
  { re: /어업인|어촌|해녀|어선|수산업|양식/, label: "어업인", anyOf: ["occ:fisher"] },
  { re: /농업인|농업경영체|영농|농가|귀농|스마트팜|농촌\s*정착/, label: "농업인·귀농", anyOf: ["occ:farmer"] },
  { re: /축산|한우|양돈|낙농|가축/, label: "축산인", anyOf: ["occ:livestock"] },
  { re: /임업인|산림\s*경영|임가/, label: "임업인", anyOf: ["occ:forestry"] },
  { re: /예술인|예술가|창작자|작가|문화예술단체|청년예술/, label: "예술인" },
  { re: /체육인|운동선수|선수\s|국가대표|체육지도자/, label: "체육인·선수" },
  { re: /연구원|연구자|과학기술인|박사후|신진\s*연구/, label: "연구자" },
  { re: /피해자|유족|유가족|보훈|참전|의사자|의상자|민주화|형제복지원|퇴소자/, label: "피해자·유족·보훈", anyOf: ["special:veteran"] },
  { re: /자립준비청년|보호\s*종료|보호종료/, label: "자립준비청년" },
  { re: /운전\s*기사|택시\s*(?:기사|운수|종사|운전)|화물\s*(?:운송|자동차|차\s*운전)|버스\s*기사|대리운전|운수\s*종사/, label: "운수 종사자" },
];

type JobBenefit = Pick<Benefit, "title" | "target"> & { eligibility?: Benefit["eligibility"] };

/** 사업 글에서만 정해지는 값은 한 번만 계산한다 (무료 서버 CPU가 0.15개라 검색마다 다시 하면 느리다) */
const jobHits = new WeakMap<object, typeof JOB_TARGETS>();
const amounts = new WeakMap<Benefit, { amount?: AmountInfo; hint?: string }>();

function amountOf(b: Benefit) {
  let v = amounts.get(b);
  if (!v) {
    const amount = parseAmount(b);
    v = { amount, hint: amount ? undefined : amountHint(b) };
    amounts.set(b, v);
  }
  return v;
}

function jobTargetsOf(b: JobBenefit) {
  const known = jobHits.get(b);
  if (known) return known;
  // 제목, 지원 대상 앞부분, 원문의 특정·추가 자격 앞부분만 본다 (본문 전체는 다른 사람 이야기가 섞여 잘못 걸린다)
  const quals = (b.eligibility?.notes ?? []).filter((n) => /^(특정 자격|추가 자격)/.test(n)).map((n) => n.slice(0, 120));
  const text = `${b.title} ${(b.target || "").slice(0, 200)} ${quals.join(" ")}`;
  const hits = JOB_TARGETS.filter((j) => j.re.test(text));
  jobHits.set(b, hits);
  return hits;
}

/** 이 사업이 특정 직업·자격 대상으로 보이는데 내 조건에 그 직업이 없으면 그 이름 */
export function jobTargetMismatch(b: JobBenefit, p?: Profile): string | undefined {
  const hits = jobTargetsOf(b);
  if (!hits.length) return undefined;
  const tags = p ? profileTags(p).tags : new Set<string>();
  for (const j of hits) {
    if (j.anyOf?.some((t) => tags.has(t))) continue;
    return j.label;
  }
  return undefined;
}

const JOB_PENALTY = 25;

/** 새 자료를 받은 뒤 첫 검색이 느리지 않게 미리 계산한다. 다른 요청이 막히지 않도록 조금씩 나눠 한다 */
export async function warmRank(all: Benefit[], chunk = 100): Promise<void> {
  for (let i = 0; i < all.length; i += chunk) {
    for (const b of all.slice(i, i + chunk)) {
      amountOf(b);
      jobTargetsOf(b);
    }
    await new Promise((r) => setImmediate(r));
  }
}

export interface RankInfo {
  total: number;
  fit: number;
  money: number;
  deadline: number;
  amount?: AmountInfo;
  /** 금액을 숫자로 못 읽었을 때 원문의 말 (예: 등록금 전액) */
  amountHint?: string;
  /** 마감까지 남은 날 (모집 중이고 마감일이 있을 때) */
  daysLeft?: number;
  /** 사람이 읽는 순위 근거 */
  why: string[];
}

export type RankedResult = MatchResult & { rank: RankInfo };

const MONEY_MAX = 40;
const UNKNOWN_MONEY_WON = 500_000;
const LOAN_CAP_WON = 1_000_000;

function moneyPoints(won: number): number {
  if (won <= 100_000) return 0;
  return Math.min(MONEY_MAX, (Math.log10(won / 100_000) / 3) * MONEY_MAX);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000);
}

/** 사용자가 원문에서 확인해야 할 조건 (신청 기간 안내는 마감 점수에서 따로 본다) */
function openChecks(r: MatchResult): string[] {
  return r.checks.filter((c) => !/^신청 기간을 원문/.test(c));
}
/** 대상이 좁아 맞지 않을 가능성이 큰 조건 */
const NARROW = /^(특정 자격|추가 자격|학년|학력 요건|전공 요건|특화 요건|성적 기준|참여 제한|자격 제한)/;

export interface RankOptions {
  today?: string;
  hasKeywords?: boolean;
  /** 직업·자격 대상 확인에 씀 */
  profile?: Profile;
}

export function rankOne(r: MatchResult, opts: RankOptions = {}): RankInfo {
  const today = opts.today ?? todayKST();
  const why: string[] = [];

  const open = openChecks(r);
  const penalty = Math.min(20, open.reduce((s, c) => s + (NARROW.test(c) ? 6 : 3), 0));
  // 내 조건과 맞춘 정도: 기존 판정 점수(지역·나이·대상·소득 일치) 0~10을 비중으로 쓴다
  const spec = Math.max(0, Math.min(10, r.score)) / 10;
  // 관심 단어로 이 사업을 직접 찾은 경우(예: "예술")는 깎지 않는다
  const job = r.reasons.includes("관심 키워드 일치") ? undefined : jobTargetMismatch(r.benefit, opts.profile);
  const fit = (r.verdict === "match" ? 26 + 24 * spec : 12 + 16 * spec) - penalty - (job ? JOB_PENALTY : 0);
  if (r.verdict === "match") why.push(open.length ? `조건 맞음 (원문 확인 ${open.length}개)` : "조건 모두 맞음");
  else why.push(`확인할 조건 ${open.length}개`);
  if (job) why.push(`${job} 대상으로 보여 점수를 낮춤`);

  const { amount, hint } = amountOf(r.benefit);
  let money: number;
  if (amount) {
    money = amount.kind === "loan" ? Math.min(moneyPoints(amount.yearWon * 0.05), moneyPoints(LOAN_CAP_WON)) : moneyPoints(amount.yearWon);
    if (amount.kind === "loan") why.push("대출·보증은 갚아야 하는 돈이라 금액 점수를 낮게 침");
  } else {
    money = moneyPoints(UNKNOWN_MONEY_WON);
    why.push("금액 미정이라 금액 점수는 중간값");
  }

  let deadline = 0;
  let daysLeft: number | undefined;
  const b = r.benefit;
  if (r.status === "open") {
    if (b.applyEnd) {
      daysLeft = daysBetween(today, b.applyEnd);
      deadline = daysLeft <= 30 ? 10 : 7;
      why.push(daysLeft === 0 ? "오늘 마감" : `마감 ${daysLeft}일 남음`);
    } else {
      deadline = 7;
      why.push("모집 중");
    }
  } else if (r.status === "always") {
    deadline = 6;
    why.push("상시 신청");
  } else if (r.status === "upcoming") {
    deadline = 3;
    why.push(b.applyStart ? `${b.applyStart} 모집 시작` : "모집 예정");
  } else if (r.status === "unknown") {
    deadline = 2;
    why.push("신청 기간 확인 필요");
  } else {
    why.push("마감됨");
  }

  let total = fit + money + deadline;
  if (opts.hasKeywords && !r.reasons.includes("관심 키워드 일치")) total -= 15;

  return { total: Math.round(total * 10) / 10, fit: Math.round(fit * 10) / 10, money: Math.round(money * 10) / 10, deadline, amount, amountHint: hint, daysLeft, why };
}

export function rankResults(results: MatchResult[], opts: RankOptions = {}): RankedResult[] {
  const o = { ...opts, today: opts.today ?? todayKST() };
  const ranked = results.map((r) => ({ ...r, rank: rankOne(r, o) }));
  ranked.sort((a, b) => b.rank.total - a.rank.total);
  return ranked;
}

/** 순위 목록 한 줄 금액 표시 */
export function amountText(r: RankInfo): string {
  if (r.amount) return r.amount.label;
  return r.amountHint ? `금액 미정 (${r.amountHint})` : "금액 미정 (원문 확인)";
}

export { wonLabel };
