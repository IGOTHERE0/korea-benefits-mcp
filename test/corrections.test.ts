import { test } from "node:test";
import assert from "node:assert/strict";
import { applyCorrection } from "../src/corrections.js";
import { applyStatus, evaluate } from "../src/engine.js";
import { replaceSource } from "../src/store.js";
import type { Benefit } from "../src/types.js";

const kosaf = (over: Partial<Benefit> = {}): Benefit => ({
  id: "gov24:SD0000004508", source: "gov24", sourceId: "SD0000004508", title: "국가장학금 Ⅰ유형 (학생직접지원형)",
  summary: "", category: "", provider: "교육부", providerType: "중앙행정기관", region: { scope: "national", sido: [], sigungu: [] },
  target: "", criteria: "", support: "", applyMethod: "", applyPeriodText: "(2026년 2학기)", applyStart: "2026-05-22", applyEnd: "2026-09-09",
  alwaysOpen: false, keywords: [], eligibility: { minAge: 18, maxAge: 34, groups: [], notes: [] }, details: {}, ...over,
} as Benefit);

test("지난 학기 기간이면 공식 공고의 신청 기간으로 바꾼다", () => {
  const b = applyCorrection(kosaf());
  assert.equal(applyStatus(b, "2026-12-31"), "open");
  assert.equal(applyStatus(b, "2027-01-07"), "open");
  assert.equal(applyStatus(b, "2027-01-08"), "closed");
});

test("출처가 새 기간으로 바뀌면 출처를 따른다", () => {
  const b = applyCorrection(kosaf({ applyStart: "2027-02-03", applyEnd: "2027-03-17", applyPeriodText: "2차" }));
  assert.equal(b.applyEnd, "2027-03-17");
  assert.equal(b.applyPeriodText, "2차");
});

test("Ⅰ유형은 35세 이상도 나온다. 출처의 다른 상한과 다른 항목은 그대로", () => {
  const opts = { today: "2026-12-31" };
  assert.equal(evaluate(kosaf(), { age: 45 }, { ...opts, includeClosed: true }), undefined);
  assert.ok(evaluate(applyCorrection(kosaf()), { age: 45 }, opts));
  assert.equal(applyCorrection(kosaf({ eligibility: { minAge: 18, maxAge: 39, groups: [], notes: [] } as any })).eligibility.maxAge, 39);
  const other = kosaf({ id: "gov24:X" });
  assert.equal(applyCorrection(other), other);
});

test("받아온 자료를 저장할 때 바로잡는다", () => {
  const c = replaceSource(undefined, "gov24", [kosaf()], { fetchedAt: "", sample: false, origin: "api" } as any);
  assert.equal(c.benefits[0].applyEnd, "2027-01-07");
});
