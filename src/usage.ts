/**
 * 익명 사용량. 입력 조건, IP, 결과는 남기지 않고 날짜별 횟수만 센다 (메모리, 최근 30일).
 * - sessions: MCP 연결(initialize) 수. 대화를 새로 열 때마다 하나씩 생긴다
 * - calls: 도구 호출 수 (도구별)
 * - clients: 연결한 프로그램 이름별 연결 수 (예: claude-ai, claude-code)
 * - people / bots / checks: 위 숫자를 "사람이 쓰는 앱", "목록·점검 봇", "우리 점검"으로 나눈 것
 *   people.searches 가 실제 사람이 조건을 넣고 찾은 횟수다
 * - searchApps: 검색을 "종류:앱 이름"별로 나눈 것 (예: "people:PlayMCP"). 앱 이름을 모르면 unknown
 * - searchConnections: 검색을 한 번이라도 한 연결 수, 같은 방식으로 나눈 것. 연결 하나가 사람 한 명은 아니다 (docs/USAGE.md)
 */
import { createHash, randomUUID } from "node:crypto";
import { todayKST } from "./util.js";

/** 사람이 대화하며 쓰는 MCP 앱의 clientInfo.name (소문자, 앞부분 일치) */
const PEOPLE_APPS = [
  "claude-ai", "claude-code", "claude desktop", "cursor", "visual studio code", "vscode", "windsurf", "openai-mcp", "chatgpt",
  "cline", "roo", "continue", "zed", "goose", "lm-studio", "librechat", "raycast", "msty", "5ire", "cherry", "chatwise", "jan",
  "anthropic", // claude.ai 웹·앱은 "Anthropic/ClaudeAI"로 온다 (기호를 빼면 AnthropicClaudeAI)
  "playmcp", // 카카오 PlayMCP AI 채팅 (12-23 확인). 등록 화면의 "playmcp-inspector"는 아래에서 먼저 checks 로 빠진다
];
/** 우리 점검 스크립트가 쓰는 clientInfo.name. 점검할 때는 이 이름으로 연결해야 실제 사용자 수에 섞이지 않는다 */
export const CHECK_CLIENT = "kbm-check";
/** 실제로 무언가를 찾는 도구. data_status 는 상태 확인이라 검색에 넣지 않는다 */
const SEARCH_TOOLS = new Set(["find_benefits", "search_benefits", "get_benefit_detail"]);

export type Kind = "people" | "bots" | "checks";

export function classifyClient(name: string): Kind {
  const n = name.toLowerCase();
  if (n === CHECK_CLIENT || n === "test" || n.includes("inspector")) return "checks";
  return PEOPLE_APPS.some((p) => n.startsWith(p)) ? "people" : "bots";
}

interface Group {
  sessions: number;
  /** 진짜 도구를 조건을 넣고 부른 횟수 */
  searches: number;
  /** 그 밖의 도구 호출 (없는 도구 이름, 빈 조건, data_status) */
  otherCalls: number;
}

