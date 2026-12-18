#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { startHttp } from "./http.js";
import { createServer, DataHolder, VERSION } from "./server.js";
import { configFromEnv, syncAll } from "./sync.js";
import { cachePath, readCache } from "./store.js";
import type { SourceKey } from "./types.js";

const log = (m: string) => process.stderr.write(`[korea-benefits-mcp] ${m}\n`);

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0) return process.argv[i + 1];
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq?.slice(name.length + 3);
}

async function maybeAutoSync() {
  const days = Number(process.env.SUBSIDY_MCP_REFRESH_DAYS ?? "7");
  if (!(days > 0) || process.env.SUBSIDY_MCP_AUTO_SYNC === "0") return;
  const cfg = configFromEnv();
  if (!cfg.gov24Key && !cfg.youthKey && !cfg.scholarshipCsv) return;
  const c = await readCache().catch(() => undefined);
  const oldest = c ? Math.min(...Object.values(c.sources).map((m) => (m && !m.sample ? Date.parse(m.fetchedAt) : 0))) : 0;
  if (Date.now() - oldest < days * 86400_000 && c && Object.keys(c.sources).length) return;
  log("데이터가 없거나 오래되어 백그라운드에서 새로 받습니다");
  syncAll(cfg, log).catch((e) => log(`자동 갱신 실패: ${e.message}`));
}

async function main() {
  const cmd = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "serve";

  if (cmd === "sync") {
    const cfg = configFromEnv();
    cfg.scholarshipCsv = arg("scholarship-csv") ?? cfg.scholarshipCsv;
    const only = arg("only");
    if (only) cfg.only = only.split(",") as SourceKey[];
    const r = await syncAll(cfg, log);
    for (const [s, n] of Object.entries(r.updated)) log(`완료 ${s}: ${n}건`);
    for (const [s, why] of Object.entries(r.skipped)) log(`건너뜀 ${s}: ${why}`);
    for (const [s, e] of Object.entries(r.failed)) log(`실패 ${s}: ${e}`);
    log(`캐시: ${cachePath()}`);
    process.exit(Object.keys(r.failed).length ? 1 : 0);
  }

  if (cmd === "status") {
    const c = await readCache();
    if (!c) {
      console.log(`캐시 없음 (${cachePath()}). 샘플 데이터로 동작합니다.`);
      return;
    }
    console.log(JSON.stringify({ path: cachePath(), generatedAt: c.generatedAt, sources: c.sources }, null, 2));
    return;
  }

  if (cmd === "version") {
    console.log(VERSION);
    return;
  }

  const holder = new DataHolder();
  const httpMode = process.argv.includes("--http") || cmd === "http";
  if (!httpMode) await maybeAutoSync();

  if (httpMode) {
    startHttp(holder, Number(arg("port") ?? process.env.PORT ?? 8787), log);
    return;
  }

  const server = createServer(holder);
  await server.connect(new StdioServerTransport());
  log(`stdio 모드로 실행 중 (v${VERSION})`);
}

main().catch((e) => {
  log(`오류: ${e?.stack ?? e}`);
  process.exit(1);
});
