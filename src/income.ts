import type { Benefit, IncomeByAge, Profile } from "./types.js";

/**
 * 원문에서 "나이마다 다른 기준 중위소득 조건"을 읽는다.
 * 예: "15~69세 … 중위소득 100% 이하(청년은 소득 무관)" → 15~69세 100% 이하 + 15~34세 소득 무관
 *
 * 규칙은 "하나라도 맞으면 통과"로 쓴다. 나이를 못 붙인 기준은 모든 나이에 적용해서,
 * 원문을 덜 읽었을 때 받을 수 있는 사람이 빠지지 않고 더 많이 나오는 쪽으로 틀리게 한다.
 */

interface AgeRange {
  minAge?: number;
  maxAge?: number;
}

const DASH = "[~∼～〜–-]";
/** 15~34세, 15세~69세, 20세 이상 24세 이하 | 34세 이하 | 60세 이상 */
const AGE = `(?:만\\s*)?(\\d{1,2})\\s*세?\\s*(?:이상\\s*)?(?:${DASH}\\s*|(?<=이상\\s*))(?:만\\s*)?(\\d{1,2})\\s*세(?:\\s*(?:이하|미만))?|(?:만\\s*)?(\\d{1,2})\\s*세\\s*(이하|미만|이상)`;
/** 120% 이하, 120%~150% 이하, 120% 초과 ~ 180% 이하 */
const LIMIT = `중위\\s*소득\\s*(?:의\\s*)?(?:(\\d{2,3})\\s*%?\\s*(?:초과|이상)?\\s*${DASH}\\s*)?(\\d{2,3})\\s*%\\s*(?:이하|이내|미만|까지)`;
const FREE = `소득\\s*(?:수준|기준|요건|조건)?\\s*(?:(?:및|,|·)\\s*재산\\s*)?(?:과|와|은|는|에|이)?\\s*(?:무관|상관\\s*없|관계\\s*없|제한\\s*없|없음)`;
const TOKEN = new RegExp(`(?<age>${AGE})|(?<limit>${LIMIT})|(?<free>${FREE})|(?<youth>청년)|(?<sep>[()\\n])`, "g");
/** 신청자가 아니라 자녀의 나이인 경우 */
const CHILD_AFTER = /^\s*(?:의|인)?\s*(?:\S{1,6}\s*)?(?:자녀|아동|영유아|소아|환아)/;

