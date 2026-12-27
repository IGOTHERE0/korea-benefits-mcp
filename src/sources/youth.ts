/**
 * 한국고용정보원 온통청년 청년정책 API
 * 요청: https://www.youthcenter.go.kr/go/ythip/getPlcy  · 인증: apiKeyNm (온통청년 사이트에서 발급, 공공데이터포털 키와 다름)
 */
import type { Benefit, TagGroup } from "../types.js";
import { knownIncomeByAge, parseIncomeByAge } from "../income.js";
import { SIDO, parseLeadingRegion, sameSido, sidoFromCode } from "../regions.js";
import { SIGUNGU } from "../sigungu.js";
import { mapLimit, SYNC_CONCURRENCY, extractDates, fetchJson, medianPercents, num, redact, splitCodes, str } from "../util.js";

export const YOUTH_URL = process.env.YOUTH_API_URL || "https://www.youthcenter.go.kr/go/ythip/getPlcy";

const JOB: Record<string, string | null> = {
  "0013001": "occ:employee",
  "0013002": "occ:self_employed",
  "0013003": "occ:job_seeker",
  "0013004": "occ:freelancer",
  "0013005": "occ:day_worker",
  "0013006": "occ:startup",
  "0013007": "occ:short_term",
  "0013008": "occ:farmer",
  "0013009": null, // 기타
  "0013010": "*", // 제한없음
};
const JOB_LABEL: Record<string, string> = {
  "0013001": "재직자", "0013002": "자영업자", "0013003": "미취업자", "0013004": "프리랜서", "0013005": "일용근로자",
  "0013006": "(예비)창업자", "0013007": "단기근로자", "0013008": "영농종사자", "0013009": "기타", "0013010": "제한없음",
};
const SCHOOL_LABEL: Record<string, string> = {
  "0049001": "고졸 미만", "0049002": "고교 재학", "0049003": "고졸 예정", "0049004": "고교 졸업", "0049005": "대학 재학",
  "0049006": "대학 예정", "0049007": "대학 졸업", "0049008": "석·박사", "0049009": "기타", "0049010": "제한없음",
};
const SBIZ: Record<string, string | null> = {
  "0014001": "occ:sme_worker",
  "0014002": "sex:female",
  "0014003": "special:basic_livelihood",
  "0014004": "family:single_parent",
  "0014005": "special:disability",
  "0014006": "occ:farmer",
  "0014007": "special:military",
  "0014008": "special:regional_talent",
  "0014009": null,
  "0014010": "*",
};
const SBIZ_LABEL: Record<string, string> = {
  "0014001": "중소기업", "0014002": "여성", "0014003": "기초생활수급자", "0014004": "한부모가정", "0014005": "장애인",
  "0014006": "농업인", "0014007": "군인", "0014008": "지역인재", "0014009": "기타", "0014010": "제한없음",
};
const MAJOR_LABEL: Record<string, string> = {
  "0011001": "인문계열", "0011002": "사회계열", "0011003": "상경계열", "0011004": "이학계열", "0011005": "공학계열",
  "0011006": "예체능계열", "0011007": "농산업계열", "0011008": "기타", "0011009": "제한없음",
};
const APLY_PRD: Record<string, string> = { "0057001": "특정기간", "0057002": "상시", "0057003": "마감" };
const PVSN: Record<string, string> = {
  "0042001": "인프라 구축", "0042002": "프로그램", "0042003": "직접대출", "0042004": "공공기관", "0042005": "계약(위탁운영)",
  "0042006": "보조금", "0042007": "대출보증", "0042008": "공적보험", "0042009": "조세지출", "0042010": "바우처",
  "0042011": "정보제공", "0042012": "경제적 규제", "0042013": "기타",
};

function labels(codes: string[], table: Record<string, string>) {
  return codes.map((c) => table[c] ?? c).join(", ");
}

/** 코드 목록 → 태그 그룹. 제한없음이 있거나 태그로 못 바꾸면 그룹을 만들지 않는다 */
function groupFrom(label: string, codes: string[], map: Record<string, string | null>, notes: string[], table: Record<string, string>): TagGroup | undefined {
  if (!codes.length) return undefined;
  const mapped = codes.map((c) => map[c]);
  if (mapped.includes("*")) return undefined;
  const tags = mapped.filter((t): t is string => !!t && t !== "*");
  if (tags.length < codes.length) notes.push(`${label}: ${labels(codes, table)} (원문 확인 필요)`);
  if (!tags.length || tags.length < codes.length) return undefined; // '기타'가 섞이면 자동 판정하지 않음
  return { label, anyOf: tags };
}

