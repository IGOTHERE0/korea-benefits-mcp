import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildSampleCache, PACKAGE_ROOT } from "../src/store.js";
import { findForProfile, searchBenefits, applyStatus } from "../src/engine.js";
import { parseScholarshipCsv, parseBracketMax, parseMedianMax, scholarshipRegion } from "../src/sources/scholarship.js";
import { findSigunguMentions, placeFromOrgName } from "../src/sigungu.js";
import { dateFromName } from "../src/sync.js";
import { normalizeSido, parseLeadingRegion, findSidoMentions } from "../src/regions.js";
import { extractDates, normalizeServiceKey, redact } from "../src/util.js";
import type { Profile } from "../src/types.js";

const TODAY = "2026-12-17";
const ids = (rs: { benefit: { id: string } }[]) => rs.map((r) => r.benefit.id);

test("샘플 캐시: 세 출처가 원자료 모양에서 정규화된다", async () => {
  const c = await buildSampleCache();
  assert.equal(c.sources.gov24?.count, 12);
  assert.equal(c.sources.youth?.count, 8);
  assert.equal(c.sources.scholarship?.count, 6);
  const rent = c.benefits.find((b) => b.id === "gov24:SAMPLE000001")!;
  assert.equal(rent.eligibility.minAge, 19);
  assert.equal(rent.eligibility.maxAge, 34);
  // 코드는 0~50% 구간뿐이지만 원문(선정기준)은 60% 이하라 원문 값으로 판정
  assert.equal(rent.eligibility.incomeMedianBands, undefined);
  assert.equal(rent.eligibility.medianIncomeMaxPercent, 60);
  assert.deepEqual(rent.eligibility.groups[0].anyOf.sort(), ["family:homeless", "family:single_person"]);
  const gangnam = c.benefits.find((b) => b.id === "gov24:SAMPLE000003")!;
  assert.deepEqual(gangnam.region, { scope: "local", sido: ["서울특별시"], sigungu: ["강남구"], text: "서울특별시 강남구" });
  const youthSeoul = c.benefits.find((b) => b.id === "youth:SAMPLEY0002")!;
  assert.deepEqual(youthSeoul.region.sido, ["서울특별시"]);
  const youthAll = c.benefits.find((b) => b.id === "youth:SAMPLEY0001")!;
  assert.equal(youthAll.region.scope, "national");
  assert.equal(youthAll.eligibility.annualIncomeMaxManwon, 7500);
  const kosaf = c.benefits.find((b) => b.id === "scholarship:1")!;
  assert.equal(kosaf.eligibility.scholarshipBracketMax, 8);
  assert.ok(c.benefits.every((b) => b.sample));
});

test("25세 강남구 미취업 1인가구: 맞는 것과 빠지는 것", async () => {
  const c = await buildSampleCache();
  const p: Profile = { age: 25, sido: "서울", sigungu: "강남구", medianIncomePercent: 45, student: "none", occupations: ["job_seeker"], household: ["single_person"] };
  const rs = findForProfile(c.benefits, p, { today: TODAY });
  const match = ids(rs.filter((r) => r.verdict === "match"));
  const all = ids(rs);
  for (const id of ["gov24:SAMPLE000001", "gov24:SAMPLE000002", "gov24:SAMPLE000003", "gov24:SAMPLE000005", "youth:SAMPLEY0003", "youth:SAMPLEY0002"]) {
    assert.ok(match.includes(id), `${id} 가 조건 맞음에 있어야 함`);
  }
  for (const id of [
    "gov24:SAMPLE000004", // 부산
    "gov24:SAMPLE000008", // 농업인 (취업 상태를 답했으므로 제외)
    "gov24:SAMPLE000009", // 사업자
    "gov24:SAMPLE000012", // 경기, 24세
    "youth:SAMPLEY0004", // 대학 재학 요건
    "youth:SAMPLEY0006", // 부산
    "youth:SAMPLEY0008", // 19세
    "scholarship:1", // 학생 아님
  ]) {
    assert.ok(!all.includes(id), `${id} 는 빠져야 함`);
  }
  // 장애 여부는 답하지 않았으니 '확인 필요'로 남는다
  const dis = rs.find((r) => r.benefit.id === "gov24:SAMPLE000007");
  assert.equal(dis?.verdict, "maybe");
  // 조건이 맞는 것이 맨 위
  assert.equal(rs[0].verdict, "match");
  // strict 면 확인 필요 항목이 없다
  const strict = findForProfile(c.benefits, p, { today: TODAY, strict: true });
  assert.ok(!ids(strict).includes("gov24:SAMPLE000007"));
});

