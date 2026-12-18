/**
 * 익명 사용량. 입력 조건, IP, 결과는 남기지 않고 날짜별 횟수만 센다 (메모리, 최근 30일).
 * - sessions: MCP 연결(initialize) 수. 대화를 새로 열 때마다 하나씩 생긴다
 * - calls: 도구 호출 수 (도구별)
 * - clients: 연결한 프로그램 이름별 연결 수 (예: claude-ai, claude-code)
 */
import { todayKST } from "./util.js";

interface RefCount {
  visits: number;
  searches: number;
  newUsers: number;
}

interface Day {
  sessions: number;
  /** 웹 화면 검색 수, 그중 그 브라우저의 첫 검색 수(= 새 사용자) */
  webSearches?: number;
  webNewUsers?: number;
  /** 유입 경로(쇼츠 고정 댓글 링크의 utm 값)별 방문·검색·새 사용자 수 */
  refs?: Record<string, RefCount>;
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

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/[^\w.\-]/g, "").slice(0, 30) : "");

/** 유입 경로 이름으로 쓸 수 있게 다듬는다. 영문·숫자·_.- 만 남기고 출처:콘텐츠 꼴로 60자 이하 */
export function cleanRef(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const [a, b] = v.split(":", 2).map(clean);
  return [a, b].filter(Boolean).join(":") || undefined;
}

/** 주소의 utm 값에서 유입 경로 이름을 만든다. 예: ?utm_source=youtube&utm_content=ep01 → youtube:ep01 */
export function refFromQuery(q: URLSearchParams): string | undefined {
  const src = clean(q.get("utm_source"));
  const what = clean(q.get("utm_content") ?? q.get("utm_campaign") ?? q.get("ref"));
  if (!src && !what) return undefined;
  return `${src || "direct"}${what ? ":" + what : ""}`;
}

function refCount(d: Day, ref: string): RefCount {
  d.refs ??= {};
  if (!(ref in d.refs) && Object.keys(d.refs).length >= 50) ref = "other";
  return (d.refs[ref] ??= { visits: 0, searches: 0, newUsers: 0 });
}

/** utm이 붙은 주소로 들어온 화면 방문 (utm 없는 방문은 세지 않는다) */
export function recordVisit(ref: string) {
  refCount(day(), ref).visits++;
}

/** 웹 화면 검색. first = 이 브라우저에서 처음 찾는 것 (브라우저에 표시만 남기고 서버는 번호를 받지 않는다) */
export function recordWeb(first: boolean, ref?: string) {
  const d = day();
  d.webSearches = (d.webSearches ?? 0) + 1;
  if (first) d.webNewUsers = (d.webNewUsers ?? 0) + 1;
  if (ref) {
    const r = refCount(d, ref);
    r.searches++;
    if (first) r.newUsers++;
  }
}
