import type { ApplyStatus, Benefit, Profile, SourceKey } from "./types.js";
import { normalizeSido, sameSido } from "./regions.js";
import { todayKST } from "./util.js";

export const TAG_LABEL: Record<string, string> = {
  "student:elementary": "초등학생", "student:middle": "중학생", "student:high": "고등학생", "student:university": "대학생", "student:graduate": "대학원생",
  "occ:employee": "재직자", "occ:job_seeker": "구직자·미취업자", "occ:self_employed": "자영업자", "occ:freelancer": "프리랜서",
  "occ:day_worker": "일용근로자", "occ:short_term": "단기근로자", "occ:startup": "(예비)창업자", "occ:farmer": "농업인",
  "occ:fisher": "어업인", "occ:livestock": "축산인", "occ:forestry": "임업인", "occ:sme_worker": "중소기업 재직",
  "special:disability": "장애인", "special:veteran": "국가보훈대상자", "special:illness": "질병·질환자", "special:basic_livelihood": "기초생활수급자",
  "special:near_poor": "차상위계층", "special:military": "군인", "special:regional_talent": "지역인재",
  "family:multicultural": "다문화가족", "family:north_korean_defector": "북한이탈주민", "family:single_parent": "한부모·조손가구",
  "family:single_person": "1인가구", "family:multi_child": "다자녀가구", "family:homeless": "무주택세대", "family:new_resident": "신규전입",
  "family:extended_family": "확대가족", "preg:preparing": "예비부모·난임", "preg:pregnant": "임산부", "preg:birth": "출산·입양",
  "sex:female": "여성", "sex:male": "남성", "biz:preparing": "예비창업자", "biz:operating": "영업 중 사업자", "biz:closing": "경영위기·폐업",
};

export const tagLabel = (t: string) => TAG_LABEL[t] ?? t;

/** 프로필 → 자격 태그, 그리고 사용자가 답한 항목 종류 */
export function profileTags(p: Profile): { tags: Set<string>; answered: Set<string> } {
  const tags = new Set<string>();
  const answered = new Set<string>();
  if (p.student) {
    answered.add("student");
    if (p.student !== "none") tags.add(`student:${p.student}`);
  }
  if (p.occupations) {
    answered.add("occ");
    for (const o of p.occupations) tags.add(`occ:${o}`);
  }
  if (p.household) {
    answered.add("family");
    for (const h of p.household) tags.add(`family:${h}`);
  }
  if (p.special) {
    answered.add("special");
    for (const s of p.special) tags.add(`special:${s}`);
  }
  if (p.pregnancy) {
    answered.add("preg");
    if (p.pregnancy !== "none") tags.add(`preg:${p.pregnancy}`);
  }
  if (p.sex) {
    answered.add("sex");
    tags.add(`sex:${p.sex}`);
  }
  if (p.business) {
    answered.add("biz");
    if (p.business !== "none") {
      tags.add(`biz:${p.business}`);
      if (p.business === "operating") tags.add("occ:self_employed");
      if (p.business === "preparing") tags.add("occ:startup");
    }
  }
  return { tags, answered };
}

export function ageLabel(min?: number, max?: number): string {
  if (min !== undefined && max !== undefined) return `만 ${min}~${max}세`;
  if (min !== undefined) return `만 ${min}세 이상`;
  return `만 ${max}세 이하`;
}

export function medianBand(percent: number): number {
  if (percent <= 50) return 1;
  if (percent <= 75) return 2;
  if (percent <= 100) return 3;
  if (percent <= 200) return 4;
  return 5;
}
const BAND_LABEL = ["", "0~50%", "51~75%", "76~100%", "101~200%", "200% 초과"];
const BAND_MAX = [0, 50, 75, 100, 200];
/** [1,2,3] → "100% 이하", 이어지지 않으면 구간 나열 */
export function bandsLabel(bands: number[]): string {
  const b = [...bands].sort();
  if (b[0] === 1 && b.every((x, i) => x === i + 1) && b[b.length - 1] <= 4) return `${BAND_MAX[b[b.length - 1]]}% 이하`;
  return b.map((x) => BAND_LABEL[x]).join(", ");
}

export function applyStatus(b: Benefit, today = todayKST()): ApplyStatus {
  if (b.closedFlag) return "closed";
  if (b.alwaysOpen && !b.applyEnd) return "always";
  if (b.applyEnd && b.applyEnd < today) return "closed";
  if (b.applyStart && b.applyStart > today) return "upcoming";
  if (b.applyEnd || b.applyStart) return "open";
  if (b.alwaysOpen) return "always";
  return "unknown";
}

export const STATUS_LABEL: Record<ApplyStatus, string> = {
  open: "모집 중",
  always: "상시",
  upcoming: "모집 예정",
  closed: "마감",
  unknown: "기간 확인 필요",
};

export interface MatchResult {
  benefit: Benefit;
  verdict: "match" | "maybe";
  score: number;
  status: ApplyStatus;
  reasons: string[];
  checks: string[];
}

