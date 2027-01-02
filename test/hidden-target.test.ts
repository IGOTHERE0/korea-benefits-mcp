import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../src/engine.js";
import { formatDetail } from "../src/format.js";
import { hiddenTargets } from "../src/hidden-target.js";
import { normalizeGov24 } from "../src/sources/gov24.js";
import type { Profile } from "../src/types.js";

const opts = { today: "2027-01-02" };
const me: Profile = { age: 27, sido: "서울", occupations: ["job_seeker"], household: ["single_person"], student: "none" };
const svc = (서비스명: string, 지원대상: string) =>
  normalizeGov24({ 서비스ID: "X", 서비스명, 지원대상, 소관기관명: "중앙부처", 소관기관유형: "중앙행정기관", 사용자구분: "개인", 신청기한: "상시" });

// 정부24 원문 지원대상에서 옮긴 글
const narrow: [string, string][] = [
  ["수산식품 선도조직 육성", "수산물수출 관련 개인 또는 단체"],
  ["국내 물류센터 이용 지원", "수산물 수출 관련 개인 또는 단체"],
  ["수산식품 가공설비 지원", "수산식품을 가공생산하는 개인 또는 단체"],
  ["금강수계 주민지원(일반지원사업)", "○ 상수원관리지역에 토지, 건축물 등의 재산상 불이익을 받거나, 각종 행위규제로 피해를 받는 주민 또는 마을"],
  ["숲가꾸기 사업 지원", "숲가꾸기를 희망하는 산림소유자"],
  ["난민인정 신청자 생계비 지원", "○ 난민신청자 중 난민인정신청일로부터 6개월 이내에 있는 자"],
  ["귀화허가, 국적회복허가 신청 수수료 면제 안내", "○ 국적법 제7조제1항제2호에 따른 특별공로자 본인"],
  ["국적취득자 지원금", "대한민국 국적을 취득하여 군내에 주민등록을 하고 1년 이상 실제 거주하는 사람"],
  ["영주귀국 사할린 한인 지원", "○ 외교부가 선정하여 영주 귀국한 사할린 한인 1세 및 동반가족"],
];

test("원문 대상이 좁은데 조건 코드가 없는 사업은 '조건 맞음'이 아니라 '확인 필요'", () => {
  for (const [title, target] of narrow) {
    const b = svc(title, target);
    const r = evaluate(b, me, opts);
    assert.equal(r?.verdict, "maybe", title);
    assert.equal(r?.checks[0], b.eligibility.hiddenTargets![0].label);
    assert.equal(evaluate(b, me, { ...opts, strict: true }), undefined, title);
    assert.ok(formatDetail(b).includes(b.eligibility.hiddenTargets![0].label));
  }
});

test("해당할 수 있다고 답한 사람에게는 그대로 보여 준다", () => {
  const strict = { ...opts, strict: true };
  assert.equal(evaluate(svc(...narrow[2]), { ...me, occupations: ["fisher"] }, strict)?.verdict, "match");
  assert.equal(evaluate(svc(...narrow[4]), { ...me, occupations: ["forestry"] }, strict)?.verdict, "match");
  assert.equal(evaluate(svc(...narrow[5]), { ...me, special: ["foreigner"] }, strict)?.verdict, "match");
});

test("낱말만 스치는 사업은 건드리지 않는다", () => {
  for (const [title, target] of [
    ["아동수당", "만 8세 미만 아동. 난민법에 따른 난민 인정 아동 포함"],
    ["시민안전보험", "시민(등록외국인, 외국국적동포 포함)"],
    ["어린연어 생태체험 교육", "전국민"],
    ["치유의 숲 조성사업비 융자", "치유의 숲을 조성하려고 하는 자"],
    ["K-water 장학회", "댐주변지역 및 K-water 지사 소재지의 중·고등학생"],
    ["상수도사용료 감면", `${"1. 「국민기초생활 보장법」에 따른 수급권자\n".repeat(10)}9. 상수원보호구역 주민`],
  ]) assert.equal(hiddenTargets(title, target), undefined, title);
  // 조건 코드에 이미 대상이 있으면 코드 판정을 따른다
  assert.equal(hiddenTargets("산림사업종합자금 지원", "숲가꾸기 사업을 희망하는 산림소유자 또는 산림경영자", ["occ:forestry"]), undefined);
  assert.equal(hiddenTargets("국적취득축하금", "귀화허가를 받은 자", ["family:multicultural"]), undefined);
});
