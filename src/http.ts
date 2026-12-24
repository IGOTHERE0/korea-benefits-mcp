import { createServer as createHttpServer, IncomingMessage, ServerResponse } from "node:http";
import { recordRpc, recordWeb, sessionIdFor, usageSnapshot } from "./usage.js";
import { WEB_SCRIPT, WEB_STYLE, webFind, webForm } from "./web.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer, DataHolder, VERSION } from "./server.js";
import { configFromEnv, syncAll } from "./sync.js";
import { readCache } from "./store.js";
import { SOURCE_LABEL } from "./types.js";
import { warmRank } from "./rank.js";
import { PRIVACY_HTML, SUPPORT_URL } from "./privacy.js";

type Log = (m: string) => void;

/** 서버 모드: 정해 둔 간격마다 키가 있는 출처를 새로 받는다 */
export function startScheduler(log: Log, onUpdated?: () => Promise<void>) {
  const hours = Number(process.env.SUBSIDY_MCP_SYNC_INTERVAL_HOURS ?? "24");
  if (!(hours > 0)) return;
  let running = false;
  let missing = false;
  const check = async () => {
    if (running) return;
    const cfg = configFromEnv();
    if (!cfg.gov24Key && !cfg.youthKey && !cfg.scholarshipCsv) return;
    const c = await readCache().catch(() => undefined);
    const want = [cfg.gov24Key && "gov24", cfg.youthKey && "youth", cfg.scholarshipCsv && "scholarship"].filter(Boolean) as string[];
    const meta = (s: string) => c?.sources[s as keyof typeof c.sources];
    // 한 출처라도 비어 있으면 다음 확인을 짧은 간격으로 당긴다 (재시작 직후 받기에 실패한 경우)
    missing = want.some((s) => !meta(s) || meta(s)!.sample);
    const stale = want.some((s) => {
      const m = meta(s);
      return !m || m.sample || Date.now() - Date.parse(m.fetchedAt) > hours * 3600_000;
    });
    if (!stale) return;
    running = true;
    log("데이터 갱신 시작");
    try {
      const r = await syncAll(cfg, log);
      log(`데이터 갱신 끝: ${JSON.stringify(r.updated)}${Object.keys(r.failed).length ? ` 실패 ${JSON.stringify(r.failed)}` : ""}`);
      await onUpdated?.();
    } catch (e) {
      log(`데이터 갱신 실패: ${(e as Error).message}`);
    } finally {
      running = false;
    }
  };
  // 평소에는 1시간마다, 빠진 출처가 있으면 10분마다 확인한다
  const retryMin = Math.max(1, Number(process.env.SUBSIDY_MCP_MISSING_RETRY_MINUTES ?? "10"));
  const loop = async () => {
    await check().catch(() => {});
    const t = setTimeout(loop, (missing ? retryMin : 60) * 60 * 1000);
    t.unref();
  };
  loop();
}

/**
 * Render 무료 서버는 15분 동안 밖에서 온 요청이 없으면 잠든다. GitHub 예약 실행은 몇 시간씩 밀리므로
 * 서버가 자기 공개 주소를 10분마다 불러 깨어 있는다. RENDER_EXTERNAL_URL 은 Render 가 넣어 준다
 */
export function startSelfPing(log: Log) {
  const base = process.env.RENDER_EXTERNAL_URL;
  if (!base) return;
  const t = setInterval(() => {
    fetch(`${base}/healthz`, { signal: AbortSignal.timeout(30_000) }).catch((e) => log(`깨우기 실패: ${(e as Error).name}`));
  }, 10 * 60_000);
  t.unref();
}