export interface MatchOptions {
  sources?: SourceKey[];
  includeClosed?: boolean;
  strict?: boolean;
  today?: string;
}

function keywordTokens(q?: string): string[] {
  return (q ?? "")
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 1);
}

function keywordScore(b: Benefit, tokens: string[]): number {
  if (!tokens.length) return 0;
  let s = 0;
  const hay = [b.summary, b.support, b.target, b.category, b.keywords.join(" ")].join(" ");
  for (const t of tokens) {
    if (b.title.includes(t)) s += 5;
    else if (b.category.includes(t) || b.keywords.some((k) => k.includes(t))) s += 3;
    else if (hay.includes(t)) s += 1;
  }
  return s;
}

/** 한 항목을 프로필로 판정. 확실히 안 되면 undefined(제외) */
export function evaluate(b: Benefit, p: Profile, opts: MatchOptions = {}): MatchResult | undefined {
  const today = opts.today ?? todayKST();
  const reasons: string[] = [];
  const checks: string[] = [];
  let score = 0;
  let maybe = false;
  const e = b.eligibility;
  const { tags, answered } = profileTags(p);

  // 신청 기간
  const status = applyStatus(b, today);
  if (status === "closed" && !opts.includeClosed) return undefined;
  if (status === "open" || status === "always") score += 1;
  if (status === "closed") score -= 1;
  if (status === "unknown") checks.push("신청 기간을 원문에서 확인하세요");

  // 사업자 대상
  if (e.businessOnly) {
    if (!p.business || p.business === "none") return undefined;
    reasons.push("사업자 대상");
  }

  // 지역
  const sido = normalizeSido(p.sido);
  if (b.region.scope === "local") {
    if (sido) {
      if (!b.region.sido.some((x) => sameSido(x, sido))) return undefined;
      if (b.region.sigungu.length) {
        if (p.sigungu) {
          const ok = b.region.sigungu.some((s) => p.sigungu!.includes(s) || s.includes(p.sigungu!));
          if (!ok) return undefined;
          reasons.push(`${b.region.sido[0]} ${b.region.sigungu.join(", ")} 주민 대상`);
          score += 3;
        } else {
          checks.push(`${b.region.sigungu.join(", ")} 주민만 해당`);
          maybe = true;
        }
      } else {
        reasons.push(`${b.region.sido.join(", ")} 거주자 대상`);
        score += 2;
      }
    } else {
      checks.push(`지역 한정: ${b.region.sido.join(", ")} ${b.region.sigungu.join(", ")}`.trim());
      maybe = true;
    }
  } else if (b.region.scope === "unknown" && b.region.text) {
    checks.push(`지역 조건 확인: ${b.region.text}`);
  }

  // 나이
  if (e.minAge !== undefined || e.maxAge !== undefined) {
    const range = ageLabel(e.minAge, e.maxAge);
    if (p.age !== undefined) {
      if ((e.minAge !== undefined && p.age < e.minAge) || (e.maxAge !== undefined && p.age > e.maxAge)) return undefined;
      reasons.push(`나이 조건 충족 (${range})`);
      score += e.minAge !== undefined && e.maxAge !== undefined && e.maxAge - e.minAge <= 25 ? 2 : 1;
    } else {
      checks.push(`나이 조건: ${range}`);
      maybe = true;
    }
  }

  // 기준 중위소득
  if (e.incomeMedianBands?.length) {
    const label = bandsLabel(e.incomeMedianBands);
    if (p.medianIncomePercent !== undefined) {
      if (!e.incomeMedianBands.includes(medianBand(p.medianIncomePercent))) return undefined;
      reasons.push(`소득 조건 충족 (기준 중위소득 ${label})`);
      score += 2;
    } else {
      checks.push(`소득 조건: 기준 중위소득 ${label}`);
      maybe = true;
    }
  }

  // 기준 중위소득 % 상한
  if (e.medianIncomeMaxPercent !== undefined) {
    if (p.medianIncomePercent !== undefined) {
      if (p.medianIncomePercent > e.medianIncomeMaxPercent) return undefined;
      reasons.push(`소득 조건 충족 (중위소득 ${e.medianIncomeMaxPercent}% 이하)`);
      score += 2;
    } else {
      checks.push(`소득 조건: 기준 중위소득 ${e.medianIncomeMaxPercent}% 이하`);
      maybe = true;
    }
  }

  // 연소득
  if (e.annualIncomeMaxManwon !== undefined || e.annualIncomeMinManwon !== undefined) {
    const label = `연소득 ${e.annualIncomeMinManwon ?? 0}~${e.annualIncomeMaxManwon ?? ""}만원`;
    if (p.annualIncomeManwon !== undefined) {
      if (e.annualIncomeMaxManwon !== undefined && p.annualIncomeManwon > e.annualIncomeMaxManwon) return undefined;
      if (e.annualIncomeMinManwon !== undefined && p.annualIncomeManwon < e.annualIncomeMinManwon) return undefined;
      reasons.push(`소득 조건 충족 (${label})`);
      score += 2;
    } else {
      checks.push(`소득 조건: ${label}`);
      maybe = true;
    }
  }

  // 학자금 지원구간
  if (e.scholarshipBracketMax !== undefined) {
    if (p.scholarshipBracket !== undefined) {
      if (p.scholarshipBracket > e.scholarshipBracketMax) return undefined;
      reasons.push(`학자금 지원구간 충족 (${e.scholarshipBracketMax}구간 이내)`);
      score += 2;
    } else {
      checks.push(`학자금 지원구간 ${e.scholarshipBracketMax}구간 이내 (한국장학재단에서 확인)`);
      maybe = true;
    }
  }

  // 결혼
  if (e.marital) {
    const label = e.marital === "married" ? "기혼자" : "미혼자";
    if (p.married !== undefined) {
      if ((e.marital === "married") !== p.married) return undefined;
      reasons.push(`${label} 대상`);
      score += 1;
    } else {
      checks.push(`${label} 대상`);
      maybe = true;
    }
  }

  // 대상 특성 그룹: 그룹 안은 하나만, 그룹끼리는 모두
  for (const g of e.groups) {
    const hit = g.anyOf.filter((t) => tags.has(t));
    if (hit.length) {
      reasons.push(`${g.label}: ${hit.map(tagLabel).join(", ")}`);
      score += 3;
      continue;
    }
    const prefixes = new Set(g.anyOf.map((t) => t.split(":")[0]));
    const allAnswered = [...prefixes].every((x) => answered.has(x));
    if (opts.strict || allAnswered) return undefined;
    checks.push(`${g.label} 중 하나에 해당해야 함: ${g.anyOf.map(tagLabel).join(", ")}`);
    maybe = true;
    score -= 4;
  }

  // 관심 키워드
  const tokens = keywordTokens(p.keywords);
  if (tokens.length) {
    const ks = keywordScore(b, tokens);
    if (ks > 0) {
      reasons.push(`관심 키워드 일치`);
      score += ks;
    } else score -= 3;
  }

  for (const n of e.notes) checks.push(n);
  score += Math.log10((b.views ?? 0) + 1) * 0.3;
  if (maybe) score -= 2;
  return { benefit: b, verdict: maybe ? "maybe" : "match", score, status, reasons, checks };
}

