import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { PACKAGE_ROOT } from "../src/store.js";
import { isTestService, syncGov24 } from "../src/sources/gov24.js";

/** 가짜 정부24·온통청년 서버로 sync 명령 전체(쪽 넘기기, 키 처리, 캐시 저장)를 확인한다 */
test("sync: 여러 쪽을 받아 캐시에 저장하고 키를 디코딩한다", async () => {
  const list = JSON.parse(await readFile(join(PACKAGE_ROOT, "sample", "gov24_serviceList.json"), "utf8")).data;
  const conds = JSON.parse(await readFile(join(PACKAGE_ROOT, "sample", "gov24_supportConditions.json"), "utf8")).data;
  const youth = JSON.parse(await readFile(join(PACKAGE_ROOT, "sample", "youth_getPlcy.json"), "utf8")).result.youthPolicyList;
  const seenKeys = new Set<string>();
  const srv = createServer((req, res) => {
    const u = new URL(req.url!, "http://x");
    const send = (o: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(o));
    if (u.pathname.startsWith("/gov24/")) {
      seenKeys.add(u.searchParams.get("serviceKey")!);
      const page = Number(u.searchParams.get("page"));
      const per = 5; // 서버가 perPage 를 5로 제한한다고 가정
      const rows = u.pathname.endsWith("serviceList") ? list : conds;
      return send({ page, perPage: per, totalCount: rows.length, data: rows.slice((page - 1) * per, page * per) });
    }
    if (u.pathname === "/youth") {
      seenKeys.add(u.searchParams.get("apiKeyNm")!);
      const page = Number(u.searchParams.get("pageNum"));
      const per = 3;
      return send({ resultCode: 200, result: { pagging: { totCount: youth.length }, youthPolicyList: youth.slice((page - 1) * per, page * per) } });
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => srv.listen(0, r));
  const port = (srv.address() as any).port;
  const dir = await mkdtemp(join(tmpdir(), "kbm-sync-"));
  const code = await new Promise<number>((resolve) => {
    const child = spawn(process.execPath, [join(PACKAGE_ROOT, "dist", "src", "cli.js"), "sync", "--scholarship-csv", join(PACKAGE_ROOT, "sample", "scholarship.csv")], {
      env: {
        ...process.env,
        SUBSIDY_MCP_DATA_DIR: dir,
        GOV24_BASE_URL: `http://localhost:${port}/gov24`,
        YOUTH_API_URL: `http://localhost:${port}/youth`,
        DATA_GO_KR_SERVICE_KEY: "abc%2Bdef%3D%3D",
        YOUTH_POLICY_API_KEY: "youthkey",
      },
      stdio: "ignore",
    });
    child.on("exit", (c) => resolve(c ?? -1));
  });
  srv.close();
  assert.equal(code, 0);
  assert.ok(seenKeys.has("abc+def=="), "Encoding 키를 디코딩해서 보내야 함");
  const cache = JSON.parse(await readFile(join(dir, "benefits.json"), "utf8"));
  assert.equal(cache.sources.gov24.count, 12);
  assert.equal(cache.sources.youth.count, 8);
  assert.equal(cache.sources.scholarship.count, 6);
  assert.equal(cache.sources.gov24.sample, false);
  const rent = cache.benefits.find((b: any) => b.id === "gov24:SAMPLE000001");
  assert.equal(rent.eligibility.maxAge, 34, "조건 표가 목록과 합쳐져야 함");
});

/** 정부24가 처음에 0건을 돌려줘도 다시 받아서 저장한다 */
test("sync: 0건 응답이면 잠시 뒤 다시 받는다", async () => {
  const list = JSON.parse(await readFile(join(PACKAGE_ROOT, "sample", "gov24_serviceList.json"), "utf8")).data;
  const conds = JSON.parse(await readFile(join(PACKAGE_ROOT, "sample", "gov24_supportConditions.json"), "utf8")).data;
  let listCalls = 0;
  const srv = createServer((req, res) => {
    const u = new URL(req.url!, "http://x");
    const send = (o: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(o));
    if (u.pathname.endsWith("serviceList") && ++listCalls === 1) return send({ page: 1, perPage: 500, totalCount: 0, data: [] });
    const rows = u.pathname.endsWith("serviceList") ? list : conds;
    return send({ page: 1, perPage: 500, totalCount: rows.length, data: rows });
  });
  await new Promise<void>((r) => srv.listen(0, r));
  const port = (srv.address() as any).port;
  const dir = await mkdtemp(join(tmpdir(), "kbm-sync-empty-"));
  const code = await new Promise<number>((resolve) => {
    const child = spawn(process.execPath, [join(PACKAGE_ROOT, "dist", "src", "cli.js"), "sync"], {
      env: {
        ...process.env,
        SUBSIDY_MCP_DATA_DIR: dir,
        GOV24_BASE_URL: `http://localhost:${port}/gov24`,
        DATA_GO_KR_SERVICE_KEY: "k",
        YOUTH_POLICY_API_KEY: "",
        SCHOLARSHIP_CSV: "",
        SUBSIDY_MCP_EMPTY_RETRY_MS: "10",
      },
      stdio: "ignore",
    });
    child.on("exit", (c) => resolve(c ?? -1));
  });
  srv.close();
  assert.equal(code, 0);
  assert.ok(listCalls >= 2, "0건 뒤에 다시 불러야 함");
  const cache = JSON.parse(await readFile(join(dir, "benefits.json"), "utf8"));
  assert.equal(cache.sources.gov24.count, list.length);
});

const svc = (id: string, name: string, support: string) => ({ 서비스ID: id, 서비스명: name, 지원내용: support });

test("시험용 글만 거르고 이름에 테스트가 든 진짜 지원금은 남긴다", () => {
  // 정부24 원문 (2026-12-29 확인)
  assert.ok(isTestService(svc("174100000034", "온라인 신청 시연 테스트(운영)1", "신청 테스트 입니다.test \r\n{{7*7}}")));
  assert.ok(isTestService(svc("174100000034", "이름이 바뀐 글", "")), "확인한 글은 내용이 바뀌어도 거른다");
  assert.ok(isTestService(svc("999", "온라인 신청 테스트", "테스트입니다")));
  assert.ok(!isTestService(svc("1", "청년정책 아이디어 콘테스트 추진", "상금 100만원")));
  assert.ok(!isTestService(svc("2", "중소기업 제품 테스트 비용 지원", "테스트 비용의 50%를 지원합니다")));
  assert.ok(!isTestService(svc("3", "임시 예방접종 지원", "예방접종 실시")));
});

test("syncGov24: 받은 목록에서 시험용 글이 빠진다", async () => {
  const rows = [svc("174100000034", "온라인 신청 시연 테스트(운영)1", "신청 테스트 입니다."), svc("2", "제품 테스트 비용 지원", "비용의 50% 지원")];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: any) => {
    const data = String(u).includes("serviceList") ? rows : [];
    return new Response(JSON.stringify({ totalCount: data.length, data }), { headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    assert.deepEqual((await syncGov24("k")).map((b) => b.id), ["gov24:2"]);
  } finally {
    globalThis.fetch = orig;
  }
});
