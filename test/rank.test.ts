import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAmount, amountHint, wonLabel } from "../src/amount.js";
import { jobTargetMismatch, rankResults } from "../src/rank.js";
import { findForProfile } from "../src/engine.js";
import { buildSampleCache } from "../src/store.js";
import { runFind, webFind } from "../src/web.js";
import { formatMatches } from "../src/format.js";

const amt = (support: string, title = "") => parseAmount({ title, support, summary: "" });

test("금액 읽기: 실제 공고 문구", () => {
  let a = amt("○ 서울시 거주 만 19세 이상 ~ 34세 이하 미취업 청년대상 월 50만원 x 최대 6개월 지원");
  assert.equal(a?.per, "month");
  assert.equal(a?.count, 6);
  assert.equal(a?.totalWon, 3_000_000);
  assert.equal(a?.label, "월 50만원 × 6개월 = 총 300만원");

  a = amt("ㅇ (지원내용) 월 최대 20만원 임차료 지원(최대 24개월)");
  assert.equal(a?.totalWon, 4_800_000);
  assert.equal(a?.yearWon, 2_400_000); // 순위는 1년치로
  a = amt("○ 사업 내용 : 최대 12개월 간 월 20만원 범위에서 월세 지원");
  assert.equal(a?.totalWon, 2_400_000);

  assert.equal(amt("○ 1인당 400만원")?.totalWon, 4_000_000);
  assert.equal(amt("○ 총 1천5백만원")?.totalWon, 15_000_000);
  assert.equal(amt("○ 중증 장애 입양아동 : 월 721천원")?.unitWon, 721_000);
  assert.equal(amt("지역필수의사 수당 지원(1인 4백만원/월)")?.per, "month");
  a = amt("○ 학기당 600만원 (최대 4학기 지원)");
  assert.equal(a?.totalWon, 24_000_000);
  assert.equal(a?.yearWon, 12_000_000);
  assert.equal(amt("○ 월 최대 10만원 (연 최대 120만원)")?.yearWon, 1_200_000);
  assert.equal(amt("○ 전문대학: 150만원○ 종합대학: 200만원")?.varies, true);
  // 실서버 정부24·청년정책 문구 (2026-12-19 점검)
  assert.equal(amt("효도대상자 1인/10만원 월별 지급")?.per, "month");
  assert.equal(amt("최대 50만원 이하 부동산 중개 수수료")?.unitWon, 500_000);
  assert.equal(amt("지원금액 : 1인 35만원 내")?.unitWon, 350_000);
  assert.equal(amt("구입비 본인부담금 지원(최대 20만원)")?.unitWon, 200_000);
  assert.equal(amt("1인당 예산사랑상품권 5만원")?.unitWon, 50_000);
  assert.equal(amt("정착지원금(월 최대 110만원), 농신보 우대보증")?.kind, "cash");
  assert.equal(amt("1급 : 312만 3,000 원")?.unitWon, 3_123_000);
  assert.equal(amt("(포스터 안내) 헬퍼비 15만원 자부담"), undefined);
  assert.equal(amt("지원한도는 1일 상한액 6.6만원, 지원기간은 연간 180일"), undefined);
  assert.equal(amt("임차보증금 3억원 이하 - 연소득 (청년) 5천만원 (청년 외) 6천만원 (신혼부부) 7.5천만원 이하 무주택"), undefined);
  assert.equal(amt("○ 월 보수: 2,075,260원(기본급, 4대보험 포함)")?.per, "month");
  assert.equal(amt("참전유공자에게 매월 1인 13만원 지급")?.per, "month");
  assert.equal(amt("○ 출산 양육 장려금 - 첫째 : 출생시 100만, 월10만ⅹ20회")?.unitWon, 1_000_000);
  assert.equal(amt("둘째 : 월20만ⅹ60회")?.totalWon, 12_000_000);
  // 내가 내는 돈
  assert.equal(amt("득 160%이하 -서비스가격: 월 18만원(1등급일 경우 정부지원금 162,000원)")?.unitWon, 162_000);
  assert.equal(amt("○ 이용료 ◎ 1주(7일) : 91만 원 ◎ 2주(14일) : 182만 원"), undefined);
  assert.equal(amt("○월세 1만원 임대주택 공급"), undefined);
  assert.equal(amt("거주자우선주차 기본요금은 전일 월 40,000원"), undefined);
  assert.equal(amt("○ 상품권 할인 한도 : 개인당 월 50만원"), undefined);
  assert.equal(amt("영어교육비를 지원하여 본인부담금 1만원만 지출하여 수강"), undefined);
  assert.equal(amt("○ 기숙사비: 월 15만원(보증금 15만원)"), undefined);
  assert.equal(amt("보증료에 대해 전부 또는 일부(최대 40만원)를 환급방식으로 지원")?.kind, "cash");
  assert.equal(amt("본인부담금의 90%, 최대 50만원 현금지원")?.unitWon, 500_000);
  assert.equal(amt("* 입주 시 호당 입주자 부담금 700천원 이내 1회 납부 (퇴거 시 반환)"), undefined);
  assert.equal(amt("월임대료 중 3만원(본인부담액)을 제외한 모든 금액"), undefined);
  assert.equal(amt("○ 임대조건 · 보증금: 4,405,000원 · 월 임대료: 186,600원"), undefined);
  assert.equal(amt("입장시 입장요금 할인 (대인 10,000원, 소인 8,000원)"), undefined);
  assert.equal(amt("자부담 50% - 토양소독제 82,500원/1봉"), undefined);
  assert.equal(amt("○ 소비자 - 6%~15% 인센티브 제공(월 최대 30만원 충전 시 해당하는 인센티브 제공)"), undefined);
  assert.equal(amt("○ 지원금액(구비) : 40만원/kW(주택형 3kW설치시, 120만원)")?.unitWon, 1_200_000);
  assert.equal(amt("기납부한 주택자금대출의 대출이자 연 최대 50만원 지원")?.kind, "cash");
  assert.equal(amt("임대보증금 무이자 대출 지원 - 최대 150만원까지 무이자 대출")?.kind, "loan");
  assert.equal(amt("○ 규 모 : 부지면적 312.5㎡ - 총 39억 1,400만원"), undefined);
});