export function findForProfile(all: Benefit[], p: Profile, opts: MatchOptions = {}) {
  const sources = opts.sources?.length ? new Set(opts.sources) : undefined;
  const results: MatchResult[] = [];
  for (const b of all) {
    if (sources && !sources.has(b.source)) continue;
    const r = evaluate(b, p, opts);
    if (r) results.push(r);
  }
  // 점수 순. '확인 필요'는 점수에서 이미 감점되어 있어 대체로 뒤로 간다
  results.sort((a, b) => b.score - a.score);
  return results;
}

/** 프로필에서 비어 있어 정확도를 떨어뜨리는 항목 */
export function missingProfileHints(p: Profile): string[] {
  const out: string[] = [];
  if (p.age === undefined) out.push("나이");
  if (!p.sido) out.push("사는 지역(시도·시군구)");
  if (p.medianIncomePercent === undefined && p.annualIncomeManwon === undefined) out.push("소득(기준 중위소득 % 또는 연소득)");
  if (!p.student) out.push("학생 여부");
  if (!p.occupations) out.push("취업 상태");
  if (!p.household) out.push("가구 형태");
  return out;
}

export interface SearchOptions {
  sources?: SourceKey[];
  sido?: string;
  includeClosed?: boolean;
  today?: string;
}

export function searchBenefits(all: Benefit[], query: string, opts: SearchOptions = {}) {
  const tokens = keywordTokens(query);
  const sources = opts.sources?.length ? new Set(opts.sources) : undefined;
  const sido = normalizeSido(opts.sido);
  const today = opts.today ?? todayKST();
  const pool = all.filter((b) => {
    if (sources && !sources.has(b.source)) return false;
    if (sido && b.region.scope === "local" && !b.region.sido.some((x) => sameSido(x, sido))) return false;
    if (!opts.includeClosed && applyStatus(b, today) === "closed") return false;
    return true;
  });
  const scoreOf = (b: Benefit, requireAll: boolean) => {
    if (!tokens.length) return 0.1;
    let s = 0;
    for (const t of tokens) {
      const ks = keywordScore(b, [t]) + (b.provider.includes(t) ? 2 : 0);
      if (!ks && requireAll) return 0;
      s += ks;
    }
    return s;
  };
  let scored = pool.map((b) => ({ b, s: scoreOf(b, true) })).filter((x) => x.s > 0);
  let partial = false;
  if (!scored.length && tokens.length > 1) {
    scored = pool.map((b) => ({ b, s: scoreOf(b, false) })).filter((x) => x.s > 0);
    partial = true;
  }
  scored.sort((a, b) => b.s - a.s || (b.b.views ?? 0) - (a.b.views ?? 0));
  return { items: scored.map((x) => ({ benefit: x.b, status: applyStatus(x.b, today) })), partial };
}
