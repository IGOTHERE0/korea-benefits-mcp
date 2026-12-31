import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Benefit, CacheFile, SourceKey, SourceMeta } from "./types.js";
import { normalizeGov24 } from "./sources/gov24.js";
import { normalizeYouth } from "./sources/youth.js";
import { parseScholarshipCsv } from "./sources/scholarship.js";
import { applyCorrection } from "./corrections.js";
import { str } from "./util.js";

export const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const SAMPLE_DIR = join(PACKAGE_ROOT, "sample");

export function dataDir(): string {
  return process.env.SUBSIDY_MCP_DATA_DIR || join(homedir(), ".korea-benefits-mcp");
}
export function cachePath(): string {
  return join(dataDir(), "benefits.json");
}

export async function readCache(path = cachePath()): Promise<CacheFile | undefined> {
  if (!existsSync(path)) return undefined;
  const c = JSON.parse(await readFile(path, "utf8")) as CacheFile;
  return c.version === 1 ? c : undefined;
}

export async function writeCache(c: CacheFile, path = cachePath()): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  await writeFile(tmp, JSON.stringify(c));
  await rename(tmp, path);
}

/** 한 출처의 항목만 바꿔 끼운다 */
export function replaceSource(c: CacheFile | undefined, source: SourceKey, items: Benefit[], meta: Omit<SourceMeta, "count">): CacheFile {
  const base: CacheFile = c ?? { version: 1, generatedAt: new Date().toISOString(), sources: {}, benefits: [] };
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    sources: { ...base.sources, [source]: { ...meta, count: items.length } },
    benefits: base.benefits.filter((b) => b.source !== source).concat(items.map(applyCorrection)),
  };
}

/** 저장소에 들어 있는 원자료 모양 샘플로 캐시를 만든다 (실제 데이터 아님) */
export async function buildSampleCache(dir = SAMPLE_DIR): Promise<CacheFile> {
  const now = new Date().toISOString();
  const list = JSON.parse(await readFile(join(dir, "gov24_serviceList.json"), "utf8")).data as Record<string, unknown>[];
  const conds = JSON.parse(await readFile(join(dir, "gov24_supportConditions.json"), "utf8")).data as Record<string, unknown>[];
  const condMap = new Map(conds.map((c) => [str(c["서비스ID"]), c]));
  const gov = list.map((s) => normalizeGov24(s, condMap.get(str(s["서비스ID"]))));
  const youthRaw = JSON.parse(await readFile(join(dir, "youth_getPlcy.json"), "utf8"));
  const youthList = youthRaw.result.youthPolicyList as Record<string, unknown>[];
  const youth = youthList.map((p) => normalizeYouth(p));
  const sch = parseScholarshipCsv(await readFile(join(dir, "scholarship.csv")));
  const mark = (b: Benefit) => ({ ...b, sample: true });
  let c = replaceSource(undefined, "gov24", gov.map(mark), { fetchedAt: now, sample: true, origin: "sample" });
  c = replaceSource(c, "youth", youth.map(mark), { fetchedAt: now, sample: true, origin: "sample" });
  c = replaceSource(c, "scholarship", sch.map(mark), { fetchedAt: now, sample: true, origin: "sample" });
  return c;
}

/** 실제 캐시가 있으면 그것을, 없는 출처는 샘플로 채운다 */
export async function loadData(): Promise<CacheFile> {
  const real = await readCache();
  const useSample = process.env.SUBSIDY_MCP_SAMPLE !== "0";
  if (real && (Object.keys(real.sources).length === 3 || !useSample)) return real;
  if (!useSample) return real ?? { version: 1, generatedAt: new Date().toISOString(), sources: {}, benefits: [] };
  const sample = await buildSampleCache();
  if (!real) return sample;
  let c = real;
  for (const s of ["gov24", "youth", "scholarship"] as SourceKey[]) {
    if (!real.sources[s]) c = replaceSource(c, s, sample.benefits.filter((b) => b.source === s), sample.sources[s]!);
  }
  return c;
}
