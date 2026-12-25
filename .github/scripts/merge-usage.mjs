/**
 * 서버 /stats 를 stats 브랜치 기록에 합친다. 사용: node merge-usage.mjs <runs.json> <usage.json> <now.json> [legacy.json]
 * 서버 숫자는 메모리에만 있어 다시 켜지면 0부터 센다. 그래서 켜진 시각(startedAt)별로 따로 두고,
 * 같은 켜짐 안에서는 큰 값(누적이므로 최신 값), 켜짐끼리는 합을 쓴다.
 * - runs.json: { 날짜: { 켜진 시각 또는 "legacy": 그날 숫자 } }
 * - usage.json: runs.json 을 날짜별로 더한 결과
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** 숫자는 f 로, 안쪽 묶음은 같은 방식으로 합친다 */
function combine(a, b, f) {
  const o = { ...a };
  for (const [k, v] of Object.entries(b ?? {})) {
    if (v && typeof v === "object") o[k] = combine(o[k] ?? {}, v, f);
    else if (typeof v === "number") o[k] = f(o[k] ?? 0, v);
  }
  return o;
}

export function mergeRuns(runs, now) {
  const out = structuredClone(runs);
  for (const [d, v] of Object.entries(now.days)) {
    out[d] ??= {};
    out[d][now.startedAt] = combine(out[d][now.startedAt] ?? {}, v, Math.max);
  }
  return out;
}

export function totals(runs) {
  return Object.fromEntries(
    Object.keys(runs).sort().map((d) => [d, Object.values(runs[d]).reduce((s, x) => combine(s, x, (p, q) => p + q), {})]),
  );
}

export const fromLegacy = (usage) => Object.fromEntries(Object.entries(usage).map(([d, v]) => [d, { legacy: v }]));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [runsPath, usagePath, nowPath, legacyPath] = process.argv.slice(2);
  const read = (p) => JSON.parse(readFileSync(p, "utf8"));
  const now = read(nowPath);
  if (!now.startedAt || !now.days) throw new Error("/stats 응답에 startedAt 또는 days 가 없음");
  const before = existsSync(runsPath) ? read(runsPath) : fromLegacy(legacyPath ? read(legacyPath) : {});
  const runs = mergeRuns(before, now);
  const usage = totals(runs);
  writeFileSync(runsPath, JSON.stringify(runs, null, 1) + "\n");
  writeFileSync(usagePath, JSON.stringify(usage, null, 1) + "\n");
  for (const [d, x] of Object.entries(usage).slice(-7))
    console.log(d, "켜짐", Object.keys(runs[d]).length, "사람 검색", (x.people?.searches ?? 0) + (x.webBy?.page ?? 0), "(MCP", x.people?.searches ?? 0, "+ 입력 화면", x.webBy?.page ?? 0, ") 봇 연결", x.bots?.sessions ?? "-", "점검 검색", x.checks?.searches ?? "-", "못 맞춤", x.unmatched?.searches ?? "-", "앱별", JSON.stringify(x.searchApps ?? {}), "검색한 연결", JSON.stringify(x.searchConnections ?? {}));
}
