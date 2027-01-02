import type { ApplyStatus, Benefit, Profile, SourceKey } from "./types.js";
import { normalizeSido, sameSido } from "./regions.js";
import { incomeExceptionCheck, incomeRulesFor, incomeRulesLabel, passesIncome } from "./income.js";
import { todayKST } from "./util.js";

export const TAG_LABEL: Record<string, string> = {
  "student:elementary": "초등학생", "student:middle": "중학생", "student:high": "고등학생", "student:university": "대학생", "student:on_leave": "대학 휴학생", "student:university_leave": "대학 휴학생", "student:graduate": "대학원생",
  "occ:employee": "재직자", "occ:job_seeker": "구직자·미취업자", "occ:self_employed": "자영업자", "occ:freelancer": "프리랜서",
  "occ:day_worker": "일용근로자", "occ:short_term": "단기근로자", "occ:startup": "(예비)창업자", "occ:farmer": "농업인",
  "occ:fisher": "어업인", "occ:livestock": "축산인", "occ:forestry": "임업인", "occ:sme_worker": "중소기업 재직",
  "special:disability": "장애인", "special:veteran": "국가보훈대상자", "special:illness": "질병·질환자", "special:basic_livelihood": "기초생활수급자",
  "special:near_poor": "차상위계층", "special:military": "군인", "special:foreigner": "외국인", "special:regional_talent": "지역인재",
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
    if (p.student === "university_leave") {
      tags.add("student:university");
      tags.add("student:on_leave");
    } else if (p.student !== "none") tags.add(`student:${p.student}`);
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
  /** 여러 항목을 판정할 때 한 번만 계산해 넘긴다 */
  prepared?: PreparedProfile;
}

type PreparedProfile = ReturnType<typeof prepareProfile>;
export const prepareProfile = (p: Profile) => ({ ...profileTags(p), sido: normalizeSido(p.sido) });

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


/**
 * 제목만 봐도 대상이 정해지는 사업. 원자료의 대상 특성 코드가 넓게 찍혀 있어도
 * (예: 중증장애인 훈련수당에 '구직자' 코드) 제목의 대상을 따른다.
 */
const TITLE_TRAITS: { re: RegExp; not?: RegExp; dim: string; anyOf: string[]; label: string }[] = [
  {
    re: /장애인|장애아|장애학생|발달장애|중증장애|장애청년/,
    not: /가족|부모|보호자|자녀|고용|사업주|기업|활동지원사|주차|비장애|편의/,
    dim: "special",
    anyOf: ["special:disability"],
    label: "장애인",
  },
  { re: /외국인/, not: /고용|사업주|기업|관광/, dim: "special", anyOf: ["special:foreigner"], label: "외국인" },
  {
    re: /재직자|재직\s*청년|재직\s*중인|직장인|근로자/,
    not: /사업주|기업 ?지원|고용주|구직|미취업|채용/,
    dim: "occ",
    anyOf: ["occ:employee", "occ:sme_worker", "occ:day_worker", "occ:short_term", "occ:freelancer"],
    label: "재직자·근로자",
  },
];

const UNIV_ENROLLED = /대학(?:교|\(원\)|원)?[^\n]{0,15}재학/;