test("소득이 높으면 소득 조건 있는 지원이 빠진다", async () => {
  const c = await buildSampleCache();
  const rs = findForProfile(c.benefits, { age: 25, sido: "서울특별시", medianIncomePercent: 150, annualIncomeManwon: 8000 }, { today: TODAY });
  assert.ok(!ids(rs).includes("gov24:SAMPLE000001"));
  assert.ok(!ids(rs).includes("gov24:SAMPLE000005"));
  assert.ok(!ids(rs).includes("youth:SAMPLEY0001"));
});

test("사업자, 출산, 기혼 조건", async () => {
  const c = await buildSampleCache();
  const biz = findForProfile(c.benefits, { age: 45, sido: "대전", business: "operating" }, { today: TODAY });
  assert.equal(biz.find((r) => r.benefit.id === "gov24:SAMPLE000009")?.verdict, "match");
  const mom = findForProfile(c.benefits, { age: 31, sido: "대전", pregnancy: "birth", married: true }, { today: TODAY });
  assert.equal(mom.find((r) => r.benefit.id === "gov24:SAMPLE000006")?.verdict, "match");
  assert.ok(ids(mom).includes("youth:SAMPLEY0005"));
  const single = findForProfile(c.benefits, { age: 31, married: false }, { today: TODAY });
  assert.ok(!ids(single).includes("youth:SAMPLEY0005"));
});

test("부산 대학생 장학금: 구간·지역·마감 판정", async () => {
  const c = await buildSampleCache();
  const p: Profile = { age: 21, sido: "부산", student: "university", scholarshipBracket: 5 };
  const rs = findForProfile(c.benefits, p, { today: TODAY, sources: ["scholarship"] });
  const all = ids(rs);
  assert.ok(all.includes("scholarship:1"));
  assert.ok(all.includes("scholarship:2")); // 부산 거주, 수급자 여부는 확인 필요
  assert.equal(rs.find((r) => r.benefit.id === "scholarship:2")?.verdict, "maybe");
  assert.ok(all.includes("scholarship:3"));
  assert.ok(!all.includes("scholarship:4"), "마감");
  assert.ok(!all.includes("scholarship:5"), "서울 거주 + 3구간");
  assert.ok(!all.includes("scholarship:6"), "대학원");
  const high = findForProfile(c.benefits, { ...p, scholarshipBracket: 9 }, { today: TODAY, sources: ["scholarship"] });
  assert.ok(!ids(high).includes("scholarship:1"));
  const closed = findForProfile(c.benefits, p, { today: TODAY, sources: ["scholarship"], includeClosed: true });
  assert.ok(ids(closed).includes("scholarship:4"));
});

test("관심 키워드가 순위를 올린다", async () => {
  const c = await buildSampleCache();
  const rs = findForProfile(c.benefits, { age: 25, sido: "서울", keywords: "월세" }, { today: TODAY });
  const top3 = ids(rs.slice(0, 3));
  assert.ok(top3.includes("gov24:SAMPLE000001"), top3.join(","));
});

test("검색: 단어, 지역, 출처 필터", async () => {
  const c = await buildSampleCache();
  const r1 = searchBenefits(c.benefits, "월세", { today: TODAY });
  assert.equal(r1.items[0].benefit.id, "gov24:SAMPLE000001");
  const r2 = searchBenefits(c.benefits, "청년", { today: TODAY, sido: "부산" });
  assert.ok(!r2.items.some((x) => x.benefit.region.sido.includes("서울특별시")));
  assert.ok(r2.items.some((x) => x.benefit.id === "gov24:SAMPLE000004"));
  const r3 = searchBenefits(c.benefits, "장학금", { today: TODAY, sources: ["scholarship"] });
  assert.ok(r3.items.length >= 4 && r3.items.every((x) => x.benefit.source === "scholarship"));
  const r4 = searchBenefits(c.benefits, "월세 없는단어", { today: TODAY });
  assert.equal(r4.partial, true);
});