export function normalizeYouth(p: Record<string, unknown>, zipNames: Map<string, string> = new Map()): Benefit {
  const id = str(p.plcyNo);
  const notes: string[] = [];
  const groups: TagGroup[] = [];

  // 나이
  let minAge: number | undefined;
  let maxAge: number | undefined;
  // 실제 자료에서 sprtTrgtAgeLmtYn 은 Y/N 어느 쪽이든 나이가 채워진 경우가 많아 값이 있으면 그대로 쓴다 (0이면 제한 없음)
  const a0 = num(p.sprtTrgtMinAge);
  const a1 = num(p.sprtTrgtMaxAge);
  if (a0 && a0 > 0) minAge = a0;
  if (a1 && a1 > 0 && a1 < 100) maxAge = a1;

  // 취업 상태
  const jobCodes = splitCodes(p.jobCd);
  const g1 = groupFrom("취업 상태", jobCodes, JOB, notes, JOB_LABEL);
  if (g1) groups.push(g1);

  // 학력: 재학 상태만 자동 판정, 졸업 요건 등은 메모로
  const schoolCodes = splitCodes(p.schoolCd);
  if (schoolCodes.length && !schoolCodes.includes("0049010")) {
    const map: Record<string, string> = { "0049002": "student:high", "0049003": "student:high", "0049005": "student:university", "0049008": "student:graduate" };
    const onlyEnrolled = schoolCodes.every((c) => map[c]);
    if (onlyEnrolled) groups.push({ label: "학력", anyOf: [...new Set(schoolCodes.map((c) => map[c]))] });
    else notes.push(`학력 요건: ${labels(schoolCodes, SCHOOL_LABEL)}`);
  }

  // 특화 요건
  const sbizCodes = splitCodes(p.sbizCd);
  const g2 = groupFrom("특화 요건", sbizCodes, SBIZ, notes, SBIZ_LABEL);
  if (g2) groups.push(g2);

  const majorCodes = splitCodes(p.plcyMajorCd);
  if (majorCodes.length && !majorCodes.includes("0011009")) notes.push(`전공 요건: ${labels(majorCodes, MAJOR_LABEL)}`);

  // 결혼
  let marital: "married" | "single" | undefined;
  const mrg = str(p.mrgSttsCd);
  if (mrg === "0055001") marital = "married";
  else if (mrg === "0055002") marital = "single";

  // 소득
  let annualIncomeMaxManwon: number | undefined;
  let annualIncomeMinManwon: number | undefined;
  let medianIncomeMaxPercent: number | undefined;
  const add = str(p.addAplyQlfcCndCn);
  // 추가 자격 원문이 소득 조건 요약보다 자세해서 먼저 읽는다
  const incomeByAge = parseIncomeByAge(add, minAge, maxAge) ?? parseIncomeByAge(str(p.earnEtcCn), minAge, maxAge) ?? knownIncomeByAge(str(p.plcyNm), maxAge);
  const earn = str(p.earnCndSeCd);
  if (earn === "0043002") {
    const mx = num(p.earnMaxAmt);
    const mn = num(p.earnMinAmt);
    if (mx && mx > 0) annualIncomeMaxManwon = mx;
    if (mn && mn > 0) annualIncomeMinManwon = mn;
    notes.push("연소득 기준은 원문 단위(만원)와 개인/가구 기준을 확인하세요");
  } else if (earn === "0043003") {
    const etc = str(p.earnEtcCn);
    const ps = medianPercents(etc);
    if (ps.length) medianIncomeMaxPercent = ps[ps.length - 1];
    if (ps.length > 1 && !incomeByAge) notes.push(`원문에 소득 기준이 여러 개(${ps.map((v) => `${v}%`).join(", ")})라 가장 넓은 ${ps[ps.length - 1]}%로 판정했어요. 본인에게 맞는 기준을 확인하세요`);
    notes.push(`소득 조건: ${etc || "기타 (원문 확인)"}`);
  }
  if (add) notes.push(`추가 자격: ${add.slice(0, 200)}`);
  const ex = str(p.ptcpPrpTrgtCn);
  if (ex) notes.push(`참여 제한: ${ex.slice(0, 200)}`);

  // 지역
  const zips = splitCodes(p.zipCd);
  const sidos = [...new Set(zips.map(sidoFromCode).filter((x): x is string => !!x))];
  let region: Benefit["region"];
  if (!zips.length) region = { scope: "unknown", sido: [], sigungu: [] };
  else if (sidos.length >= 16 || zips.length >= 200) region = { scope: "national", sido: [], sigungu: [] };
  else {
    // 시도 전체(시도 코드 xx000·xx110 등 여러 개)가 아니라 일부 시군구만이면 이름을 붙인다. 모르는 코드가 하나라도 있으면 시도 단위로만 판정
    const names = zips.map((z) => zipNames.get(z));
    const sigungu = names.every((n) => n) && zips.length <= 30 ? [...new Set(names as string[])] : [];
    region = { scope: "local", sido: sidos, sigungu, text: zips.length > 10 ? `${zips.length}개 시군구` : zips.join(",") };
  }
  // 지역 코드는 전국(또는 없음)인데 주관 기관이 지자체인 경우: 대부분 그 지역 주민 대상이지만
  // 귀환·유치 사업처럼 다른 지역 사람이 대상인 것도 있어 '확인 필요'로 둔다
  if (region.scope !== "local" && str(p.pvsnInstGroupCd) !== "0054001") {
    const org = str(p.sprvsnInstCdNm) || str(p.operInstCdNm);
    const hit = parseLeadingRegion(org);
    if (hit) region = { scope: "unknown", sido: [hit.sido], sigungu: hit.sigungu ? [hit.sigungu] : [], text: `${org.split(/\s+/).slice(0, 2).join(" ")} 사업` };
  }

  const aplyYmd = str(p.aplyYmd);
  const dates = extractDates(aplyYmd);
  const prd = str(p.aplyPrdSeCd);
  const provider = str(p.sprvsnInstCdNm) || str(p.operInstCdNm);

  return {
    id: `youth:${id}`,
    source: "youth",
    sourceId: id,
    title: str(p.plcyNm),
    summary: str(p.plcyExplnCn),
    category: [str(p.lclsfNm), str(p.mclsfNm)].filter(Boolean).join(" > "),
    provider,
    providerType: str(p.pvsnInstGroupCd) === "0054001" ? "중앙부처" : str(p.pvsnInstGroupCd) === "0054002" ? "지자체" : undefined,
    region,
    target: [minAge || maxAge ? `만 ${minAge ?? "?"}~${maxAge ?? "?"}세` : "", add].filter(Boolean).join(" / "),
    criteria: str(p.srngMthdCn),
    support: str(p.plcySprtCn),
    applyMethod: str(p.plcyAplyMthdCn),
    applyPeriodText: aplyYmd || APLY_PRD[prd] || "",
    applyStart: dates[0],
    applyEnd: dates.length ? dates[dates.length - 1] : undefined,
    alwaysOpen: prd === "0057002",
    closedFlag: prd === "0057003",
    url: str(p.aplyUrlAddr) || str(p.refUrlAddr1) || undefined,
    contact: [str(p.operInstCdNm), str(p.operInstPicNm)].filter(Boolean).join(" ") || undefined,
    keywords: splitCodes(str(p.plcyKywdNm).replace(/,/g, " ")).concat([str(p.lclsfNm), str(p.mclsfNm)]).filter(Boolean),
    views: num(p.inqCnt),
    updatedAt: str(p.lastMdfcnDt) || undefined,
    eligibility: { minAge, maxAge, annualIncomeMaxManwon, annualIncomeMinManwon, medianIncomeMaxPercent, incomeByAge, marital, groups, notes },
    details: {
      정책키워드: str(p.plcyKywdNm),
      제공방법: PVSN[str(p.plcyPvsnMthdCd)] ?? "",
      운영기관: str(p.operInstCdNm),
      사업기간: [str(p.bizPrdBgngYmd), str(p.bizPrdEndYmd)].filter(Boolean).join(" ~ ") || str(p.bizPrdEtcCn),
      제출서류: str(p.sbmsnDcmntCn),
      심사방법: str(p.srngMthdCn),
      기타사항: str(p.etcMttrCn),
      참고URL: [str(p.refUrlAddr1), str(p.refUrlAddr2)].filter(Boolean).join(" "),
      지원규모: str(p.sprtSclCnt) && str(p.sprtSclCnt) !== "0" ? `${str(p.sprtSclCnt)}명` : "",
      취업요건: labels(jobCodes, JOB_LABEL),
      학력요건: labels(schoolCodes, SCHOOL_LABEL),
      특화요건: labels(sbizCodes, SBIZ_LABEL),
      전공요건: labels(majorCodes, MAJOR_LABEL),
    },
  };
}

