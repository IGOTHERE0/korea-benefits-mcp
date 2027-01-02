/**
 * 행정안전부_대한민국 공공서비스(혜택) 정보 (정부24 / 보조금24)
 * https://www.data.go.kr/data/15113968/openapi.do
 * 호스트: https://api.odcloud.kr/api  · 인증: serviceKey (공공데이터포털 일반 인증키)
 */
import type { Benefit, TagGroup } from "../types.js";
import { parseLeadingRegion } from "../regions.js";
import { placeFromOrgName } from "../sigungu.js";
import { parseIncomeByAge } from "../income.js";
import { hiddenTargets } from "../hidden-target.js";
import { mapLimit, SYNC_CONCURRENCY, parseRanges, fetchJson, isYes, medianPercents, num, normalizeServiceKey, redact, str } from "../util.js";

export const GOV24_BASE = process.env.GOV24_BASE_URL || "https://api.odcloud.kr/api/gov24/v3";

/** supportConditions 코드 → 자격 태그 */
export const GOV24_TAG_CODES: Record<string, string> = {
  JA0301: "preg:preparing",
  JA0302: "preg:pregnant",
  JA0303: "preg:birth",
  JA0313: "occ:farmer",
  JA0314: "occ:fisher",
  JA0315: "occ:livestock",
  JA0316: "occ:forestry",
  JA0317: "student:elementary",
  JA0318: "student:middle",
  JA0319: "student:high",
  JA0320: "student:university",
  JA0326: "occ:employee",
  JA0327: "occ:job_seeker",
  JA0328: "special:disability",
  JA0329: "special:veteran",
  JA0330: "special:illness",
  JA0401: "family:multicultural",
  JA0402: "family:north_korean_defector",
  JA0403: "family:single_parent",
  JA0404: "family:single_person",
  JA0411: "family:multi_child",
  JA0412: "family:homeless",
  JA0413: "family:new_resident",
  JA0414: "family:extended_family",
};

export const GOV24_BIZ_CODES: Record<string, string> = {
  JA1101: "biz:preparing",
  JA1102: "biz:operating",
  JA1103: "biz:closing",
};
const GOV24_BIZ_TYPE_CODES = ["JA1201", "JA1202", "JA1299", "JA2101", "JA2102", "JA2103", "JA2201", "JA2202", "JA2203", "JA2299"];

const INCOME_CODES: Array<[string, number]> = [
  ["JA0201", 1],
  ["JA0202", 2],
  ["JA0203", 3],
  ["JA0204", 4],
  ["JA0205", 5],
];
/** 구간 번호 → 그 구간의 위쪽 끝(기준 중위소득 %) */
const BAND_UPPER = [0, 50, 75, 100, 200, Infinity];