test("CP949 CSV도 읽는다", async () => {
  const bytes = await readFile(join(PACKAGE_ROOT, "test", "fixtures", "scholarship_cp949.csv"));
  const rows = parseScholarshipCsv(bytes);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, "국가 장학 유형Ⅰ(샘플)");
});

test("보조 함수", () => {
  assert.equal(normalizeSido("서울"), "서울특별시");
  assert.equal(normalizeSido("강원도 춘천시"), "강원특별자치도");
  assert.equal(normalizeSido("전라북도"), "전북특별자치도");
  assert.equal(normalizeSido("화성"), undefined);
  assert.deepEqual(parseLeadingRegion("경기도 광주시"), { sido: "경기도", sigungu: "광주시" });
  assert.deepEqual(findSidoMentions("충남대학교 재학생"), []);
  assert.deepEqual(findSidoMentions("부산광역시 1년 이상 거주"), ["부산광역시"]);
  assert.deepEqual(extractDates("2026.02.26 ~ 2027.2.5"), ["2026-02-26", "2027-02-05"]);
  assert.deepEqual(extractDates("20260101 ~ 20261231"), ["2026-01-01", "2026-12-31"]);
  assert.equal(normalizeServiceKey("abc%2Bdef%3D%3D"), "abc+def==");
  assert.equal(redact("url?serviceKey=abc%2Bdef%3D%3D", "abc+def=="), "url?serviceKey=***");
  assert.equal(applyStatus({ alwaysOpen: true } as any, TODAY), "always");
});

test("실제 장학금 CSV 문구 해석", () => {
  assert.equal(parseBracketMax("○ 학자금 지원구간 8구간 이하"), 8);
  assert.equal(parseBracketMax("24년 2학기 한국장학재단 학자금 지원 구간 1~6구간 이내"), 6);
  assert.equal(parseBracketMax("학자금 지원구간 9분위 이하"), 9);
  assert.equal(parseBracketMax("중위소득 70%(학자금지원구간 3구간)이하"), 3);
  assert.equal(parseBracketMax("20262학기 학자금지원구간 9구간 이하인 자"), 9);
  assert.equal(parseBracketMax("가정형편이 어려운 학생"), undefined);
  assert.equal(parseMedianMax("○ 소득인정액 기준 중위소득 180% 이하"), 180);
  assert.ok(!findSigunguMentions("서울 강서구 거주", ["서울특별시"]).some((x) => x.sigungu === "서구"), "강서구 안의 서구는 아님");
  assert.deepEqual(placeFromOrgName("청양사랑인재육성장학회"), { sido: "충청남도", sigungu: "청양군" });
  assert.deepEqual(placeFromOrgName("(재)인제군장학회"), { sido: "강원특별자치도", sigungu: "인제군" });
  const r1 = scholarshipRegion("공고일 현재 군포시에 계속하여 1년이상 주소를 두고 거주하는 자", "군포시청", "지자체(출자출연기관)");
  assert.deepEqual([r1.scope, r1.sido, r1.sigungu], ["local", ["경기도"], ["군포시"]]);
  const r2 = scholarshipRegion("신청일 현재 관내에 주소를 두고 1년 이상 거주하고 있는 군민의 자녀", "(재)인제군장학회", "지자체(출자출연기관)");
  assert.deepEqual([r2.scope, r2.sido, r2.sigungu], ["local", ["강원특별자치도"], ["인제군"]]);
  const r3 = scholarshipRegion("공고일 기준 전남광주통합특별시 남구에 1년 이상 주소", "광주남구장학회", "지자체(출자출연기관)");
  assert.deepEqual([r3.sido, r3.sigungu], [["광주광역시"], ["남구"]]);
  assert.equal(dateFromName("/x/한국장학재단_학자금지원정보대학생_20261110.csv"), "2026-11-10");
  const r4 = scholarshipRegion("○ 해당없음", "재단법인 조준장학재단", "기타");
  assert.equal(r4.scope, "national");
});