test("금액 읽기: 기준선·단가·사업자 금액은 받을 돈이 아님", () => {
  assert.equal(amt("○ (개인소득) 총급여 7,500만원(종합소득 6,300만원) 이하 또는 연매출 3억원 이하"), undefined);
  assert.equal(amt("○ (26년 시급단가) 교내근로 10320원"), undefined);
  assert.equal(amt("○ ('26년) 멘토링 활동시급 도시 14000원 농어촌 18000원"), undefined);
  assert.equal(amt("ㆍ이용비용 : 기숙사비 273천원/월, 식비 5,100원/식"), undefined);
  assert.equal(amt("1인당 구매한도 및 보유한도: 월 50만 원/150만 원"), undefined);
  assert.equal(amt("근무환경개선금 지급(기업당 3명, 최대 4,500만원)"), undefined);
  assert.equal(amt("납입원금 5,000만원 한도 내에서 우대금리 ○ 이자소득 비과세 : 이자소득 합계액 500만원"), undefined);
  assert.equal(amt("○ 등록금 전액(2개 학기)"), undefined);
  assert.equal(amountHint({ support: "○ 등록금 전액(2개 학기)", summary: "" }), "등록금 전액");
});

test("금액 읽기: 대출·보증은 loan", () => {
  assert.equal(amt("○ 대출한도 : 1인당 총 1,200만원 내에서 용도에 따라 보증", "햇살론유스")?.kind, "loan");
  assert.equal(amt("대출한도: 최대 5백만원", "미소금융 청년 미래이음 대출")?.kind, "loan");
  assert.equal(amt("○ 1인당 400만원")?.kind, "cash");
  assert.equal(wonLabel(250_000_000), "2억 5,000만원");
});

const mk = (id: string, o: any = {}): any => ({
  id, source: "gov24", sourceId: id, title: id, summary: "", category: "", provider: "기관", region: { scope: "national", sido: [], sigungu: [] },
  target: "", criteria: "", support: "", applyMethod: "", applyPeriodText: "", keywords: [], eligibility: { groups: [], notes: [] }, details: {}, ...o,
});
const res = (b: any, o: any = {}): any => ({ benefit: b, verdict: "match", score: 5, status: "always", reasons: [], checks: [], ...o });

test("순위: 금액이 크고 조건이 맞고 마감이 가까운 것이 앞", () => {
  const big = mk("big", { support: "월 50만원 x 최대 6개월" });
  const small = mk("small", { support: "1인당 10만원" });
  const unknown = mk("unknown", { support: "상담 지원" });
  const maybeBig = mk("maybeBig", { support: "1인당 500만원" });
  const loan = mk("loan", { title: "전세 대출", support: "대출한도 최대 1억원" });
  const soon = mk("soon", { support: "1인당 300만원", applyEnd: "2026-12-30" });
  const later = mk("later", { support: "1인당 300만원", applyEnd: "2027-06-30" });
  const r = rankResults(
    [
      res(small), res(unknown), res(big), res(loan),
      res(maybeBig, { verdict: "maybe", checks: ["소득 조건", "지역"] }),
      res(soon, { status: "open" }), res(later, { status: "open" }),
    ],
    { today: "2026-12-19" },
  );
  const order = r.map((x) => x.benefit.id);
  assert.ok(order.indexOf("big") < order.indexOf("small"));
  assert.ok(order.indexOf("big") < order.indexOf("maybeBig"), "조건 맞는 300만원이 확인 필요한 500만원보다 앞");
  assert.ok(order.indexOf("soon") < order.indexOf("later"), "같은 금액이면 마감 가까운 것이 앞");
  assert.ok(order.indexOf("big") < order.indexOf("loan"), "대출 1억은 현금 300만원보다 뒤");
  const s = r.find((x) => x.benefit.id === "soon")!;
  assert.equal(s.rank.daysLeft, 11);
  assert.ok(s.rank.why.includes("마감 11일 남음"));
  assert.ok(r.find((x) => x.benefit.id === "unknown")!.rank.why.some((w) => w.startsWith("금액 미정")));
});