interface Day {
  sessions: number;
  /** 웹 화면 검색 수, 그중 그 브라우저의 첫 검색 수(= 새 사용자) */
  webSearches?: number;
  webNewUsers?: number;
  /** 링크의 ?from= 값별 새 사용자 수 (예: 쇼츠 고정 댓글 링크) */
  webFrom?: Record<string, number>;
  /** 웹 검색을 온 곳별로: page(입력 화면, 첫 쪽) / pageMore(다음 쪽) / check(우리 점검) / script(그 밖) */
  webBy?: Record<string, number>;
  /** script 로 센 것의 프로그램 이름@보낸 사이트 */
  webScripts?: Record<string, number>;
  calls: Record<string, number>;
  clients: Record<string, number>;
  people?: Group;
  bots?: Group;
  checks?: Group;
  /** 도구 호출이 어느 연결에서 왔는지 못 맞춘 것 (연결 없이 바로 호출) */
  unmatched?: Group;
  /** 검색 수를 "종류:앱 이름"별로 나눈 것. 합은 네 묶음의 searches 합과 같다 */
  searchApps?: Record<string, number>;
  /** 이날 처음 검색한 연결 수, "종류:앱 이름"별. 연결 하나는 처음 검색한 날에만 세므로 여러 날을 더해도 겹치지 않는다 */
  searchConnections?: Record<string, number>;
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
const group = (d: Day, k: Kind | "unmatched"): Group => (d[k] ??= { sessions: 0, searches: 0, otherCalls: 0 });

/** 어느 앱의 연결인가 */
export interface App {
  kind: Kind;
  name: string;
  /** 연결마다 새로 만드는 무작위 번호 */
  id: string;
}

/** 이미 검색한 것으로 센 연결 번호 (해시). 메모리에만 있고 밖으로 내보내지 않는다. 넘치면 오래된 것부터 지운다 */
const searched = new Set<string>();
const MAX_SEARCHED = 20_000;
function firstSearch(app: App): boolean {
  const k = createHash("sha256").update(salt + app.id).digest("base64url").slice(0, 16);
  if (searched.has(k)) return false;
  if (searched.size >= MAX_SEARCHED) searched.delete(searched.values().next().value!);
  searched.add(k);
  return true;
}

/**
 * 상태 없는 서버라 도구 호출에는 연결 이름이 없다. 그래서 같은 곳(IP+User-Agent)에서
 * 30분 안에 연결한 앱의 종류와 이름을 메모리에만 잠깐 기억한다. 원래 값은 남기지 않고 해시만 쓴다.
 */
const recent = new Map<string, App & { at: number }>();
const REMEMBER_MS = 30 * 60_000;
const salt = Math.random().toString(36);
const keyOf = (src?: { ip?: string; ua?: string }) =>
  src?.ip ? createHash("sha256").update(salt + src.ip + "|" + (src.ua ?? "")).digest("base64url").slice(0, 16) : "";

function remember(k: string, app: App) {
  if (!k) return;
  const now = Date.now();
  recent.set(k, { ...app, at: now });
  if (recent.size > 5000) for (const [x, v] of recent) if (now - v.at > REMEMBER_MS || recent.size > 4000) recent.delete(x);
}
function recall(k: string): App | undefined {
  const v = k ? recent.get(k) : undefined;
  return v && Date.now() - v.at <= REMEMBER_MS ? v : undefined;
}

const hasArgs = (a: unknown) => !!a && typeof a === "object" && Object.values(a).some((v) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length));

const cleanName = (s: unknown) => String(s ?? "").replace(/[^\w.\- ]/g, "").slice(0, 40) || "unknown";

/** 연결할 때 돌려주는 Mcp-Session-Id. 연결 종류와 앱 이름만 담는다 (예: people-3f2a….claude-code). 서버는 이 번호로 상태를 이어 가지 않고, 검색한 연결을 셀 때만 해시로 기억한다 */
export const sessionIdFor = (app: App) => `${app.kind}-${app.id}.${encodeURIComponent(app.name)}`;
const appFromSid = (sid?: string): App | undefined => {
  const m = /^(people|bots|checks)-([^.]*)(?:\.(.*))?$/.exec(sid ?? "");
  // 앱 이름이 없는 번호는 v0.3.10 까지의 연결이다
  return m ? { kind: m[1] as Kind, name: cleanName(m[3]?.replace(/%20/g, " ")), id: m[2] } : undefined;
};

/**
 * JSON-RPC 본문(하나 또는 배열)을 보고 센다. 연결(initialize)이면 그 종류와 앱 이름을 돌려준다.
 * 도구 호출의 종류는 클라이언트가 다시 보내는 Mcp-Session-Id(src.sid)로, 없으면 같은 곳(src.ip+ua)으로 맞춘다
 */
export function recordRpc(body: unknown, src?: { ip?: string; ua?: string; sid?: string }): App | undefined {
  const msgs = Array.isArray(body) ? body : [body];
  const k = keyOf(src);
  let init: App | undefined;
  for (const m of msgs) {
    if (!m || typeof m !== "object") continue;
    const { method, params } = m as { method?: string; params?: any };
    if (method === "initialize") {
      const d = day();
      d.sessions++;
      const name = cleanName(params?.clientInfo?.name);
      bump(d.clients, name);
      const kind = classifyClient(name);
      group(d, kind).sessions++;
      init = { kind, name, id: randomUUID() };
      remember(k, init);
    } else if (method === "tools/call") {
      const d = day();
      const tool = String(params?.name ?? "unknown").replace(/[^\w]/g, "").slice(0, 40) || "unknown";
      bump(d.calls, tool);
      const app = appFromSid(src?.sid) ?? recall(k);
      const kind = app?.kind ?? "unmatched";
      const g = group(d, kind);
      if (SEARCH_TOOLS.has(tool) && hasArgs(params?.arguments)) {
        g.searches++;
        bump((d.searchApps ??= {}), `${kind}:${app?.name ?? "unknown"}`);
        if (app && firstSearch(app)) bump((d.searchConnections ??= {}), `${kind}:${app.name}`);
      } else g.otherCalls++;
    }
  }
  return init;
}