test("정부24 실제 응답 모양: 모두 Y + 해당사항없음 = 제한 없음", async () => {
  const { normalizeGov24 } = await import("../src/sources/gov24.js");
  const allY: Record<string, unknown> = {};
  for (const c of ["JA0101", "JA0102", "JA0201", "JA0202", "JA0203", "JA0204", "JA0205", "JA0301", "JA0302", "JA0303", "JA0313", "JA0314", "JA0315", "JA0316", "JA0317", "JA0318", "JA0319", "JA0320", "JA0322", "JA0326", "JA0327", "JA0328", "JA0329", "JA0330", "JA0401", "JA0402", "JA0403", "JA0404", "JA0410", "JA0411", "JA0412", "JA0413", "JA0414"]) allY[c] = "Y";
  const svc = { 서비스ID: "X1", 서비스명: "근로장려금", 소관기관명: "국세청", 소관기관유형: "중앙행정기관", 사용자구분: "가구", 신청기한: "2026.1.1.~2026.12.10." };
  const b1 = normalizeGov24(svc, { ...allY, JA0110: 18, JA0111: 65 });
  assert.deepEqual(b1.eligibility.groups, []);
  assert.equal(b1.eligibility.incomeMedianBands, undefined);
  assert.equal(b1.applyEnd, "2026-12-10");
  // 무주택만 Y, 해당사항없음(JA0410) 없음 → 가구 특성 제한
  const fam = { ...allY };
  for (const c of ["JA0401", "JA0402", "JA0403", "JA0404", "JA0410", "JA0411", "JA0413", "JA0414"]) fam[c] = null;
  const b2 = normalizeGov24({ ...svc, 신청기한: "상시" }, fam);
  assert.deepEqual(b2.eligibility.groups, [{ label: "가구 특성", anyOf: ["family:homeless"] }]);
  // 시군구 소관 → 지역 한정, 띄어쓰기 없는 기관명도
  const b3 = normalizeGov24({ ...svc, 소관기관명: "전남광주통합특별시 구례군", 소관기관유형: "시군구" }, allY);
  assert.deepEqual([b3.region.scope, b3.region.sido, b3.region.sigungu], ["local", ["전남광주통합특별시"], ["구례군"]]);
  const b4 = normalizeGov24({ ...svc, 소관기관명: "서울특별시성동구도시관리공단", 소관기관유형: "지방공기업" }, allY);
  assert.deepEqual([b4.region.sido, b4.region.sigungu], [["서울특별시"], ["성동구"]]);
  const b5 = normalizeGov24({ ...svc, 소관기관명: "재단법인영등포구미래교육재단", 소관기관유형: "지방출자_출연기관" }, allY);
  assert.deepEqual([b5.region.sido, b5.region.sigungu], [["서울특별시"], ["영등포구"]]);
  // 통합 전 이름으로 사는 곳을 말해도 맞는다
  const rs = findForProfile([b3], { age: 30, sido: "전남", sigungu: "구례군" }, { today: TODAY, includeClosed: true });
  assert.equal(rs.length, 1);
});

test("신청기한 기간 해석", async () => {
  const { parseRanges } = await import("../src/util.js");
  assert.deepEqual(parseRanges("2026. 2. 2.~11. 30.(예산 집행상황에 따라)"), [{ start: "2026-02-02", end: "2026-11-30" }]);
  assert.deepEqual(parseRanges("(3분기) 2026.6.30.(화)~7.15.(수) / (4분기) 2026.8.31.(월)~9.15.(화)").map((r) => r.end), ["2026-07-15", "2026-09-15"]);
  assert.deepEqual(parseRanges("급여의 사유가 발생한 날로부터 5년 이내(2012. 7. 1. 이후)"), []);
  assert.deepEqual(parseRanges("2025.04.01~2026.03.31"), [{ start: "2025-04-01", end: "2026-03-31" }]);
  assert.deepEqual(parseRanges("2025.6.11.(수) 10:00 ~ 6. 24.(화)18:00"), [{ start: "2025-06-11", end: "2025-06-24" }]);
});

