/** 출처 구분 */
export type SourceKey = "gov24" | "youth" | "scholarship";

export const SOURCE_LABEL: Record<SourceKey, string> = {
  gov24: "정부24 공공서비스(보조금24)",
  youth: "온통청년 청년정책",
  scholarship: "한국장학재단 학자금지원정보",
};

export const SOURCE_SHORT: Record<SourceKey, string> = {
  gov24: "정부지원",
  youth: "청년정책",
  scholarship: "장학금",
};

/**
 * 자격 태그. 사용자 프로필도 같은 태그 집합으로 바꿔서 비교한다.
 *  student:elementary|middle|high|university|graduate
 *  occ:employee|job_seeker|self_employed|freelancer|day_worker|short_term|startup|farmer|fisher|livestock|forestry|sme_worker
 *  special:disability|veteran|illness|basic_livelihood|near_poor|military|regional_talent
 *  family:multicultural|north_korean_defector|single_parent|single_person|multi_child|homeless|new_resident|extended_family
 *  preg:preparing|pregnant|birth
 *  sex:female|male
 *  biz:preparing|operating|closing
 */
export type Tag = string;

export interface TagGroup {
  /** 사람이 읽는 묶음 이름 (예: "대상 특성") */
  label: string;
  /** 이 중 하나 이상에 해당해야 함 */
  anyOf: Tag[];
}

/** 나이별 소득 규칙. 나이가 없으면 모든 나이, maxPercent 가 없으면 소득 무관 */
export interface IncomeByAge {
  minAge?: number;
  maxAge?: number;
  /** 기준 중위소득 % */
  minPercent?: number;
  maxPercent?: number;
}

/** 원문에는 있지만 조건 코드에 없고 우리가 묻지도 않는 좁은 대상. unless 태그가 있는 사람에게는 쓰지 않는다 */
export interface HiddenTarget {
  label: string;
  unless?: Tag[];
}

export interface Eligibility {
  minAge?: number;
  maxAge?: number;
  /** 기준 중위소득 구간: 1(0~50%) 2(51~75%) 3(76~100%) 4(101~200%) 5(200% 초과) 중 허용되는 것 */
  incomeMedianBands?: number[];
  /** 기준 중위소득 몇 % 이하 (자유 텍스트에서 읽은 값) */
  medianIncomeMaxPercent?: number;
  /** 나이마다 소득 기준이 다를 때. 그 나이의 규칙 중 하나라도 맞으면 통과하고, 위 두 값보다 먼저 쓴다 */
  incomeByAge?: IncomeByAge[];
  /** 연소득 상한/하한 (만원) */
  annualIncomeMaxManwon?: number;
  annualIncomeMinManwon?: number;
  /** 학자금 지원구간 상한 (1~10) */
  scholarshipBracketMax?: number;
  /** 결혼 여부 조건 */
  marital?: "married" | "single";
  /** 그룹 사이는 AND, 그룹 안은 OR */
  groups: TagGroup[];
  /** 개인이 아니라 사업자·법인 대상 */
  businessOnly?: boolean;
  /** 있으면 "조건 맞음"이 아니라 "확인 필요" */
  hiddenTargets?: HiddenTarget[];
  /** 자동으로 판정하지 못한 조건 (사람이 확인할 것) */
  notes: string[];
}

export interface RegionScope {
  scope: "national" | "local" | "unknown";
  /** 정규화된 시도명 (예: "서울특별시") */
  sido: string[];
  /** 시군구명 (알 수 있을 때) */
  sigungu: string[];
  text?: string;
}

export type ApplyStatus = "open" | "always" | "upcoming" | "closed" | "unknown";

export interface Benefit {
  id: string; // "<source>:<sourceId>"
  source: SourceKey;
  sourceId: string;
  title: string;
  summary: string;
  category: string;
  provider: string;
  providerType?: string;
  region: RegionScope;
  target: string;
  criteria: string;
  support: string;
  applyMethod: string;
  applyPeriodText: string;
  applyStart?: string; // YYYY-MM-DD
  applyEnd?: string; // YYYY-MM-DD
  alwaysOpen?: boolean;
  closedFlag?: boolean;
  url?: string;
  contact?: string;
  keywords: string[];
  views?: number;
  updatedAt?: string;
  eligibility: Eligibility;
  /** 상세 보기용 추가 항목 (한국어 라벨 → 값) */
  details: Record<string, string>;
  sample?: boolean;
}

export interface SourceMeta {
  count: number;
  fetchedAt: string;
  sample: boolean;
  origin: string;
  /** 원자료 기준일 (파일 이름 등에서 읽은 값, YYYY-MM-DD) */
  dataDate?: string;
}

export interface CacheFile {
  version: 1;
  generatedAt: string;
  sources: Partial<Record<SourceKey, SourceMeta>>;
  benefits: Benefit[];
}

export type StudentLevel = "none" | "elementary" | "middle" | "high" | "university" | "university_leave" | "graduate";

export interface Profile {
  age?: number;
  sex?: "male" | "female";
  sido?: string;
  sigungu?: string;
  medianIncomePercent?: number;
  annualIncomeManwon?: number;
  scholarshipBracket?: number;
  student?: StudentLevel;
  occupations?: string[];
  household?: string[];
  special?: string[];
  pregnancy?: string;
  married?: boolean;
  business?: "none" | "preparing" | "operating" | "closing";
  keywords?: string;
}