export function usageSnapshot() {
  const sorted = [...days.entries()].sort();
  const last7 = sorted.slice(-7).map(([, d]) => d);
  const sum = (f: (d: Day) => number | undefined) => last7.reduce((s, d) => s + (f(d) ?? 0), 0);
  return {
    startedAt,
    /** 서버가 켜진 뒤 최근 7일 합계. 실제 사람 검색 = 사람 앱 검색 + 입력 화면 첫 쪽 검색 (v0.3.7 전 날짜의 웹 검색은 출처를 몰라 빠진다) */
    last7: {
      peopleSearches: sum((d) => d.people?.searches) + sum((d) => d.webBy?.page),
      mcpPeopleSearches: sum((d) => d.people?.searches),
      webPageSearches: sum((d) => d.webBy?.page),
      webScriptSearches: sum((d) => d.webBy?.script),
      webCheckSearches: sum((d) => d.webBy?.check),
      webSearches: sum((d) => d.webSearches),
      webNewUsers: sum((d) => d.webNewUsers),
      /** 검색을 한 번이라도 한 사람 앱 연결 수 (사람 수가 아니다) */
      peopleSearchConnections: sum((d) => Object.entries(d.searchConnections ?? {}).reduce((s, [k, n]) => s + (k.startsWith("people:") ? n : 0), 0)),
      peopleSessions: sum((d) => d.people?.sessions),
      botSessions: sum((d) => d.bots?.sessions),
      checkSessions: sum((d) => d.checks?.sessions),
      unmatchedSearches: sum((d) => d.unmatched?.searches),
    },
    days: Object.fromEntries(sorted),
  };
}

export interface WebSrc {
  ua?: string;
  /** Origin 또는 Referer 의 호스트 */
  fromHost?: string;
  /** 이 서버의 호스트 */
  host?: string;
  /** 다음 쪽 보기면 0보다 크다 */
  offset?: number;
}
const SCRIPT_UA = /headless|bot|crawl|spider|python|curl|wget|node|undici|axios|go-http|java|okhttp|httpx|aiohttp|postman|insomnia|deno|bun\//i;

/**
 * 웹 검색이 어디서 왔는지 나눈다. 원래 값은 남기지 않는다.
 * - page: 이 서버의 입력 화면을 연 브라우저 (사람)
 * - check: 우리 점검 (?from=kbm…, 또는 화면 없는 브라우저)
 * - script: 그 밖 (다른 사이트·앱·스크립트가 /api/find 를 직접 부름)
 */
export function classifyWeb(from: unknown, src?: WebSrc): "page" | "check" | "script" {
  const ua = src?.ua ?? "";
  if ((typeof from === "string" && from.toLowerCase().startsWith("kbm")) || /headlesschrome/i.test(ua)) return "check";
  const sameSite = !!src?.fromHost && !!src?.host && src.fromHost === src.host;
  return sameSite && /mozilla/i.test(ua) && !SCRIPT_UA.test(ua) ? "page" : "script";
}

/** 웹 화면 검색. first = 이 브라우저에서 처음 찾는 것 (브라우저에 표시만 남기고 서버는 번호를 받지 않는다) */
export function recordWeb(first: boolean, from?: unknown, src?: WebSrc) {
  const d = day();
  d.webSearches = (d.webSearches ?? 0) + 1;
  const kind = classifyWeb(from, src);
  const by = (d.webBy ??= {});
  if (kind === "page" && (src?.offset ?? 0) > 0) bump(by, "pageMore");
  else bump(by, kind);
  if (kind === "script") {
    const agent = (src?.ua ?? "").split(/[\s/(]/)[0].replace(/[^\w.-]/g, "").slice(0, 20) || "none";
    const site = (src?.fromHost ?? "").replace(/[^\w.-]/g, "").slice(0, 40) || "none";
    bump((d.webScripts ??= {}), `${agent}@${site}`);
  }
  if (first) {
    d.webNewUsers = (d.webNewUsers ?? 0) + 1;
    const f = typeof from === "string" ? from.replace(/[^\w-]/g, "").slice(0, 20) : "";
    if (f) bump((d.webFrom ??= {}), f);
  }
}
