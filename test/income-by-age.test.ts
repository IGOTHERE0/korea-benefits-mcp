import { test } from "node:test";
import assert from "node:assert/strict";
import { findForProfile } from "../src/engine.js";
import { formatDetail } from "../src/format.js";
import { parseIncomeByAge } from "../src/income.js";
import { normalizeGov24 } from "../src/sources/gov24.js";
import { normalizeYouth } from "../src/sources/youth.js";
import type { Benefit, Profile } from "../src/types.js";

const opts = { today: "2026-12-27", includeClosed: true };
const shows = (b: Benefit, age: number | undefined, medianIncomePercent?: number) =>
  findForProfile([b], { age, medianIncomePercent, occupations: ["job_seeker"] }, opts).length === 1;

// 정부24 원문 그대로 (gov24:149200005007, 2026-10-29 수정본)
const KUA_TEXT = `∙ I유형
  -(요건심사형) 15세~69세 구직자 중 중위소득 60% 이하, 재산 4억 이하(15~34세 청년은 재산 5억원 이하)이면서, 최근 2년 이내 100일 또는 800시간 이상의 취업경험이 있는 분
  -(선발형) 15세~69세 구직자 중 요건심사형 중 취업경험 요건을 충족하지 못한 분( 15~34세 청년은 중위소득 120% 이하, 재산 5억원 이하, 취업경험은 선발시 고려)

∙ II유형: 15세~69세 구직자 중 I유형에 해당하지 않는 가구단위 중위소득 100% 이하(청년은 소득 무관)`;
const svc = (name: string, text: string) => ({ 서비스ID: "X", 서비스명: name, 소관기관명: "고용노동부", 소관기관유형: "중앙행정기관", 사용자구분: "개인", 지원대상: text, 선정기준: text });
// 소득 코드는 0~200% 네 칸이 모두 Y, 나이 코드는 15~70
const kua = () =>
  normalizeGov24(svc("국민취업지원제도", KUA_TEXT), { JA0110: 15, JA0111: 70, JA0201: "Y", JA0202: "Y", JA0203: "Y", JA0204: "Y", JA0327: "Y", JA0410: "Y" });

const judge = (b: Benefit, p: Profile, strict = false) => findForProfile([b], { occupations: ["job_seeker"], ...p }, { ...opts, strict })[0];

test("국민취업지원제도: 35세부터 중위소득 100%까지는 조건 맞음", () => {
  const b = kua();
  for (const age of [35, 50, 69]) for (const pct of [60, 100]) assert.equal(judge(b, { age, medianIncomePercent: pct })?.verdict, "match", `${age}세 ${pct}%`);
});

test("국민취업지원제도: 35세부터 100%를 넘으면 '대상'이 아니라 '확인 필요' + 무엇을 확인할지 한 줄", () => {
  const b = kua();
  for (const age of [35, 45, 69])
    for (const pct of [101, 200, 300]) {
      const r = judge(b, { age, medianIncomePercent: pct });
      assert.equal(r?.verdict, "maybe", `${age}세 ${pct}%`);
      assert.ok(!r.reasons.some((x) => x.includes("소득")));
      assert.match(r.checks[0], /특정계층.*소득을 안 봐요.*1350/);
      assert.equal(judge(b, { age, medianIncomePercent: pct }, true), undefined, "strict 면 빠짐");
    }
});

test("국민취업지원제도: 예외 안내는 본인 조건에 맞춰 나옴", () => {
  const b = kua();
  const line = (p: Profile) => judge(b, { medianIncomePercent: 150, ...p }).checks[0];
  assert.match(line({ age: 36, sex: "male" }), /군 복무/);
  assert.match(line({ age: 37 }), /군 복무/);
  assert.doesNotMatch(line({ age: 38, sex: "male" }), /군 복무/);
  assert.doesNotMatch(line({ age: 36, sex: "female" }), /군 복무/);
  assert.match(line({ age: 45, household: ["single_parent"] }), /특정계층\(한부모 등\)/);
});

test("국민취업지원제도: 예외가 아닌 게 분명하면 빠짐", () => {
  const b = kua();
  assert.equal(judge(b, { age: 70, medianIncomePercent: 150 }), undefined, "69세 초과");
  assert.equal(judge(b, { age: 45, medianIncomePercent: 150, occupations: ["employee"], student: "none", household: [], special: [], pregnancy: "none" }), undefined, "구직자가 아님");
  // 예외는 이 사업에만 있다
  const other = { ...b, title: "다른 취업지원" };
  assert.equal(judge(other, { age: 45, medianIncomePercent: 150 }), undefined);
});

