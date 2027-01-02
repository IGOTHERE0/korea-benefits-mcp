import type { HiddenTarget } from "./types.js";

/**
 * 원문 지원 대상이 아주 좁은데(수산물 수출·가공, 상수원 주민, 산림 소유자, 난민·국적) 정부24 조건 코드에는 표시가 없어
 * 누구에게나 "조건 맞음"으로 나오던 사업. 우리가 묻지 않는 조건이라 단정해서 빼지 않고 "확인 필요"로 낮춘다.
 * 사업 이름이나 지원 대상 글에 그 대상이 분명히 적힌 것만 잡도록 좁게 쓴다.
 * 2027-01-02 정부24 상세 원문으로 확인 (주소: https://plus.gov.kr/portal/benefitV2/benefitTotalSrvcList/benefitSrvcDtl?svcId=<서비스ID>)
 */
const RULES: { title?: RegExp; target?: RegExp; label: string; unless?: string[] }[] = [
  // 119200000128~130, 133, 135~139, 143, 164, 165
  { target: /수산(?:물|식품)을?\s*(?:수출\s*관련|가공\s*생산)/, label: "수산물 수출이나 수산식품 가공을 하는 개인·단체만 해당", unless: ["occ:fisher"] },
  // 148000000033~37, 39~42, 364000000105. 감면 대상 목록 끝에 한 번 나오는 곳(정선군 상수도)은 빼려고 앞부분만 본다
  { target: /^[\s\S]{0,200}상수원\s*(?:관리지역|보호구역)/, label: "상수원 관리지역 등 정해진 곳에 지정 전부터 살거나 땅을 가진 주민 등만 해당" },
  // 140000000166, 189, 191, 192
  { title: /산림\s*소유자/, target: /희망하는\s*산림\s*소유자/, label: "산림을 가진 사람만 해당", unless: ["occ:forestry"] },
  // SD0000007457, SD0000007484
  { title: /난민\s*인정/, label: "난민인정 신청자 등만 해당", unless: ["special:foreigner"] },
  // 127000000022, 127000000023
  { title: /귀화\s*허가|국적회복\s*허가/, label: "귀화나 국적회복을 신청하는 사람만 해당", unless: ["special:foreigner", "family:multicultural"] },
  // 362000000324, 471000000112, 541000000152
  { title: /국적\s*취득/, label: "대한민국 국적을 새로 취득한 사람만 해당", unless: ["special:foreigner", "family:multicultural"] },
  // WII000001260, 643000000744
  { title: /사할린/, label: "사할린 한인과 그 가족만 해당" },
];

/** coded: 조건 코드에서 읽은 태그. 코드에 이미 그 대상이 있으면 원래 판정을 따른다 */
export function hiddenTargets(title: string, target: string, coded: string[] = []): HiddenTarget[] | undefined {
  const hits = RULES.filter((r) => (r.title?.test(title) || r.target?.test(target)) && !r.unless?.some((t) => coded.includes(t))).map(({ label, unless }) => ({ label, ...(unless && { unless }) }));
  return hits.length ? hits : undefined;
}
