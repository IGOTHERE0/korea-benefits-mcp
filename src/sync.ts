import type { CacheFile, SourceKey } from "./types.js";
import { syncGov24 } from "./sources/gov24.js";
import { syncYouth } from "./sources/youth.js";
import { loadScholarship } from "./sources/scholarship.js";
import { syncBizinfo } from "./sources/bizinfo.js";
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
  /** 기업마당 공고 키 (공공데이터포털 키, 15157820 활용신청 후) */
  bizinfoKey?: string;
  only?: SourceKey[];
}

export function configFromEnv(): SyncConfig {
  return {
    gov24Key: process.env.DATA_GO_KR_SERVICE_KEY || process.env.GOV24_SERVICE_KEY || undefined,
    youthKey: process.env.YOUTH_POLICY_API_KEY || undefined,
    scholarshipCsv: process.env.SCHOLARSHIP_CSV || undefined,
    // 활용신청 전에는 같은 키로 불러도 실패만 하므로 BIZINFO_ENABLED=1 일 때만 공공데이터포털 키를 같이 쓴다
    bizinfoKey:
      process.env.BIZINFO_SERVICE_KEY ||
      (process.env.BIZINFO_ENABLED === "1" ? process.env.DATA_GO_KR_SERVICE_KEY || process.env.GOV24_SERVICE_KEY : undefined) ||
      undefined,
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
    ["bizinfo", cfg.bizinfoKey, "BIZINFO_ENABLED=1 또는 BIZINFO_SERVICE_KEY 없음", () => syncBizinfo(cfg.bizinfoKey!, log)],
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
  const results = await Promise.allSettled(
    active.map(async ([src, , , run]) => {
      log(`${src} 받는 중…`);
      const items = await run();
      if (!items.length) throw new Error("받은 항목이 0개라 기존 데이터를 유지합니다");
      return items;
    }),
  );
  for (let k = 0; k < active.length; k++) {
    const src = active[k][0];
    const r = results[k];
    if (r.status === "rejected") {
      report.failed[src] = (r.reason as Error).message;
      log(`${src} 실패: ${(r.reason as Error).message}`);
      continue;
    }
    cache = replaceSource(cache, src, r.value, {
      fetchedAt: new Date().toISOString(),
      sample: false,
      origin: src === "scholarship" ? "csv" : "api",
      dataDate: src === "scholarship" ? dateFromName(cfg.scholarshipCsv!) : undefined,
    });
    report.updated[src] = r.value.length;
    log(`${src}: ${r.value.length}건 저장`);
  }
  if (Object.keys(report.updated).length) await writeCache(cache!);
  report.cache = cache;
  return report;
}
