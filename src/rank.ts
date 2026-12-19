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
 */
import type { MatchResult } from "./engine.js";
import { AmountInfo, amountHint, parseAmount, wonLabel } from "./amount.js";
import { todayKST } from "./util.js";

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

export function rankOne(r: MatchResult, opts: { today?: string; hasKeywords?: boolean } = {}): RankInfo {
  const today = opts.today ?? todayKST();
  const why: string[] = [];

  const open = openChecks(r);
  const penalty = Math.min(20, open.reduce((s, c) => s + (NARROW.test(c) ? 6 : 3), 0));
  // 내 조건과 맞춘 정도: 기존 판정 점수(지역·나이·대상·소득 일치) 0~10을 비중으로 쓴다
  const spec = Math.max(0, Math.min(10, r.score)) / 10;
  const fit = (r.verdict === "match" ? 26 + 24 * spec : 12 + 16 * spec) - penalty;
  if (r.verdict === "match") why.push(open.length ? `조건 맞음 (원문 확인 ${open.length}개)` : "조건 모두 맞음");
  else why.push(`확인할 조건 ${open.length}개`);

  const amount = parseAmount(r.benefit);
  let money: number;
  const hint = amount ? undefined : amountHint(r.benefit);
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

export function rankResults(results: MatchResult[], opts: { today?: string; hasKeywords?: boolean } = {}): RankedResult[] {
  const ranked = results.map((r) => ({ ...r, rank: rankOne(r, opts) }));
  ranked.sort((a, b) => b.rank.total - a.rank.total);
  return ranked;
}

/** 순위 목록 한 줄 금액 표시 */
export function amountText(r: RankInfo): string {
  if (r.amount) return r.amount.label;
  return r.amountHint ? `금액 미정 (${r.amountHint})` : "금액 미정 (원문 확인)";
}

export { wonLabel };