/** claude.ai 커넥터는 모든 사용자가 Anthropic 주소로 온다 (platform.claude.com/docs/en/api/ip-addresses: 160.79.104.0/21, 153.61.208.0/20) */
export function isAnthropicIp(ip: string): boolean {
  const [a, b, c] = ip.replace(/^::ffff:/, "").split(".").map(Number);
  return (a === 160 && b === 79 && c >= 104 && c <= 111) || (a === 153 && b === 61 && c >= 208 && c <= 223);
}
/** 여러 사용자가 한 주소를 나눠 쓰는 곳은 제한을 이만큼 늘린다 */
const SHARED_IP_FACTOR = 10;

/** IP별 분당 요청 수 제한 */
export function rateLimiter(perMinute: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  const t = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, 60_000);
  t.unref();
  return (ip: string): boolean => {
    const now = Date.now();
    const h = hits.get(ip);
    if (!h || h.reset < now) {
      hits.set(ip, { n: 1, reset: now + 60_000 });
      return true;
    }
    h.n++;
    return h.n <= perMinute * (isAnthropicIp(ip) ? SHARED_IP_FACTOR : 1);
  };
}

function clientIp(req: IncomingMessage): string {
  if (process.env.TRUST_PROXY === "1") {
    const f = String(req.headers["fly-client-ip"] ?? req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
    if (f) return f;
  }
  return req.socket.remoteAddress ?? "unknown";
}

/** 사용량에서 연결과 도구 호출을 잇는 데만 쓰는 원래 주소 (해시로만 쓰므로 조작돼도 숫자만 어긋난다).
 *  Render 같은 앞단 프록시 뒤에서는 소켓 주소가 프록시 것이라 요청마다 달라진다 */
function linkIp(req: IncomingMessage): string {
  const h = req.headers;
  const f = String(h["true-client-ip"] ?? h["cf-connecting-ip"] ?? h["x-forwarded-for"] ?? "").split(",")[0].trim();
  return f || req.socket.remoteAddress || "unknown";
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

async function landing(req: IncomingMessage, holder: DataHolder): Promise<string> {
  const base = process.env.PUBLIC_URL || `https://${req.headers.host ?? "localhost"}`;
  const data = await holder.get();
  const rows = (["gov24", "youth", "scholarship"] as const)
    .map((s) => {
      const m = data.sources[s];
      const when = m ? (m.sample ? "샘플" : (m.dataDate ?? m.fetchedAt.slice(0, 10)) + " 기준") : "준비 중";
      return `<li>${esc(SOURCE_LABEL[s])}: ${m ? m.count.toLocaleString("ko-KR") + "건" : "-"} (${esc(when)})</li>`;
    })
    .join("");
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>내가 받을 수 있는 지원금 찾기</title><style>body{font-family:system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;line-height:1.6;color:#222}code{background:#f2f2f2;padding:2px 6px;border-radius:4px;word-break:break-all}small{color:#666}${WEB_STYLE}</style></head>
<body><h1>내가 받을 수 있는 지원금 찾기</h1>
<p>나이, 사는 곳, 소득, 학생·취업 상태를 넣으면 <b>정부 지원금, 청년정책, 대학 장학금</b> 중 받을 수 있을 만한 것을 찾아 드려요. 아는 것만 넣어도 돼요. 가입은 필요 없어요.</p>
${webForm()}
<h2>Claude에 연결해서 쓰기 (MCP)</h2><p>Claude 같은 AI에 연결하면 "서울 사는 27살 취준생인데 받을 수 있는 거 있어?"처럼 말로 물어볼 수 있어요.</p><p>MCP 서버 주소: <code>${esc(base)}/mcp</code></p>
<p>Claude에서는 설정 &gt; 커넥터 &gt; 사용자 지정 커넥터 추가에 위 주소를 넣으세요. Claude Code에서는 <code>claude mcp add --transport http benefits ${esc(base)}/mcp</code></p>
<h2>데이터</h2><ul>${rows}</ul>
<p><small>공공데이터포털(행정안전부, 한국장학재단)과 온통청년(한국고용정보원)의 공개 데이터를 사용한 비공식 서비스입니다. 결과는 자동 판정이므로 최종 자격과 신청 기간은 각 기관 공고에서 확인하세요. 입력한 조건은 저장하지 않습니다(날짜별 사용 횟수만 익명으로 셉니다). <a href="/privacy">개인정보 안내</a> · <a href="${SUPPORT_URL}">문의</a> · v${VERSION}</small></p>
${WEB_SCRIPT}
</body></html>`;
}

export function startHttp(holder: DataHolder, port: number, log: Log) {
  const allow = rateLimiter(Number(process.env.RATE_LIMIT_PER_MIN ?? "60"));
  const http = createHttpServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/stats" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(usageSnapshot()));
      return;
    }
    if (url.pathname === "/healthz") {
      res.writeHead(200, { "content-type": "text/plain" }).end("ok");
      return;
    }
    if (url.pathname === "/privacy" && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PRIVACY_HTML);
      return;
    }
    if (url.pathname === "/" && req.method === "GET") {
      try {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(await landing(req, holder));
      } catch {
        res.writeHead(500).end();
      }
      return;
    }
    if (url.pathname === "/api/find") {
      if (req.method !== "POST") {
        res.writeHead(405, { allow: "POST" }).end();
        return;
      }
      if (!allow(clientIp(req))) {
        res.writeHead(429).end();
        return;
      }
      try {
        let raw = "";
        for await (const ch of req) {
          raw += ch;
          if (raw.length > 20_000) {
            res.writeHead(413).end();
            return;
          }
        }
        const a = JSON.parse(raw || "{}");
        const data = await holder.get();
        if (!data.benefits.length) {
          res.writeHead(503).end();
          return;
        }
        const h = req.headers;
        const hostOf = (u: unknown) => { try { return new URL(String(u)).host; } catch { return ""; } };
        recordWeb(a?.first === true, a?.from, { ua: String(h["user-agent"] ?? ""), fromHost: hostOf(h.origin) || hostOf(h.referer), host: String(h.host ?? ""), offset: Number(a?.offset) || 0 });
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify(webFind(data, a ?? {})));
      } catch (e) {
        log(`웹 찾기 오류: ${(e as Error).name}`); // 메시지에는 입력값 조각이 섞일 수 있어 종류만 남긴다
        if (!res.headersSent) res.writeHead(400).end();
      }
      return;
    }
    if (url.pathname !== "/mcp") {
      res.writeHead(404).end();
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405, { allow: "POST" }).end();
      return;
    }
    if (!allow(clientIp(req))) {
      res.writeHead(429, { "content-type": "application/json", "retry-after": "60" }).end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "요청이 너무 많습니다. 잠시 뒤 다시 시도하세요." }, id: null }));
      return;
    }
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const ch of req) {
        size += (ch as Buffer).length;
        if (size > 1_000_000) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(ch as Buffer);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "null");
      const initKind = recordRpc(body, { ip: linkIp(req), ua: String(req.headers["user-agent"] ?? "").slice(0, 200), sid: String(req.headers["mcp-session-id"] ?? "") });
      // 상태 없는 서버지만 연결 종류를 담은 세션 번호를 주면, 클라이언트가 다음 요청마다 다시 보내 도구 호출을 같은 연결로 셀 수 있다
      if (initKind) res.setHeader("mcp-session-id", sessionIdFor(initKind));
      // 상태 없는 모드: 요청마다 서버와 전송 계층을 새로 만든다 (데이터는 공유)
      const server = createServer(holder);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => {
        transport.close();
        server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (e) {
      log(`HTTP 처리 오류: ${(e as Error).name}`);
      if (!res.headersSent) res.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32700, message: "Bad request" }, id: null }));
    }
  });
  http.listen(port, "0.0.0.0", () => log(`HTTP 모드: http://localhost:${port}/mcp`));
  startSelfPing(log);
  startScheduler(log, async () => {
    const t = Date.now();
    await warmRank((await holder.get()).benefits);
    log(`첫 검색 준비 끝 (${Date.now() - t}ms)`);
  });
  return http;
}
