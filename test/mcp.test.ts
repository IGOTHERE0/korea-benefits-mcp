import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer, DataHolder } from "../src/server.js";
import { buildSampleCache, PACKAGE_ROOT } from "../src/store.js";

async function connect() {
  process.env.SUBSIDY_MCP_DATA_DIR = await mkdtemp(join(tmpdir(), "kbm-"));
  delete process.env.DATA_GO_KR_SERVICE_KEY;
  const server = createServer(new DataHolder(() => buildSampleCache()));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}
const textOf = (r: any) => r.content.map((c: any) => c.text).join("\n");

test("MCP: 도구 목록과 호출", async () => {
  const client = await connect();
  const listed = (await client.listTools()).tools;
  // 카카오 PlayMCP 심사 조건: 표시 값 다섯 개를 모두 넣고, 설명은 1,024자 이내에 서비스 이름을 넣는다
  for (const t of listed) {
    for (const k of ["title", "readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"]) assert.ok(k in (t.annotations ?? {}), `${t.name}: ${k}`);
    assert.ok(t.description!.length <= 1024 && t.description!.includes("Korea Benefits Finder(지원금 찾기)"), t.name);
  }
  const tools = listed.map((t) => t.name).sort();
  assert.deepEqual(tools, ["data_status", "find_benefits", "get_benefit_detail", "search_benefits"]);

  const found = textOf(await client.callTool({ name: "find_benefits", arguments: { age: 25, region: "서울", district: "강남구", employment: ["job_seeker"], median_income_percent: 45, household: ["single_person"], student: "none" } }));
  assert.match(found, /\[정부지원\]\[샘플\] 청년 월세 한시 지원/);
  assert.match(found, /샘플 데이터가 섞여 있습니다/);
  assert.match(found, /최종 자격과 신청 기간은/);

  const search = textOf(await client.callTool({ name: "search_benefits", arguments: { query: "장학금", sources: ["scholarship"], limit: 2 } }));
  assert.match(search, /1~2번째/);

  const detail = textOf(await client.callTool({ name: "get_benefit_detail", arguments: { id: "youth:SAMPLEY0004" } }));
  assert.match(detail, /# 대학생 학자금 이자 지원/);
  assert.match(detail, /학력: 대학생, 대학원생 중 하나/);

  const missing = await client.callTool({ name: "get_benefit_detail", arguments: { id: "gov24:NOPE" } });
  assert.equal(missing.isError, true);

  const bad = await client.callTool({ name: "find_benefits", arguments: { age: -3 } });
  assert.equal(bad.isError, true);

  const place = await client.callTool({ name: "find_benefits", arguments: { region: "어딘가" } });
  assert.equal(place.isError, true);
  assert.match(textOf(place), /시도 이름/);
  assert.equal((await client.callTool({ name: "search_benefits", arguments: { query: "월세", region: "Seoul" } })).isError, undefined);
  assert.equal((await client.callTool({ name: "search_benefits", arguments: { query: "월세", region: "전국" } })).isError, undefined);

  const status = textOf(await client.callTool({ name: "data_status", arguments: {} }));
  assert.match(status, /공공데이터포털 키 없음/);
});

test("HTTP 모드: initialize 와 tools/list", async () => {
  const dir = await mkdtemp(join(tmpdir(), "kbm-"));
  const port = 18000 + Math.floor(Math.random() * 2000);
  const child = spawn(process.execPath, [join(PACKAGE_ROOT, "dist", "src", "cli.js"), "--http", "--port", String(port)], {
    env: { ...process.env, SUBSIDY_MCP_DATA_DIR: dir, DATA_GO_KR_SERVICE_KEY: "", YOUTH_POLICY_API_KEY: "" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  try {
    await new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error("서버가 뜨지 않음")), 10000);
      child.stderr!.on("data", (d) => String(d).includes("HTTP 모드") && (clearTimeout(t), res()));
    });
    const post = (body: unknown) =>
      fetch(`http://localhost:${port}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify(body),
      }).then((r) => r.json() as Promise<any>);
    const init = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } } });
    assert.equal(init.result.serverInfo.name, "korea-benefits-mcp");
    const list = await post({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    assert.equal(list.result.tools.length, 4);
    const call = await post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search_benefits", arguments: { query: "월세" } } });
    assert.match(call.result.content[0].text, /청년 월세/);
    // 실제 MCP 클라이언트는 받은 세션 번호를 다시 보내므로, 도구 호출이 그 연결 종류(여기선 우리 점검)로 세진다
    const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
    const c = new Client({ name: "kbm-check", version: "0" });
    const tr = new StreamableHTTPClientTransport(new URL(`http://localhost:${port}/mcp`));
    await c.connect(tr);
    assert.match(String(tr.sessionId), /^checks-[0-9a-f-]+\.kbm-check$/);
    await c.callTool({ name: "search_benefits", arguments: { query: "장학금" } });
    await c.callTool({ name: "search_benefits", arguments: { query: "월세" } });
    await c.close().catch(() => {});
    const stats = await fetch(`http://localhost:${port}/stats`).then((r) => r.json() as Promise<any>);
    const today = Object.values(stats.days).pop() as any;
    assert.equal(today.checks.searches, 2);
    assert.equal(today.searchApps["checks:kbm-check"], 2);
    assert.equal(today.searchConnections["checks:kbm-check"], 1);
    assert.equal(today.bots.sessions, 1);
    const health = await fetch(`http://localhost:${port}/healthz`).then((r) => r.text());
    assert.equal(health, "ok");
    const privacy = await fetch(`http://localhost:${port}/privacy`);
    assert.equal(privacy.status, 200);
    assert.match(await privacy.text(), /Privacy Policy/);
    const page = await fetch(`http://localhost:${port}/`).then((r) => r.text());
    assert.match(page, /\/mcp<\/code>/);
  } finally {
    child.kill();
  }
});

test("요청 제한", async () => {
  const { rateLimiter, isAnthropicIp } = await import("../src/http.js");
  const allow = rateLimiter(3);
  assert.deepEqual([allow("a"), allow("a"), allow("a"), allow("a"), allow("b")], [true, true, true, false, true]);
  // claude.ai 사용자는 Anthropic 주소를 나눠 쓰므로 더 넉넉하다
  assert.deepEqual(["160.79.104.1", "160.79.111.9", "153.61.216.3", "160.79.112.1", "1.2.3.4"].map(isAnthropicIp), [true, true, true, false, false]);
  assert.ok(Array.from({ length: 30 }, () => allow("160.79.106.11")).every(Boolean));
  assert.equal(allow("160.79.106.11"), false);
});

test("데이터가 없으면 준비 중이라고 답한다", async () => {
  const server = createServer(new DataHolder(async () => ({ version: 1, generatedAt: "", sources: {}, benefits: [] })));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const r = textOf(await client.callTool({ name: "search_benefits", arguments: { query: "월세" } }));
  assert.match(r, /준비하는 중/);
});
