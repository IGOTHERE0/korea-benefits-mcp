export function str(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v).trim();
}

export function num(v: unknown): number | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : undefined;
}

/** 공공데이터의 Y 표시를 참으로 본다 ("Y", "y", true, 1) */
export function isYes(v: unknown): boolean {
  if (v === true || v === 1) return true;
  const s = str(v).toUpperCase();
  return s === "Y" || s === "1" || s === "TRUE";
}

/** 문자열 안의 날짜를 모두 찾아 YYYY-MM-DD 로 돌려준다 */
export function extractDates(text: string): string[] {
  const out: string[] = [];
  const re = /(20\d{2})[.\-\/년\s]*(\d{1,2})[.\-\/월\s]*(\d{1,2})(?!\d)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const y = m[1];
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      out.push(`${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
    }
  }
  // 20250301 같은 8자리
  const re8 = /(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)/g;
  while ((m = re8.exec(text))) {
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) out.push(`${m[1]}-${m[2]}-${m[3]}`);
  }
  return [...new Set(out)].sort();
}

export function todayKST(now = new Date()): string {
  const k = new Date(now.getTime() + 9 * 3600 * 1000);
  return k.toISOString().slice(0, 10);
}

export function truncate(s: string, n: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}

export function splitCodes(v: unknown): string[] {
  return str(v)
    .split(/[,\s|]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** fetch + 재시도 + JSON */
export async function fetchJson(url: string, opts: { retries?: number; timeoutMs?: number } = {}): Promise<any> {
  const retries = opts.retries ?? 3;
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(opts.timeoutMs ?? 30000), headers: { Accept: "application/json" } });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
      try {
        return JSON.parse(text);
      } catch {
        throw new Error(`JSON이 아닌 응답: ${text.slice(0, 300)}`);
      }
    } catch (e) {
      lastErr = e;
      if (i < retries) await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
  throw lastErr;
}

/** 공공데이터포털 키: "Encoding 키"를 붙여 넣어도 동작하게 한 번 디코딩한다 */
export function normalizeServiceKey(key: string): string {
  const k = key.trim();
  if (/%[0-9A-Fa-f]{2}/.test(k)) {
    try {
      return decodeURIComponent(k);
    } catch {
      return k;
    }
  }
  return k;
}

/** 키가 로그나 오류에 찍히지 않게 가린다 */
export function redact(text: string, ...secrets: (string | undefined)[]): string {
  let t = text;
  for (const s of secrets) {
    if (!s) continue;
    t = t.split(s).join("***").split(encodeURIComponent(s)).join("***");
  }
  return t;
}

/**
 * "2026.1.1.~2026.12.10.", "2026. 2. 2.~11. 30.", "2026.6.30.(화)~7.15.(수)" 같은 기간을 모두 찾는다.
 * 끝 날짜에 연도가 없으면 시작 연도를 쓴다. 기간 모양이 아닌 날짜("2012.7.1. 이후")는 무시한다.
 */
export function parseRanges(text: string): Array<{ start: string; end: string }> {
  const D = "(20\\d{2})\\s*[.\\-/년]\\s*(\\d{1,2})\\s*[.\\-/월]\\s*(\\d{1,2})\\s*[.일]?";
  const re = new RegExp(`${D}\\s*(?:\\([^)]{1,4}\\))?\\s*(?:\\d{1,2}:\\d{2})?\\s*[~∼～]\\s*(?:(20\\d{2})\\s*[.\\-/년]\\s*)?(\\d{1,2})\\s*[.\\-/월]\\s*(\\d{1,2})`, "g");
  const pad = (n: string | number) => String(n).padStart(2, "0");
  const out: Array<{ start: string; end: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const [, y1, m1, d1, y2, m2, d2] = m;
    if (+m1 > 12 || +m2 > 12 || +d1 > 31 || +d2 > 31 || +m1 < 1 || +m2 < 1) continue;
    const start = `${y1}-${pad(m1)}-${pad(d1)}`;
    let end = `${y2 ?? y1}-${pad(m2)}-${pad(d2)}`;
    if (!y2 && end < start) end = `${Number(y1) + 1}-${pad(m2)}-${pad(d2)}`;
    out.push({ start, end });
  }
  return out;
}

/** 작업들을 최대 n개씩 동시에 돌린다 (순서 유지) */
export async function mapLimit<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

export const SYNC_CONCURRENCY = () => Math.max(1, Number(process.env.SUBSIDY_MCP_SYNC_CONCURRENCY ?? "4"));

/**
 * 글에 나온 "중위소득 N% 이하/이내/미만/까지"를 모두 찾는다.
 * 한 사업에 기준이 여러 개(유형별, 본인 가구·원가구 등)인 경우가 많아, 판정에는 가장 넓은 값(max)을 쓴다.
 * 받을 수 있는 사람을 자동 판정에서 빼지 않기 위해서다.
 */
export function medianPercents(text: string): number[] {
  const re = /중위\s*소득\s*(?:의\s*)?(\d{2,3})\s*%\s*(?:이하|이내|미만|까지)/g;
  const out = new Set<number>();
  for (const m of text.matchAll(re)) {
    const v = Number(m[1]);
    if (v >= 30 && v <= 300) out.add(v);
  }
  return [...out].sort((a, b) => a - b);
}