test("청년정책: 지역 코드 이름을 자료에서 배워 시군구로 판정", async () => {
  const { learnZipNames, normalizeYouth } = await import("../src/sources/youth.js");
  const raw = [
    { plcyNo: "1", plcyNm: "은평 청년 네트워크", zipCd: "11380", sprvsnInstCdNm: "서울특별시 은평구" },
    { plcyNo: "2", plcyNm: "청양 한달살기", zipCd: "44790", sprvsnInstCdNm: "관광진흥과" },
    { plcyNo: "3", plcyNm: "모르는 사업", zipCd: "11999", sprvsnInstCdNm: "어느과" },
    { plcyNo: "4", plcyNm: "광주 청년", zipCd: "12330", sprvsnInstCdNm: "전남광주통합특별시 광산구", sprtTrgtAgeLmtYn: "N", sprtTrgtMinAge: "19", sprtTrgtMaxAge: "39" },
  ];
  const m = learnZipNames(raw);
  assert.equal(m.get("11380"), "은평구");
  assert.equal(m.get("44790"), "청양군");
  assert.equal(m.has("11999"), false);
  const b = normalizeYouth(raw[3], m);
  assert.deepEqual([b.region.sido, b.region.sigungu, b.eligibility.minAge, b.eligibility.maxAge], [["전남광주통합특별시"], ["광산구"], 19, 39]);
  const gangnam = findForProfile([normalizeYouth({ ...raw[0], sprtTrgtMinAge: "19", sprtTrgtMaxAge: "39" }, m)], { age: 25, sido: "서울", sigungu: "강남구" }, { today: TODAY, includeClosed: true });
  assert.equal(gangnam.length, 0, "은평구 사업은 강남구 주민에게 안 나와야 함");
  assert.equal(normalizeYouth(raw[2], m).region.sigungu.length, 0);
});

