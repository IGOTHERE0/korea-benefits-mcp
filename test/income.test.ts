import { test } from "node:test";
import assert from "node:assert/strict";
import { findForProfile } from "../src/engine.js";
import { normalizeGov24 } from "../src/sources/gov24.js";
import { normalizeYouth } from "../src/sources/youth.js";
import { parseMedianMax } from "../src/sources/scholarship.js";
import { medianPercents } from "../src/util.js";

const TODAY = "2026-12-25";

// 정부24 청년미래적금(B55370100044) 모양: 원문은 가구 기준중위소득 200% 이하인데 소득 코드는 0~100%(JA0201~0203)만 Y
const MIRAE_TARGET =
  "○ 가입대상 : 개인소득 및 가구소득 기준을 모두 충족하는 19~34세 청년\n- (개인소득) 총급여 7,500만원(종합소득 6,300만원) 이하 또는 연매출 3억원 이하\n- (가구소득) 기준중위소득 200% 이하";
const mirae = () =>
  normalizeGov24(
    { 서비스ID: "B55370100044", 서비스명: "청년미래적금", 소관기관명: "서민금융진흥원", 소관기관유형: "공공기관", 사용자구분: "개인", 지원대상: MIRAE_TARGET },
    { JA0101: "Y", JA0102: "Y", JA0110: 19, JA0111: 34, JA0201: "Y", JA0202: "Y", JA0203: "Y", JA0322: "Y", JA0410: "Y" },
  );

test("medianPercents: 이하·이내·미만·까지만, 중복 없이 작은 순", () => {
  assert.deepEqual(medianPercents("본인 가구 기준중위소득 60% 이하, 원가구 중위소득 100% 이하"), [60, 100]);
  assert.deepEqual(medianPercents("중위소득의 150% 이내, 중위소득 150%이내"), [150]);
  assert.deepEqual(medianPercents("기준 중위소득 200% 초과 가구 제외, 중위소득 120% 이상"), []);
  assert.equal(parseMedianMax("(우대형) 중위소득 150% 이하, (일반형) 중위소득 200% 이하"), 200);
});

test("정부24: 원문 중위소득이 소득 코드보다 넓으면 원문 값으로 판정 (청년미래적금)", () => {
  const b = mirae();
  assert.equal(b.eligibility.incomeMedianBands, undefined);
  assert.equal(b.eligibility.medianIncomeMaxPercent, 200);
  const r = findForProfile([b], { age: 27, medianIncomePercent: 150 }, { today: TODAY, includeClosed: true });
  assert.equal(r.length, 1, "가구 중위소득 150%면 가입 대상");
  assert.equal(findForProfile([b], { age: 27, medianIncomePercent: 210 }, { today: TODAY, includeClosed: true }).length, 0);
});

test("정부24: 원문이 코드보다 좁거나 원문에 없으면 코드 그대로", () => {
  const cond = { JA0110: 0, JA0111: 120, JA0201: "Y", JA0202: "Y", JA0203: "Y", JA0322: "Y", JA0410: "Y" };
  const svc = { 서비스ID: "X", 서비스명: "자산형성", 소관기관명: "보건복지부", 소관기관유형: "중앙행정기관", 사용자구분: "개인" };
  const narrow = normalizeGov24({ ...svc, 지원대상: "기준 중위소득 50% 이하 근로 청년" }, cond);
  assert.deepEqual(narrow.eligibility.incomeMedianBands, [1, 2, 3]);
  assert.equal(narrow.eligibility.medianIncomeMaxPercent, undefined);
  const none = normalizeGov24({ ...svc, 지원대상: "저소득 청년" }, cond);
  assert.deepEqual(none.eligibility.incomeMedianBands, [1, 2, 3]);
});

test("정부24: 기준이 여러 개면 가장 넓은 값 + 확인할 것 안내 (청년월세 모양)", () => {
  const b = normalizeGov24(
    { 서비스ID: "161300000099", 서비스명: "청년월세 지원", 소관기관명: "국토교통부", 소관기관유형: "중앙행정기관", 사용자구분: "개인", 지원대상: "청년가구 기준 중위소득 60% 이하, 원가구 기준 중위소득 100% 이하" },
    { JA0201: "Y", JA0202: "Y", JA0322: "Y", JA0410: "Y" },
  );
  assert.equal(b.eligibility.medianIncomeMaxPercent, 100);
  assert.ok(b.eligibility.notes.some((n) => n.includes("60%, 100%")));
});

test("청년정책: 소득 기타 원문에서 첫 값이 아니라 가장 넓은 값", () => {
  const b = normalizeYouth({ plcyNo: "9", plcyNm: "청년 월세 지원", earnCndSeCd: "0043003", earnEtcCn: "청년가구 중위소득 60% 이하 및 원가구 중위소득 100% 이하" }, new Map());
  assert.equal(b.eligibility.medianIncomeMaxPercent, 100);
});
