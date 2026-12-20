import type { CacheFile, SourceKey } from "./types.js";
import { syncGov24 } from "./sources/gov24.js";
import { syncYouth } from "./sources/youth.js";
import { loadScholarship } from "./sources/scholarship.js";
import { readCache, replaceSource, writeCache } from "./store.js";

/** "학자금지원정보대학생_20261110.csv" → "2026-11-10" */
export function dateFromName(p: string): string | undefined {
  const m = p.split(/[\\/]/).pop()?.match(/(20\d{2})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}

export interface SyncConfig {
  gov24Key?: string;
  youthKey?: string;
  scholarshipCsv?: string;
  only?: SourceKey[];
}

export function configFromEnv(): SyncConfig {
  return {
    gov24Key: process.env.DATA_GO_KR_SERVICE_KEY || process.env.GOV24_SERVICE_KEY || undefined,
    youthKey: process.env.YOUTH_POLICY_API_KEY || undefined,
    scholarshipCsv: process.env.SCHOLARSHIP_CSV || undefined,
  };
}

export interface SyncReport {
  updated: Partial<Record<SourceKey, number>>;
  skipped: Partial<Record<SourceKey, string>>;
  failed: Partial<Record<SourceKey, string>>;
  cache: CacheFile | undefined;
}

/** 키가 있는 출처만 받아서 캐시에 합친다. 한 출처가 실패해도 나머지는 저장한다 */
export async function syncAll(cfg: SyncConfig, log: (m: string) => void = () => {}): Promise<SyncReport> {
  const want = (s: SourceKey) => !cfg.only?.length || cfg.only.includes(s);
  let cache = await readCache();
  const report: SyncReport = { updated: {}, skipped: {}, failed: {}, cache };
  const jobs: Array<[SourceKey, string | undefined, string, () => Promise<any>]> = [
    ["gov24", cfg.gov24Key, "DATA_GO_KR_SERVICE_KEY 없음", () => syncGov24(cfg.gov24Key!, log)],
    ["youth", cfg.youthKey, "YOUTH_POLICY_API_KEY 없음", () => syncYouth(cfg.youthKey!, log)],
    ["scholarship", cfg.scholarshipCsv, "SCHOLARSHIP_CSV 없음", () => loadScholarship(cfg.scholarshipCsv!)],
  ];
  // 출처들을 동시에 받고, 캐시에는 차례로 합친다
  const active = jobs.filter(([src, cred, why]) => {
    if (!want(src)) return false;
    if (!cred) {
      report.skipped[src] = why;
      return false;
    }
    return true;
  });
  // 받는 대로 바로 저장한다. 한 출처가 0건 재시도로 늦어져도 나머지는 먼저 쓸 수 있게
  let chain: Promise<void> = Promise.resolve();
  const save = (src: SourceKey, items: any[]) =>
    (chain = chain.then(async () => {
      cache = replaceSource(cache, src, items, {
        fetchedAt: new Date().toISOString(),
        sample: false,
        origin: src === "scholarship" ? "csv" : "api",
        dataDate: src === "scholarship" ? dateFromName(cfg.scholarshipCsv!) : undefined,
      });
      await writeCache(cache!);
      report.updated[src] = items.length;
      log(`${src}: ${items.length}건 저장`);
    }));
  await Promise.all(
    active.map(async ([src, , , run]) => {
      try {
        log(`${src} 받는 중…`);
        // 공공 API가 가끔 200 응답에 0건을 돌려준다. 조금 기다렸다 몇 번 더 받아 본다
        const tries = Math.max(0, Number(process.env.SUBSIDY_MCP_EMPTY_RETRIES ?? "2"));
        const waitMs = Math.max(0, Number(process.env.SUBSIDY_MCP_EMPTY_RETRY_MS ?? "60000"));
        for (let i = 0; ; i++) {
          const items = await run();
          if (items.length) return await save(src, items);
          if (i >= tries) throw new Error("받은 항목이 0개라 기존 데이터를 유지합니다");
          log(`${src}: 0건이라 ${Math.round(waitMs / 1000)}초 뒤 다시 받음 (${i + 1}/${tries})`);
          await new Promise((r) => setTimeout(r, waitMs));
        }
      } catch (e) {
        report.failed[src] = (e as Error).message;
        log(`${src} 실패: ${(e as Error).message}`);
      }
    }),
  );
  await chain;
  report.cache = cache;
  return report;
}