// 2026-12-18 실사용 피드백: strict, 제목 대상, 휴학생
import { evaluate as ev2 } from "../src/engine.js";
const mk = (o: any): any => ({
  id: o.id ?? "t:1", source: o.source ?? "gov24", title: o.title, summary: "", support: "", target: "", category: "", keywords: [],
  provider: "", region: o.region ?? { scope: "national", sido: [], sigungu: [] }, alwaysOpen: true,
  eligibility: { groups: o.groups ?? [], businessOnly: false, notes: o.notes ?? [] },
});
test("strict은 확인 필요(지역 미확인)를 뺀다", () => {
  const b = mk({ title: "(광양시)대학생 장학금", region: { scope: "local", sido: ["전라남도"], sigungu: ["광양시"] } });
  const p: Profile = { age: 23, student: "university" };
  assert.equal(ev2(b, p, { strict: true }), undefined);
  assert.equal(ev2(b, p)?.verdict, "maybe");
});
test("제목이 장애인 사업이면 구직자 코드가 있어도 장애 없는 사람은 뺀다", () => {
  const b = mk({ title: "중증장애인직업재활 지원(훈련수당)", groups: [{ label: "대상 특성", anyOf: ["occ:job_seeker", "special:disability"] }] });
  assert.equal(ev2(b, { occupations: ["job_seeker"], special: [] }), undefined);
  assert.equal(ev2(b, { occupations: ["job_seeker"] })?.verdict, "maybe");
  assert.equal(ev2(b, { occupations: ["job_seeker"], special: ["disability"] })?.verdict, "match");
});
test("재직자·외국인 사업은 해당 없는 사람에게 조건 맞음이 아니다", () => {
  const sme = mk({ title: "중소기업 재직자 분할상환약정제도", groups: [{ label: "대상 특성", anyOf: ["student:university", "occ:job_seeker"] }] });
  assert.equal(ev2(sme, { occupations: ["job_seeker"], student: "university" }), undefined);
  const fr = mk({ title: "외국인유학생 장학생 선발", groups: [{ label: "대상 특성", anyOf: ["student:university"] }] });
  assert.equal(ev2(fr, { student: "university" })?.verdict, "maybe");
  assert.equal(ev2(fr, { student: "university" }, { strict: true }), undefined);
});
test("휴학생: 재학생 참여 제한", () => {
  const a = mk({ title: "k-뉴딜 아카데미", notes: ["참여 제한: 「고등교육법」에 따른 대학(원) 재학생"] });
  const r = ev2(a, { student: "university_leave" });
  assert.equal(r?.verdict, "maybe");
  assert.ok(r?.checks.some((c) => c.includes("휴학생")));
  const b2 = mk({ title: "익산형 뉴딜일자리", notes: ["참여 제한: 다. 대학교에 재학 중인 자 (휴학생 포함)"] });
  assert.equal(ev2(b2, { student: "university_leave" }), undefined);
  assert.equal(ev2(b2, { student: "university" }, { strict: true }), undefined);
});
test("지자체 사업인데 지역 코드가 전국인 청년정책: 다른 지역이면 확인 필요, strict면 제외", async () => {
  const { normalizeYouth } = await import("../src/sources/youth.js");
  const b = normalizeYouth({ plcyNo: "X1", plcyNm: "청년성장프로젝트", sprvsnInstCdNm: "세종특별자치시", zipCd: "" } as any, new Map());
  assert.equal(b.region.scope, "unknown");
  assert.deepEqual(b.region.sido.length, 1);
  assert.equal(ev2(b, { age: 23 }, { strict: true }), undefined);
  assert.equal(ev2(b, { age: 23, sido: "서울" })?.verdict, "maybe");
  assert.notEqual(ev2(b, { age: 23, sido: "세종" }, { strict: true }), undefined);
});
test("익명 사용량: 연결과 도구 호출만 센다", async () => {
  const { recordRpc, usageSnapshot } = await import("../src/usage.js");
  recordRpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name: "claude-ai" } } });
  recordRpc([{ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "find_benefits", arguments: { age: 30 } } }]);
  const days = Object.values(usageSnapshot().days) as any[];
  const d = days[days.length - 1];
  assert.equal(d.sessions, 1);
  assert.equal(d.clients["claude-ai"], 1);
  assert.equal(d.calls.find_benefits, 1);
});
test("익명 사용량: 사람 앱 검색과 목록 봇·우리 점검을 나눠 센다", async () => {
  const { recordRpc, usageSnapshot, classifyClient } = await import("../src/usage.js");
  assert.equal(classifyClient("claude-ai"), "people");
  assert.equal(classifyClient("AnthropicClaudeAI"), "people");
  assert.equal(classifyClient("Visual Studio Code"), "people");
  assert.equal(classifyClient("PlayMCP"), "people");
  assert.equal(classifyClient("playmcp-inspector"), "checks");
  assert.equal(classifyClient("mcpbeat"), "bots");
  assert.equal(classifyClient("glama"), "bots");
  assert.equal(classifyClient("kbm-check"), "checks");
  const before = usageSnapshot().last7;
  const person = { ip: "1.1.1.1", ua: "claude" };
  const bot = { ip: "2.2.2.2", ua: "probe" };
  const check = { ip: "3.3.3.3", ua: "node" };
  recordRpc({ method: "initialize", params: { clientInfo: { name: "claude-ai" } } }, person);
  recordRpc({ method: "tools/call", params: { name: "find_benefits", arguments: { age: 27, region: "서울" } } }, person);
  recordRpc({ method: "tools/call", params: { name: "data_status", arguments: {} } }, person);
  recordRpc({ method: "initialize", params: { clientInfo: { name: "mcpbeat" } } }, bot);
  recordRpc({ method: "tools/list" }, bot);
  recordRpc({ method: "tools/call", params: { name: "__mcp_index_nonexistent__", arguments: {} } }, bot);
  recordRpc({ method: "tools/call", params: { name: "find_benefits", arguments: { age: 30 } } }, bot);
  recordRpc({ method: "initialize", params: { clientInfo: { name: "kbm-check" } } }, check);
  recordRpc({ method: "tools/call", params: { name: "search_benefits", arguments: { query: "월세" } } }, check);
  recordRpc({ method: "tools/call", params: { name: "search_benefits", arguments: { query: "" } } }, { ip: "9.9.9.9" });
  const days = Object.values(usageSnapshot().days) as any[];
  const d = days[days.length - 1];
  assert.ok(d.people.searches >= 1 && d.people.otherCalls >= 1);
  assert.ok(d.bots.sessions >= 1 && d.bots.searches >= 1 && d.bots.otherCalls >= 1);
  assert.ok(d.checks.searches >= 1);
  assert.ok(d.unmatched.otherCalls >= 1);
  const after = usageSnapshot().last7;
  assert.equal(after.mcpPeopleSearches - before.mcpPeopleSearches, 1);
  assert.equal(after.botSessions - before.botSessions, 1);
  assert.equal(after.checkSessions - before.checkSessions, 1);
  assert.equal(after.unmatchedSearches - before.unmatchedSearches, 0);
});
test("웹 입력: 모르는 값은 버리고 빈 체크 목록은 '답함'으로 받는다", async () => {
  const { profileFromWeb } = await import("../src/web.js");
  const p = profileFromWeb({ age: "27", sex: "x", region: "서울", student: "university_leave", employment: ["job_seeker", "hacker"], household: [], married: "yes" });
  assert.equal(p.age, 27);
  assert.equal(p.sex, undefined);
  assert.equal(p.student, "university_leave");
  assert.deepEqual(p.occupations, ["job_seeker"]);
  assert.deepEqual(p.household, []);
  assert.equal(p.special, undefined);
  assert.equal(p.married, undefined);
});
test("웹 검색: 입력 화면·우리 점검·스크립트를 나눠 센다", async () => {
  const { recordWeb, usageSnapshot, classifyWeb } = await import("../src/usage.js");
  const phone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
  const host = "korea-benefits-mcp.onrender.com";
  assert.equal(classifyWeb(undefined, { ua: phone, fromHost: host, host }), "page");
  assert.equal(classifyWeb("kbmcheck", { ua: phone, fromHost: host, host }), "check");
  assert.equal(classifyWeb(undefined, { ua: "Mozilla/5.0 HeadlessChrome/140", fromHost: host, host }), "check");
  assert.equal(classifyWeb(undefined, { ua: phone, fromHost: "other.app", host }), "script");
  assert.equal(classifyWeb(undefined, { ua: "node", host }), "script");
  const before = usageSnapshot().last7;
  recordWeb(true, "s1", { ua: phone, fromHost: host, host });
  recordWeb(false, undefined, { ua: phone, fromHost: host, host, offset: 15 });
  recordWeb(false, undefined, { ua: "python-requests/2.3", host });
  const after = usageSnapshot().last7;
  assert.equal(after.webPageSearches - before.webPageSearches, 1);
  assert.equal(after.webScriptSearches - before.webScriptSearches, 1);
  assert.equal(after.peopleSearches - before.peopleSearches, 1);
  const days = Object.values(usageSnapshot().days) as any[];
  assert.ok(days[days.length - 1].webScripts["python-requests@none"] >= 1);
});
test("웹 새 사용자: 링크 from 값별로 센다", async () => {
  const { recordWeb, usageSnapshot } = await import("../src/usage.js");
  recordWeb(true, "shorts1");
  recordWeb(false, "shorts1");
  recordWeb(true, "<x>");
  const days = Object.values(usageSnapshot().days) as any[];
  const d = days[days.length - 1];
  assert.equal(d.webFrom.shorts1, 1);
  assert.equal(d.webFrom.x, 1);
});