export function normalizeGov24(service: Record<string, unknown>, cond?: Record<string, unknown>): Benefit {
  const id = str(service["서비스ID"]);
  const providerType = str(service["소관기관유형"]);
  const provider = str(service["소관기관명"]);
  const userType = str(service["사용자구분"]);
  const notes: string[] = [];
  const groups: TagGroup[] = [];
  let minAge: number | undefined;
  let maxAge: number | undefined;
  let incomeMedianBands: number[] | undefined;
  let businessOnly = false;

  if (cond) {
    const male = isYes(cond["JA0101"]);
    const female = isYes(cond["JA0102"]);
    if (male !== female) groups.push({ label: "성별", anyOf: [male ? "sex:male" : "sex:female"] });
    const a0 = num(cond["JA0110"]);
    const a1 = num(cond["JA0111"]);
    // 실제 응답은 제한이 없으면 0~120 같은 값을 넣는다
    if (a0 !== undefined && a0 > 0) minAge = a0;
    if (a1 !== undefined && a1 > 0 && a1 < 100) maxAge = a1;
    const bands = INCOME_CODES.filter(([c]) => isYes(cond[c])).map(([, b]) => b);
    if (bands.length && bands.length < 5) incomeMedianBands = bands;
    // 실제 응답은 제한이 없으면 해당 묶음의 코드를 모두 Y로 채우고 "해당사항없음"(JA0322, JA0410)도 Y로 둔다.
    // 따라서 "해당사항없음"이 Y면 그 묶음은 제한 없음, 아니면 Y인 것 중 하나에 해당해야 한다.
    const pick = (codes: string[]) => codes.filter((c) => isYes(cond[c])).map((c) => GOV24_TAG_CODES[c]);
    const personal = Object.keys(GOV24_TAG_CODES).filter((c) => c.startsWith("JA03"));
    const family = Object.keys(GOV24_TAG_CODES).filter((c) => c.startsWith("JA04"));
    const pTags = isYes(cond["JA0322"]) ? [] : pick(personal);
    const fTags = isYes(cond["JA0410"]) ? [] : pick(family);
    if (pTags.length) groups.push({ label: "대상 특성", anyOf: pTags });
    if (fTags.length) groups.push({ label: "가구 특성", anyOf: fTags });
    const tags = [...pTags, ...fTags];
    const anyPersonFlag = [...personal, ...family, "JA0322", "JA0410"].some((c) => isYes(cond[c]));
    const biz = Object.entries(GOV24_BIZ_CODES)
      .filter(([c]) => isYes(cond[c]))
      .map(([, t]) => t);
    const bizType = GOV24_BIZ_TYPE_CODES.some((c) => isYes(cond[c]));
    if (biz.length) groups.push({ label: "사업 상태", anyOf: biz });
    if ((biz.length || bizType) && !tags.length && !anyPersonFlag) businessOnly = true;
  } else {
    notes.push("구조화된 자격 조건(supportConditions)이 없어 지원 대상 원문을 확인해야 합니다.");
  }
  if (userType && !/개인|가구/.test(userType) && /소상공인|법인|시설|단체/.test(userType)) businessOnly = true;

  // 지역: 지자체(광역시도·시군구)·교육청·지방 출자출연기관·지방공기업 소관이면 그 지역 주민 대상으로 본다
  let region: Benefit["region"] = { scope: "national", sido: [], sigungu: [] };
  const isLocal = /시군구|광역시도|교육청|지방|지자체/.test(providerType) || (!providerType && !!parseLeadingRegion(provider));
  if (isLocal) {
    const bare = provider.replace(/^\s*(\(재\)|\(사\)|재단법인|사단법인)\s*/, "");
    const r = parseLeadingRegion(bare) ?? placeFromOrgName(provider);
    if (r) region = { scope: "local", sido: [r.sido], sigungu: r.sigungu ? [r.sigungu] : [], text: provider };
    else region = { scope: "unknown", sido: [], sigungu: [], text: provider };
  }

  const period = str(service["신청기한"]);
  // 신청기한은 자유 텍스트라 "시작~끝" 모양의 기간만 날짜로 쓴다
  const ranges = parseRanges(period);
  const dates = ranges.length ? [ranges.map((r) => r.start).sort()[0], ranges.map((r) => r.end).sort().pop()!] : [];
  const alwaysOpen = /상시|수시|연중/.test(period) && dates.length === 0;
  const criteria = str(service["선정기준"]);
  if (criteria) notes.push("선정기준 원문 확인 필요");

  // 소득 구간 코드는 0~50·51~75·76~100·101~200% 네 칸뿐이라, 원문 기준(예: 200%, 120%, 60%)보다 좁게 찍힌 경우가 많다.
  // 원문의 기준 중위소득이 코드보다 넓으면 원문 값을 쓴다. 코드보다 좁으면 코드를 그대로 둔다(받을 사람을 빼지 않기 위해).
  // 나이마다 기준이 다르면(국민취업지원제도 등) 코드 한 줄로는 나타낼 수 없어 나이별 규칙으로 판정한다.
  let medianIncomeMaxPercent: number | undefined;
  const incomeByAge = parseIncomeByAge(`${str(service["지원대상"])}\n${criteria}`, minAge, maxAge);
  if (incomeMedianBands && !incomeByAge) {
    const ps = medianPercents(`${str(service["지원대상"])}\n${criteria}`);
    const textMax = ps[ps.length - 1];
    if (textMax !== undefined && textMax > BAND_UPPER[Math.max(...incomeMedianBands)]) {
      medianIncomeMaxPercent = textMax;
      incomeMedianBands = undefined;
      if (ps.length > 1) notes.push(`원문에 소득 기준이 여러 개(${ps.map((v) => `${v}%`).join(", ")})라 가장 넓은 ${textMax}%로 판정했어요. 본인에게 맞는 기준을 확인하세요`);
    }
  }

  return {
    id: `gov24:${id}`,
    source: "gov24",
    sourceId: id,
    title: str(service["서비스명"]),
    summary: str(service["서비스목적요약"]) || str(service["서비스목적"]),
    category: str(service["서비스분야"]),
    provider,
    providerType,
    region,
    target: str(service["지원대상"]),
    criteria,
    support: str(service["지원내용"]),
    applyMethod: str(service["신청방법"]),
    applyPeriodText: period,
    applyStart: dates.length >= 2 ? dates[0] : undefined,
    applyEnd: dates.length ? dates[dates.length - 1] : undefined,
    alwaysOpen,
    url: str(service["상세조회URL"]) || undefined,
    contact: [str(service["접수기관"]), str(service["부서명"]), str(service["전화문의"])].filter(Boolean).join(" / ") || undefined,
    keywords: [str(service["지원유형"]), str(service["서비스분야"]), userType].filter(Boolean),
    views: num(service["조회수"]),
    updatedAt: str(service["수정일시"]) || undefined,
    eligibility: { minAge, maxAge, incomeMedianBands, medianIncomeMaxPercent, incomeByAge, groups, businessOnly, hiddenTargets: hiddenTargets(str(service["서비스명"]), str(service["지원대상"]), groups.flatMap((g) => g.anyOf)), notes },
    details: {
      지원유형: str(service["지원유형"]),
      사용자구분: userType,
      접수기관: str(service["접수기관"]),
      부서명: str(service["부서명"]),
      전화문의: str(service["전화문의"]),
      등록일시: str(service["등록일시"]),
    },
  };
}