/** 한 항목을 프로필로 판정. 확실히 안 되면 undefined(제외) */
export function evaluate(b: Benefit, p: Profile, opts: MatchOptions = {}): MatchResult | undefined {
  const today = opts.today ?? todayKST();
  const reasons: string[] = [];
  const checks: string[] = [];
  let score = 0;
  let maybe = false;
  const e = b.eligibility;
  const { tags, answered, sido } = opts.prepared ?? prepareProfile(p);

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

  // 원문에만 있는 좁은 대상 (수산물 수출, 상수원 주민, 난민 등)
  for (const h of e.hiddenTargets ?? []) {
    if (h.unless?.some((t) => tags.has(t))) continue;
    checks.push(h.label);
    maybe = true;
    score -= 4;
  }

  // 지역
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
  } else if (b.region.scope === "unknown" && b.region.sido.length) {
    // 지자체 사업인데 원자료 지역 코드가 전국으로 되어 있는 것
    const where = `${b.region.sido[0]}${b.region.sigungu.length ? " " + b.region.sigungu.join(", ") : ""}`;
    const sameS = !!sido && b.region.sido.some((x) => sameSido(x, sido));
    const sameG = !b.region.sigungu.length || (!!p.sigungu && b.region.sigungu.some((s) => p.sigungu!.includes(s) || s.includes(p.sigungu!)));
    if (sameS && sameG) {
      reasons.push(`${where} 사업 (사는 곳과 같음)`);
      score += 1;
    } else {
      checks.push(`${where} 지자체 사업: 다른 지역 주민도 신청할 수 있는지 확인`);
      maybe = true;
      score -= 2;
    }
  } else if (b.region.scope === "unknown" && b.region.text) {
    checks.push(`지역 조건 확인: ${b.region.text}`);
    maybe = true;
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

  // 나이마다 다른 소득 기준 (예: 청년은 소득 무관, 35세부터 중위소득 100% 이하)
  let exception: string | undefined;
  const incomeRules = incomeRulesFor(e.incomeByAge ?? [], p.age);
  if (incomeRules.length) {
    const label = incomeRulesLabel(incomeRules);
    const free = incomeRules.some((r) => r.maxPercent === undefined && r.minPercent === undefined);
    if (p.medianIncomePercent !== undefined) {
      if (incomeRules.some((r) => passesIncome(r, p.medianIncomePercent!))) {
        reasons.push(`소득 조건 충족 (${label})`);
        score += 2;
      } else {
        exception = incomeExceptionCheck(b, p, tags);
        if (!exception) return undefined;
        checks.unshift(exception);
        maybe = true;
      }
    } else if (!free) {
      checks.push(`소득 조건: ${label}`);
      maybe = true;
    }
    if (p.age === undefined) checks.push("나이마다 소득 기준이 달라요. 나이를 알려 주면 더 정확해요");
    else if (incomeRules.length > 1 && !exception) checks.push("유형마다 소득 기준이 달라요. 본인에게 맞는 유형을 원문에서 확인하세요");
  }

  // 기준 중위소득
  if (!incomeRules.length && e.incomeMedianBands?.length) {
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
  if (!incomeRules.length && e.medianIncomeMaxPercent !== undefined) {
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

  // 제목으로 정해지는 대상 (장애인, 외국인, 재직자)
  for (const t of TITLE_TRAITS) {
    if (!t.re.test(b.title) || (t.not && t.not.test(b.title))) continue;
    if (t.anyOf.some((x) => tags.has(x))) continue;
    if (answered.has(t.dim)) return undefined;
    checks.push(`${t.label} 대상 사업`);
    maybe = true;
    score -= 3;
  }

  if (b.source === "scholarship" && tags.has("student:on_leave")) {
    checks.push("휴학 중에는 신청할 수 없는 장학금이 많습니다. 복학 학기 신청 가능 여부를 확인하세요");
  }

  // 참여 제한에 대학 재학생이 들어 있는 경우 (예: 대학 재학생 참여 제한)
  if (tags.has("student:university")) {
    const restrict = e.notes.find((n) => n.startsWith("참여 제한") && UNIV_ENROLLED.test(n));
    if (restrict) {
      const leaveListed = /휴학/.test(restrict);
      if (tags.has("student:on_leave")) {
        if (leaveListed) return undefined;
        checks.push("대학 재학생은 참여 제한: 휴학생은 해당하지 않을 수 있으니 확인하세요");
      } else {
        if (opts.strict) return undefined;
        checks.push("대학 재학생은 참여 제한 (졸업예정자 예외 등은 원문 확인)");
      }
      maybe = true;
    }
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
  if (maybe) {
    if (opts.strict) return undefined;
    score -= 2;
  }
  return { benefit: b, verdict: maybe ? "maybe" : "match", score, status, reasons, checks };
}

export function findForProfile(all: Benefit[], p: Profile, opts: MatchOptions = {}) {
  const sources = opts.sources?.length ? new Set(opts.sources) : undefined;
  const results: MatchResult[] = [];
  const o = { ...opts, today: opts.today ?? todayKST(), prepared: prepareProfile(p) };
  for (const b of all) {
    if (sources && !sources.has(b.source)) continue;
    const r = evaluate(b, p, o);
    if (r) results.push(r);
  }
  // 점수 순. '확인 필요'는 점수에서 이미 감점되어 있어 대체로 뒤로 간다
  results.sort((a, b) => b.score - a.score);
  // 같은 사업이 여러 번 올라온 경우(부처·과 이름만 다른 중복 등록) 점수 높은 하나만 남긴다
  const seen = new Set<string>();
  return results.filter((r) => {
    const k = `${r.benefit.source}|${r.benefit.title.replace(/\s+/g, "")}|${(r.benefit.support || r.benefit.summary).replace(/\s+/g, "").slice(0, 40)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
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