test("국민취업지원제도: 15~34세는 II유형이 있어 소득이 높아도 빠지지 않음", () => {
  const b = kua();
  for (const age of [15, 27, 34]) for (const pct of [50, 110, 150, 200, 300]) assert.ok(shows(b, age, pct), `${age}세 ${pct}%`);
  assert.ok(!shows(b, 14, 50));
});

test("국민취업지원제도: 나이나 소득을 모르면 빼지 않고 확인할 것으로 안내", () => {
  const b = kua();
  assert.ok(shows(b, undefined, 250));
  const [r] = findForProfile([b], { age: 45, occupations: ["job_seeker"] }, opts);
  assert.equal(r.verdict, "maybe");
  assert.ok(r.checks.some((c) => c.includes("중위소득 100% 이하")));
  const text = formatDetail(b);
  assert.ok(!text.includes("200%"));
  assert.ok(text.includes("소득(만 15~34세): 소득 무관"));
});

test("청년정책의 국민취업지원제도: 추가 자격 원문으로 같은 판정", () => {
  const b = normalizeYouth({ plcyNo: "1", plcyNm: "국민취업지원제도", sprtTrgtMinAge: 15, sprtTrgtMaxAge: 69, earnCndSeCd: "0043003", earnEtcCn: "Ⅰ유형 중위소득60%이하, 중위소득120%이하 / Ⅱ유형 소득,재산무관", addAplyQlfcCndCn: KUA_TEXT });
  assert.ok(shows(b, 27, 300));
  assert.ok(shows(b, 45, 100));
  assert.equal(judge(b, { age: 45, medianIncomePercent: 110 })?.verdict, "maybe");
});

test("청년정책의 국민취업지원제도: 원문에 나이별 기준이 빠진 지역 항목(제주)도 같은 판정", () => {
  const b = normalizeYouth({ plcyNo: "2", plcyNm: "국민취업지원제도", sprtTrgtMinAge: 15, sprtTrgtMaxAge: 69, earnCndSeCd: "0043003", earnEtcCn: "Ⅰ유형 중위소득60%이하, 중위소득120%이하 / Ⅱ유형 소득,재산무관" });
  assert.equal(judge(b, { age: 27, medianIncomePercent: 250 })?.verdict, "match");
  assert.equal(judge(b, { age: 45, medianIncomePercent: 100 })?.verdict, "match");
  assert.equal(judge(b, { age: 45, medianIncomePercent: 110 })?.verdict, "maybe");
});

test("나이가 소득 앞·뒤 어느 쪽에 붙어도 읽음, 하한도 나이별로", () => {
  const gw = parseIncomeByAge("기준중위소득 120%초과 ~ 180%이하(만18세~34세 이하), 기준중위소득 180%이하(만35세~45세 이하)", 18, 45);
  assert.deepEqual(gw?.map((r) => [r.minAge, r.maxAge, r.minPercent, r.maxPercent]), [[18, 34, 120, 180], [35, 45, undefined, 180]]);
  const save = parseIncomeByAge("○ 차상위 이하(중위소득 50%이하) 청년(15~39세)\n○ 차상위 초과(중위소득 100%이하) 청년(19~34세)", 15, 39);
  assert.deepEqual(save?.map((r) => [r.minAge, r.maxAge, r.maxPercent]), [[15, 39, 50], [19, 34, 100]]);
});

test("나이에 따라 달라지지 않으면 규칙을 만들지 않음", () => {
  // 가구 구분 (청년월세)
  assert.equal(parseIncomeByAge("만 19~34세 청년, 원가구 기준 중위소득 100% 이하, 청년가구 기준 중위소득 60% 이하", 19, 34), undefined);
  // 자녀 나이
  assert.equal(parseIncomeByAge("만 18세 이하 자녀를 둔 가구 중위소득 100% 이하\n12세 이하 아동 가구는 소득 무관", 0, 99), undefined);
  // 나이와 상관없는 예외가 있으면 누구도 빼지 않음
  assert.equal(parseIncomeByAge("중위소득 160% 이하 출산가정\n소득기준 관계없이 지원: 장애인 산모, 미혼모(만 24세 이하)", 18, 44), undefined);
});