/** 정부24 원문으로 시험용 글임을 확인한 서비스ID. 원문이 조금 바뀌어도(이름 끝에 "1"이 붙는 등) 계속 거른다 */
const KNOWN_TEST_IDS = new Set(["174100000034"]);

/**
 * 정부24 운영 자료에 섞여 들어온 시험용 글인지.
 * 이름에 "테스트"가 들어간 진짜 지원금(콘테스트, 제품 테스트 비용 지원 등)을 빼지 않도록,
 * 이름에 "테스트"가 있고 지원내용이 "(신청) 테스트입니다"로 시작할 때만 시험용으로 본다.
 */
export function isTestService(service: Record<string, unknown>): boolean {
  if (KNOWN_TEST_IDS.has(str(service["서비스ID"]))) return true;
  return /테스트/.test(str(service["서비스명"])) && /^\s*(신청\s*)?테스트\s*입니다/.test(str(service["지원내용"]));
}

/** 상세 API 응답에서 목록에 없는 항목만 골라 붙인다 */
export function mergeGov24Detail(b: Benefit, detail: Record<string, unknown>): Benefit {
  const extra: Record<string, string> = {};
  for (const k of ["구비서류", "본인확인필요구비서류", "공무원확인구비서류", "온라인신청사이트URL", "문의처", "법령", "자치법규", "행정규칙", "서비스목적"]) {
    const v = str(detail[k]);
    if (v) extra[k] = v;
  }
  return {
    ...b,
    target: str(detail["지원대상"]) || b.target,
    criteria: str(detail["선정기준"]) || b.criteria,
    support: str(detail["지원내용"]) || b.support,
    applyMethod: str(detail["신청방법"]) || b.applyMethod,
    details: { ...b.details, ...extra },
  };
}

async function fetchAllPages(path: string, key: string, perPage: number, log: (m: string) => void, extra: Record<string, string> = {}) {
  const get = async (page: number) => {
    const qs = new URLSearchParams({ page: String(page), perPage: String(perPage), returnType: "JSON", serviceKey: key, ...extra });
    try {
      return await fetchJson(`${GOV24_BASE}/${path}?${qs}`);
    } catch (e) {
      throw new Error(redact(`정부24 ${path} ${page}쪽 호출 실패: ${(e as Error).message}`, key));
    }
  };
  // 첫 쪽으로 전체 개수와 실제 쪽 크기를 알고, 나머지 쪽은 동시에 받는다
  const first = await get(1);
  const out: Record<string, unknown>[] = Array.isArray(first?.data) ? [...first.data] : [];
  const total = Number(first?.totalCount ?? first?.matchCount ?? 0);
  const size = out.length || perPage;
  const pages = Math.ceil(total / size);
  const rest = await mapLimit(
    Array.from({ length: Math.max(0, Math.min(pages, 1000) - 1) }, (_, k) => k + 2),
    SYNC_CONCURRENCY(),
    async (pg) => {
      const r = await get(pg);
      return (Array.isArray(r?.data) ? r.data : []) as Record<string, unknown>[];
    },
  );
  for (const r of rest) out.push(...r);
  log(`  정부24 ${path}: ${out.length}/${total}`);
  return out;
}

export async function syncGov24(rawKey: string, log: (m: string) => void = () => {}): Promise<Benefit[]> {
  const key = normalizeServiceKey(rawKey);
  const [services, conds] = await Promise.all([fetchAllPages("serviceList", key, 500, log), fetchAllPages("supportConditions", key, 500, log)]);
  const condMap = new Map(conds.map((c) => [str(c["서비스ID"]), c]));
  return services.filter((s) => !isTestService(s)).map((s) => normalizeGov24(s, condMap.get(str(s["서비스ID"]))));
}

export async function fetchGov24Detail(rawKey: string, serviceId: string): Promise<Record<string, unknown> | undefined> {
  const key = normalizeServiceKey(rawKey);
  const qs = new URLSearchParams({ page: "1", perPage: "1", returnType: "JSON", serviceKey: key, "cond[서비스ID::EQ]": serviceId });
  try {
    const res = await fetchJson(`${GOV24_BASE}/serviceDetail?${qs}`, { retries: 1, timeoutMs: 15000 });
    return Array.isArray(res?.data) ? res.data[0] : undefined;
  } catch (e) {
    throw new Error(redact((e as Error).message, key));
  }
}
