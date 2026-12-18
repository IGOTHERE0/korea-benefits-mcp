/**
 * 익명 사용량. 입력 조건, IP, 결과는 남기지 않고 날짜별 횟수만 센다 (메모리, 최근 30일).
 * - sessions: MCP 연결(initialize) 수. 대화를 새로 열 때마다 하나씩 생긴다
 * - calls: 도구 호출 수 (도구별)
 * - clients: 연결한 프로그램 이름별 연결 수 (예: claude-ai, claude-code)
 */
import { todayKST } from "./util.js";

interface Day {
  sessions: number;
  /** 웹 화면 검색 수, 그중 그 브라우저의 첫 검색 수(= 새 사용자) */
  webSearches?: number;
  webNewUsers?: number;
  /** 링크의 ?from= 값별 새 사용자 수 (예: 쇼츠 고정 댓글 링크) */
  webFrom?: Record<string, number>;
  calls: Record<string, number>;
  clients: Record<string, number>;
}

const days = new Map<string, Day>();
export const startedAt = new Date().toISOString();

function day(): Day {
  const k = todayKST();
  let d = days.get(k);
  if (!d) {
    d = { sessions: 0, calls: {}, clients: {} };
    days.set(k, d);
    for (const old of [...days.keys()].sort().slice(0, Math.max(0, days.size - 30))) days.delete(old);
  }
  return d;
}

const bump = (o: Record<string, number>, k: string) => {
  if (Object.keys(o).length >= 50 && !(k in o)) k = "other";
  o[k] = (o[k] ?? 0) + 1;
};

/** JSON-RPC 본문(하나 또는 배열)을 보고 센다 */
export function recordRpc(body: unknown) {
  const msgs = Array.isArray(body) ? body : [body];
  for (const m of msgs) {
    if (!m || typeof m !== "object") continue;
    const { method, params } = m as { method?: string; params?: any };
    if (method === "initialize") {
      const d = day();
      d.sessions++;
      const name = String(params?.clientInfo?.name ?? "unknown").replace(/[^\w.\- ]/g, "").slice(0, 40) || "unknown";
      bump(d.clients, name);
    } else if (method === "tools/call") {
      const tool = String(params?.name ?? "unknown").replace(/[^\w]/g, "").slice(0, 40) || "unknown";
      bump(day().calls, tool);
    }
  }
}

export function usageSnapshot() {
  return { startedAt, days: Object.fromEntries([...days.entries()].sort()) };
}

/** 웹 화면 검색. first = 이 브라우저에서 처음 찾는 것 (브라우저에 표시만 남기고 서버는 번호를 받지 않는다) */
export function recordWeb(first: boolean, from?: unknown) {
  const d = day();
  d.webSearches = (d.webSearches ?? 0) + 1;
  if (first) {
    d.webNewUsers = (d.webNewUsers ?? 0) + 1;
    const f = typeof from === "string" ? from.replace(/[^\w-]/g, "").slice(0, 20) : "";
    if (f) bump((d.webFrom ??= {}), f);
  }
}
