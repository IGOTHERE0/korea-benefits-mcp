import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { PACKAGE_ROOT, replaceSource } from "../src/store.js";
import { extractBizinfo, normalizeBizinfo } from "../src/sources/bizinfo.js";
import { dailyDigest } from "../src/digest.js";
import { findForProfile } from "../src/engine.js";
import type { CacheFile } from "../src/types.js";

const fixture = async () => JSON.parse(await readFile(join(PACKAGE_ROOT, "test", "fixtures", "bizinfo_page.json"), "utf8"));

test("bizinfo: 원문 값을 그대로 담고 기간·지역·등록일을 읽는다", async () => {
  const { items, total } = extractBizinfo(await fixture());
  assert.equal(total, 4);
  const [a, b, c] = items.map(normalizeBizinfo);
  assert.equal(a.id, "bizinfo:PBLN_TEST0001");
  assert.equal(a.title, "[서울] 2027년 마포구 소상공인 경영개선 지원사업 참여자 모집");
  assert.equal(a.applyPeriodText, "20261218 ~ 20270115");
  assert.equal(a.applyStart, "2026-12-18");
  assert.equal(a.applyEnd, "2027-01-15");
  assert.equal(a.registeredAt, "2026-12-18");
  assert.deepEqual(a.region.sido, ["서울특별시"]);
  assert.deepEqual(a.region.sigungu, ["마포구"]);
  assert.equal(a.region.scope, "local");
  assert.ok(a.url!.startsWith("https://www.bizinfo.go.kr/"));
  assert.equal(a.summary, "점포 환경 개선 비용 일부 지원");
  assert.equal(a.eligibility.businessOnly, true);
  assert.equal(b.region.scope, "national");
  assert.equal(c.alwaysOpen, true);
});

test("bizinfo: 활용신청 전 오류는 이유를 알려 준다", () => {
  const err = { OpenAPI_ServiceResponse: { cmmMsgHeader: { errMsg: "SERVICE_KEY_IS_NOT_REGISTERED_ERROR", returnAuthMsg: "등록되지 않은 서비스키", returnReasonCode: "30" } } };
  assert.throws(() => extractBizinfo(err), /활용신청/);
});

test("bizinfo: 사업자가 아니면 결과에 나오지 않고, 새 공고 기간으로 거를 수 있다", async () => {
  const all = extractBizinfo(await fixture()).items.map(normalizeBizinfo);
  assert.equal(findForProfile(all, { sido: "서울" }, { today: "2026-12-18" }).length, 0);
  const r = findForProfile(all, { sido: "서울", sigungu: "마포구", business: "operating" }, { today: "2026-12-18", registeredSince: "2026-12-18" });
  assert.deepEqual(r.map((x) => x.benefit.sourceId), ["PBLN_TEST0001"]);
});

function cacheWith(items: ReturnType<typeof normalizeBizinfo>[], fetchedAt: string, sample = false): CacheFile {
  return replaceSource(undefined, "bizinfo", items, { fetchedAt, sample, origin: "api" });
}

test("daily_digest: 자료가 없거나 오래되거나 지역이 없으면 BLOCKED", async () => {
  const empty: CacheFile = { version: 1, generatedAt: "", sources: {}, benefits: [] };
  assert.match(dailyDigest(empty, { sido: "서울" }), /^BLOCKED: 기업마당 공고 자료가 아직 없습니다/);
  const items = extractBizinfo(await fixture()).items.map(normalizeBizinfo);
  const now = new Date("2026-12-18T00:00:00Z");
  assert.match(dailyDigest(cacheWith(items, "2026-12-15T00:00:00Z"), { sido: "서울" }, { now }), /^BLOCKED: 기업마당 자료가 오래되었습니다/);
  assert.match(dailyDigest(cacheWith(items, "2026-12-17T23:00:00Z", true), { sido: "서울" }, { now }), /^BLOCKED: 기업마당 자료가 샘플/);
  assert.match(dailyDigest(cacheWith(items, "2026-12-17T23:00:00Z"), {}, { now }), /^BLOCKED: 사업장 지역/);
});

test("daily_digest: 원문 제목·기간, 출처 링크, Needs human, 제외 이유를 쓴다", async () => {
  const items = extractBizinfo(await fixture()).items.map(normalizeBizinfo);
  const out = dailyDigest(cacheWith(items, "2026-12-17T23:00:00Z"), { sido: "서울", sigungu: "마포구", business: "operating" }, { now: new Date("2026-12-18T00:00:00Z") });
  assert.match(out, /2027년 마포구 소상공인 경영개선 지원사업 참여자 모집\n/);
  assert.match(out, /신청기간: 20261218 ~ 20270115 \(D-28\)/);
  assert.match(out, /출처: https:\/\/www\.bizinfo\.go\.kr\/.*PBLN_TEST0001/);
  // 중소기업 대상 공고는 사람이 확인하도록 표시
  assert.match(out, /2027년 수출바우처 참여기업 모집  \[Needs human\]/);
  // 부산 공고는 다른 지역으로, 1월 공고는 새 공고가 아니라서 빠진다
  assert.doesNotMatch(out, /부산 전통시장/);
  assert.doesNotMatch(out, /정책자금/);
  assert.match(out, /새로 올라온 공고 3건 중 2건/);
  assert.match(out, /제외: 1건 \(다른 지역 1\)/);
  // 마감이 빠른 것이 먼저
  assert.ok(out.indexOf("수출바우처") < out.indexOf("마포구 소상공인"));
});

test("sync: BIZINFO_ENABLED=1 이면 공공데이터포털 키로 기업마당 공고를 여러 쪽 받는다", async () => {
  const items = (await fixture()).response.body.items.item;
  const seen: string[] = [];
  const srv = createServer((req, res) => {
    const u = new URL(req.url!, "http://x");
    seen.push(u.searchParams.get("serviceKey")!);
    const page = Number(u.searchParams.get("pageNo"));
    const per = Number(u.searchParams.get("numOfRows"));
    assert.equal(per, 100);
    // 쪽마다 100건인 척하려고 같은 4건을 id만 바꿔 25번 반복
    const rows = page <= 2 ? Array.from({ length: page === 1 ? 100 : 30 }, (_, i) => ({ ...items[i % 4], pblancId: `P${page}_${i}` })) : [];
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ response: { header: { resultCode: "00" }, body: { totalCount: 130, items: { item: rows } } } }));
  });
  await new Promise<void>((r) => srv.listen(0, r));
  const port = (srv.address() as any).port;
  const dir = await mkdtemp(join(tmpdir(), "kbm-biz-"));
  const code = await new Promise<number>((resolve) => {
    const child = spawn(process.execPath, [join(PACKAGE_ROOT, "dist", "src", "cli.js"), "sync", "--only", "bizinfo"], {
      env: { ...process.env, SUBSIDY_MCP_DATA_DIR: dir, BIZINFO_URL: `http://localhost:${port}/biz`, BIZINFO_ENABLED: "1", DATA_GO_KR_SERVICE_KEY: "k%2B1" },
      stdio: "ignore",
    });
    child.on("exit", (c) => resolve(c ?? -1));
  });
  srv.close();
  assert.equal(code, 0);
  assert.equal(seen[0], "k+1");
  const cache = JSON.parse(await readFile(join(dir, "benefits.json"), "utf8"));
  assert.equal(cache.sources.bizinfo.count, 130);
});