const plain = (s: string) => s.replace(/\((?=[^()?])/g, "(?:");
const YOUTH_AGE = new RegExp(`(?:${plain(AGE)})(?:인)?\\s*(?:의\\s*)?청년`);

function parseAge(text: string): AgeRange | undefined {
  const m = new RegExp(AGE).exec(text);
  if (!m) return undefined;
  if (m[2] !== undefined) {
    const maxAge = Number(m[2]) - (/미만$/.test(m[0]) ? 1 : 0);
    return Number(m[1]) <= maxAge ? { minAge: Number(m[1]), maxAge } : undefined;
  }
  const n = Number(m[3]);
  if (m[4] === "이상") return { minAge: n };
  return { maxAge: m[4] === "미만" ? n - 1 : n };
}

const covers = (r: AgeRange, age: number) => (r.minAge === undefined || age >= r.minAge) && (r.maxAge === undefined || age <= r.maxAge);

/** 그 나이에 적용되는 규칙. 원문과 코드의 나이가 한 살 어긋난 경우(69세/70세)는 옆 나이의 규칙을 쓴다 */
export function incomeRulesFor(rules: IncomeByAge[], age: number | undefined): IncomeByAge[] {
  if (age === undefined) return rules;
  for (const a of [age, age - 1, age + 1]) {
    const hit = rules.filter((r) => covers(r, a));
    if (hit.length) return hit;
  }
  return [];
}

export const passesIncome = (r: IncomeByAge, percent: number) => percent >= (r.minPercent ?? 0) && percent <= (r.maxPercent ?? Infinity);

/** 겹치는 규칙들을 사람이 읽는 한 마디로. 상한이 없는 규칙이 있으면 "소득 무관" */
export function incomeRulesLabel(rules: IncomeByAge[]): string {
  if (rules.some((r) => r.maxPercent === undefined)) return "소득 무관";
  const max = Math.max(...rules.map((r) => r.maxPercent!));
  const min = Math.min(...rules.map((r) => r.minPercent ?? 0));
  return min > 0 ? `기준 중위소득 ${min}~${max}%` : `기준 중위소득 ${max}% 이하`;
}

const isKua = (title: string) => /^국민취업지원제도$/.test(title.trim());

/**
 * 지역 고용센터가 올린 국민취업지원제도는 원문에 나이별 기준이 빠져 있다("Ⅱ유형 소득,재산무관"만 있음).
 * 같은 전국 사업이므로 정부24 원문(149200005007)의 II유형 기준을 쓴다.
 */
export function knownIncomeByAge(title: string, maxAge?: number): IncomeByAge[] | undefined {
  if (!isKua(title) || (maxAge !== undefined && maxAge <= 34)) return undefined;
  return [
    { minAge: 15, maxAge: 34 },
    { minAge: 35, maxAge: 69, maxPercent: 100 },
  ];
}

/** 입력값으로 알 수 있는 국민취업지원제도 특정계층 후보 */
const KUA_GROUPS: [string, string][] = [
  ["special:basic_livelihood", "생계급여 수급자"],
  ["special:veteran", "국가유공자 가구"],
  ["family:single_parent", "한부모"],
  ["family:north_korean_defector", "북한이탈주민"],
  ["family:multicultural", "결혼이민자"],
  ["occ:self_employed", "영세 자영업자"],
  ["occ:freelancer", "노무제공자"],
  ["occ:day_worker", "건설일용직"],
];

/**
 * 소득이 기준을 넘어도 예외로 받을 수 있는 사업이면 확인할 것 한 줄을 돌려준다. 예외가 없으면 undefined.
 *
 * 국민취업지원제도: 정부24 원문에는 없지만 고용24 안내에 두 가지 예외가 있다 (2026-12-27 확인).
 *  - 병역 기간만큼 청년 나이를 최대 37세까지 늘려 줌
 *  - II유형 특정계층은 소득을 안 봄
 * https://m.work24.go.kr/ua/z/z/1300/selectEmssRqutIntro.do
 * 특정계층에는 신용회복지원자, 산재 장해자처럼 우리가 묻지 않는 것도 있어서, 나이만 맞으면 입력값으로는 예외가 아니라고 말할 수 없다.
 */
export function incomeExceptionCheck(b: Pick<Benefit, "title" | "eligibility">, p: Profile, tags: Set<string>): string | undefined {
  if (!isKua(b.title) || p.age === undefined) return undefined;
  // 원문 나이(15~69세) 밖이면 예외도 해당하지 않는다
  if (!b.eligibility.incomeByAge?.some((r) => covers(r, p.age!))) return undefined;
  const mine = KUA_GROUPS.filter(([t]) => tags.has(t)).map(([, l]) => l);
  const who = mine.length ? mine.join("·") : "기초연금·생계급여 수급자, 한부모, 결혼이민자, 신용회복지원자";
  const army = p.age >= 35 && p.age <= 37 && p.sex !== "female" ? "군 복무를 했거나(그 기간만큼 37세까지 청년으로 인정) " : "";
  return `소득은 기준을 넘지만 ${army}특정계층(${who} 등)이면 소득을 안 봐요. 해당하는지 고용센터(1350)에 확인하세요`;
}

/** 나이마다 소득 기준이 다를 때만 규칙을 돌려준다. 모든 나이가 같으면 undefined (기존 방식으로 판정) */
export function parseIncomeByAge(text: string, minAge = 0, maxAge = 99): IncomeByAge[] | undefined {
  const youthText = YOUTH_AGE.exec(text)?.[0];
  const youth = youthText ? parseAge(youthText) : undefined;
  const rules: IncomeByAge[] = [];
  let subject: AgeRange | undefined;
  let stack: (AgeRange | undefined)[] = [];
  let ageEnd = -100;
  for (const m of text.matchAll(TOKEN)) {
    const g = m.groups!;
    const end = m.index + m[0].length;
    if (g.sep === "\n") {
      subject = undefined;
      stack = [];
    } else if (g.sep === "(") stack.push(subject);
    else if (g.sep === ")") subject = stack.length ? stack.pop() : subject;
    else if (g.age) {
      if (CHILD_AFTER.test(text.slice(end, end + 20))) continue;
      subject = parseAge(g.age);
      ageEnd = end;
    } else if (g.youth) {
      // "34세 이하인 청년"은 이미 나이가 붙어 있다. 나이 없는 "청년"은 원문이 정한 청년 나이를 쓴다
      if (m.index - ageEnd > 4) subject = youth;
    } else {
      let who = subject;
      // 나이가 뒤에 붙는 모양: "180% 이하(만35세~45세 이하)", "(중위소득 50%이하) 청년(15~39세)"
      if (!who) {
        const after = /^\)?[^,()\n]{0,12}\(([^()\n]{3,25})\)/.exec(text.slice(end));
        if (after) who = parseAge(after[1]);
      }
      const limit = g.limit ? new RegExp(LIMIT).exec(g.limit)! : undefined;
      const maxPercent = limit ? Number(limit[2]) : undefined;
      if (maxPercent !== undefined && (maxPercent < 30 || maxPercent > 300)) continue;
      const minPercent = who && limit?.[1] ? Number(limit[1]) : undefined;
      rules.push({ ...who, minPercent, maxPercent });
    }
  }
  const labels = new Set<string>();
  for (let a = minAge; a <= maxAge; a++) {
    const hit = rules.filter((r) => covers(r, a));
    if (hit.length) labels.add(incomeRulesLabel(hit));
  }
  if (labels.size < 2) return undefined;
  const seen = new Set<string>();
  return rules.filter((r) => {
    const k = [r.minAge, r.maxAge, r.minPercent, r.maxPercent].join("|");
    return !seen.has(k) && !!seen.add(k);
  });
}