test("익명 사용량: 검색을 앱 이름별로 세고, 옛 세션 번호는 unknown 으로 센다", async () => {
  const { recordRpc, sessionIdFor, usageSnapshot } = await import("../src/usage.js");
  const today = () => Object.values(usageSnapshot().days).pop() as any;
  const apps = () => ({ ...(today().searchApps ?? {}) }) as Record<string, number>;
  const search = (src: object) => recordRpc({ method: "tools/call", params: { name: "search_benefits", arguments: { query: "월세" } } }, src);
  const before = apps();
  for (const name of ["PlayMCP", "Anthropic/ClaudeAI", "Visual Studio Code"]) {
    const app = recordRpc({ method: "initialize", params: { clientInfo: { name } } });
    search({ sid: sessionIdFor(app!) });
  }
  search({ sid: "people-3f2a0000-0000-4000-8000-000000000000" });
  search({});
  recordRpc({ method: "tools/call", params: { name: "data_status", arguments: {} } }, { sid: "people-1.PlayMCP" });
  const after = apps();
  const diff = Object.fromEntries(Object.keys(after).map((k) => [k, after[k] - (before[k] ?? 0)]).filter(([, n]) => n));
  assert.deepEqual(diff, { "people:PlayMCP": 1, "people:AnthropicClaudeAI": 1, "people:Visual Studio Code": 1, "people:unknown": 1, "unmatched:unknown": 1 });
  const d = today();
  const groups = ["people", "bots", "checks", "unmatched"].reduce((s, g) => s + (d[g]?.searches ?? 0), 0);
  assert.equal(Object.values(apps()).reduce((s, n) => s + n, 0), groups);
});