export async function syncYouth(apiKey: string, log: (m: string) => void = () => {}): Promise<Benefit[]> {
  const pageSize = 100;
  const get = async (page: number) => {
    const qs = new URLSearchParams({ apiKeyNm: apiKey.trim(), pageNum: String(page), pageSize: String(pageSize), pageType: "1", rtnType: "json" });
    try {
      return await fetchJson(`${YOUTH_URL}?${qs}`);
    } catch (e) {
      throw new Error(redact(`온통청년 ${page}쪽 호출 실패: ${(e as Error).message}`, apiKey));
    }
  };
  const first = await get(1);
  const firstList: Record<string, unknown>[] = first?.result?.youthPolicyList ?? [];
  if (!firstList.length && first?.resultCode && String(first.resultCode) !== "200") {
    throw new Error(`온통청년 오류: ${first.resultCode} ${first.resultMessage ?? ""}`);
  }
  const total = Number(first?.result?.pagging?.totCount ?? 0);
  const size = firstList.length || pageSize;
  const pages = Math.ceil(total / size);
  const rest = await mapLimit(
    Array.from({ length: Math.max(0, Math.min(pages, 1000) - 1) }, (_, k) => k + 2),
    SYNC_CONCURRENCY(),
    async (pg) => ((await get(pg))?.result?.youthPolicyList ?? []) as Record<string, unknown>[],
  );
  const out = [...firstList, ...rest.flat()];
  log(`  온통청년: ${out.length}/${total}`);
  const zipNames = learnZipNames(out);
  log(`  온통청년: 시군구 코드 ${zipNames.size}개 이름 확인`);
  return out.map((p) => normalizeYouth(p, zipNames));
}