test("순위: 누구에게나 맞는 큰 금액 사업보다 내 조건에 딱 맞는 사업이 앞 (2026-12-19 실서버 점검)", () => {
  // 매장유산 발굴조사처럼 조건이 없어 누구에게나 '조건 맞음'인 사업
  const generic = mk("generic", { support: "건당 평균 8천만 원 내외 ○ 소규모 발굴조사 1,000만원 지원" });
  const rent = mk("rent", { support: "월 최대 20만원 임차료 지원(최대 24개월)" });
  const r = rankResults([res(generic, { score: 1, checks: ["선정기준 원문 확인 필요"] }), res(rent, { score: 9, reasons: ["서울특별시 관악구 주민 대상", "나이 조건 충족", "가구 특성: 1인가구"] })], { today: "2026-12-19" });
  assert.deepEqual(r.map((x) => x.benefit.id), ["rent", "generic"]);
  assert.equal(amt("건당 평균 8천만 원 내외"), undefined);
  assert.equal(amt("생활자금 융자 1인당 2,000만원 한도", "생활안정자금(융자)(이차보전)")?.kind, "loan");
  assert.equal(amt("1. 공동훈련센터 지원: 운영비(연간 4억원 한도), 훈련프로그램 개발 등(연간 1억원)")?.unitWon ?? 0, 0);
});

test("순위: 특정 직업 대상 사업은 그 직업이 아니면 뒤로", () => {
  const master = mk("master", { title: "대한민국명장 선정 지원", support: "일시장려금(2,000만원) 지급" });
  const doctor = mk("doctor", { title: "지역필수의사제 시범사업", target: "참여 계약 전문의", support: "지역필수의사 수당 지원(1인 4백만원/월)" });
  const youth = mk("youth", { title: "청년 월세 지원", support: "월 최대 20만원 임차료 지원(최대 12개월)" });
  const rs = [master, doctor, youth].map((b) => res(b, { score: 4 }));
  const p = { age: 27, sido: "서울" };
  const r = rankResults(rs, { today: "2026-12-19", profile: p });
  assert.equal(r[0].benefit.id, "youth");
  assert.ok(r.find((x) => x.benefit.id === "master")!.rank.why.some((w) => w.includes("숙련기술인")));
  for (const t of ["2026년 평택시 청년 월세 지원", "의사상자 위로금 지원", "명장1동 장학회 장학금 지원", "재단법인 화천군인재육성(특별지원금)"]) assert.equal(jobTargetMismatch({ title: t, target: "" }, p), undefined, t);
  // 대상 글에 '제대군인은 최대 42세까지' 같은 예외 설명만 있는 청년 일자리는 깎지 않는다
  assert.equal(jobTargetMismatch({ title: "미래 청년 일자리", target: "만19세 ~ 39세 서울 거주 미취업 청년 - 의무복무 제대군인은 복무기간에 따라 최대 42세까지 신청 가능" }, p), undefined);
  // 농업인이라고 답하면 영농 사업은 깎지 않는다
  const farm = mk("farm", { title: "청년농업인 영농정착 지원", support: "월 110만원" });
  assert.equal(rankResults([res(farm)], { profile: { occupations: ["farmer"] } })[0].rank.why.some((w) => w.includes("농업인")), false);
  assert.equal(rankResults([res(farm)], { profile: { age: 27 } })[0].rank.why.some((w) => w.includes("농업인")), true);
});

test("MCP·웹 결과가 순위와 금액을 보여 준다", async () => {
  const c = await buildSampleCache();
  const p = { age: 25, sido: "서울", sigungu: "강남구", occupations: ["job_seeker"], household: ["single_person"] };
  const { results, shown, offset } = runFind(c, p, { limit: 5 });
  assert.equal(results.length, findForProfile(c.benefits, p).length);
  for (let i = 1; i < results.length; i++) assert.ok(results[i - 1].rank.total >= results[i].rank.total);
  const txt = formatMatches(results, shown, p, c, [], offset);
  assert.match(txt, /1순위\. /);
  assert.match(txt, /받을 금액: /);
  assert.match(txt, /순위 근거: /);
  const w = webFind(c, { age: 25, region: "서울", district: "강남구", employment: ["job_seeker"], household: ["single_person"] });
  assert.equal(w.items[0].rank, 1);
  assert.ok(typeof w.items[0].amount === "string" && w.items[0].why.length > 0);
  // 신청 기간 칸: 원문 날짜가 있으면 그대로, 없으면 null
  for (const it of w.items) {
    const b = c.benefits.find((x) => x.id === it.id)!;
    assert.equal(it.applyEnd, b.applyEnd ?? null);
    assert.equal(it.applyStart, b.applyStart ?? null);
    if (it.applyEnd) assert.match(it.applyEnd, /^\d{4}-\d{2}-\d{2}$/);
  }
});