test("익명 사용량: 검색한 연결은 앱 이름별로 한 번만 센다", async () => {
  const { recordRpc, sessionIdFor, usageSnapshot } = await import("../src/usage.js");
  const conns = () => ({ ...((Object.values(usageSnapshot().days).pop() as any).searchConnections ?? {}) }) as Record<string, number>;
  const init = (name: string, src?: object) => recordRpc({ method: "initialize", params: { clientInfo: { name } } }, src)!;
  const call = (src: object, name = "search_benefits", args: object = { query: "월세" }) => recordRpc({ method: "tools/call", params: { name, arguments: args } }, src);
  const before = conns();
  const last7 = usageSnapshot().last7.peopleSearchConnections;
  const a = sessionIdFor(init("PlayMCP")), b = sessionIdFor(init("PlayMCP"));
  for (const sid of [a, a, b, a]) call({ sid });
  // 검색하지 않은 연결, 상태 확인만 한 연결은 세지 않는다
  init("PlayMCP");
  call({ sid: sessionIdFor(init("PlayMCP")) }, "data_status", {});
  // 번호를 안 보내도 같은 곳의 마지막 연결로 세고, 뒤에 번호를 보내도 겹쳐 세지 않는다
  const src = { ip: "7.7.7.7", ua: "x" };
  const c = init("cursor", src);
  call(src);
  call(src);
  call({ sid: sessionIdFor(c) });
  // 다시 연결하면 새 연결이다
  init("cursor", src);
  call(src);
  call({ sid: sessionIdFor(init("mcpbeat")) });
  call({ ip: "6.6.6.6" }); // 어느 연결인지 모르면 세지 않는다
  const after = conns();
  const diff = Object.fromEntries(Object.keys(after).map((k) => [k, after[k] - (before[k] ?? 0)]).filter(([, n]) => n));
  assert.deepEqual(diff, { "people:PlayMCP": 2, "people:cursor": 2, "bots:mcpbeat": 1 });
  assert.equal(usageSnapshot().last7.peopleSearchConnections - last7, 4);
  assert.ok(!JSON.stringify(usageSnapshot()).includes(c.id));
});

test("사용량 저장: 같은 켜짐은 큰 값, 다시 켜지면 더한다", async () => {
  const { pathToFileURL } = await import("node:url");
  const { join } = await import("node:path");
  const { PACKAGE_ROOT } = await import("../src/store.js");
  const { fromLegacy, mergeRuns, totals } = await import(pathToFileURL(join(PACKAGE_ROOT, ".github", "scripts", "merge-usage.mjs")).href);
  const at = (startedAt: string, n: number) => ({ startedAt, days: { "2026-12-24": { sessions: n, people: { searches: n }, searchApps: { "people:PlayMCP": n }, searchConnections: { "people:PlayMCP": 1 } } } });
  let runs = fromLegacy({ "2026-12-23": { sessions: 9 }, "2026-12-24": { sessions: 6, people: { searches: 6 } } });
  for (const now of [at("A", 10), at("A", 17), at("A", 17), at("B", 2), at("B", 3)]) runs = mergeRuns(runs, now);
  const t = totals(runs);
  assert.deepEqual(t["2026-12-23"], { sessions: 9 });
  assert.deepEqual(t["2026-12-24"], { sessions: 26, people: { searches: 26 }, searchApps: { "people:PlayMCP": 20 }, searchConnections: { "people:PlayMCP": 2 } });
});