/**
 * 법정시군구 코드 → 시군구 이름을 자료 자체에서 배운다.
 * 지역 코드가 하나뿐인 정책의 기관명("대구광역시 북구 …")이나 정책명("청양 한달살기")에서 이름을 찾아 다수결로 정한다.
 */
export function learnZipNames(list: Record<string, unknown>[]): Map<string, string> {
  const votes = new Map<string, Map<string, number>>();
  for (const p of list) {
    const zips = splitCodes(p.zipCd);
    if (zips.length !== 1) continue;
    const z = zips[0];
    const sido = sidoFromCode(z);
    if (!sido) continue;
    let name: string | undefined;
    for (const f of ["sprvsnInstCdNm", "operInstCdNm", "rgtrInstCdNm", "rgtrUpInstCdNm"]) {
      const r = parseLeadingRegion(str(p[f]));
      if (r?.sigungu && sameSido(r.sido, sido)) {
        name = r.sigungu;
        break;
      }
    }
    if (!name) {
      const title = str(p.plcyNm);
      for (const [sgg, sidos] of SIGUNGU) {
        if (!sidos.some((x) => sameSido(x, sido))) continue;
        const stem = sgg.slice(0, -1);
        if (title.includes(sgg) || (stem.length >= 2 && new RegExp(`(^|[^가-힣])${stem}`).test(title))) {
          name = sgg;
          break;
        }
      }
    }
    if (!name) continue;
    const m = votes.get(z) ?? new Map<string, number>();
    m.set(name, (m.get(name) ?? 0) + 1);
    votes.set(z, m);
  }
  const out = new Map<string, string>();
  for (const [z, m] of votes) {
    const [best, n] = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    if (n / total >= 0.6) out.set(z, best);
  }
  return out;
}
