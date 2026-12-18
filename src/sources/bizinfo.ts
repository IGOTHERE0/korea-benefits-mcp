/**
 * 중소벤처기업부_중소기업 지원사업 공고 조회 서비스 (기업마당 공고)
 * https://www.data.go.kr/data/15157820/openapi.do
 * 요청: https://apis.data.go.kr/1421000/bizinfo/pblancBsnsService · 인증: serviceKey (공공데이터포털 키, 이 데이터셋 활용신청 필요)
 *
 * 이용조건이 "출처표시·변경금지(제3유형)"라서 공고명·신청기간·지원대상 같은 원문 값은 다시 쓰지 않고 그대로 담는다.
 * 응답 모양은 키 승인 전이라 실제 응답으로 확인하지 못했다. 공공데이터포털의 흔한 모양 몇 가지와
 * 기업마당 자체 API(jsonArray)를 모두 받아들이게 해 두었고, 첫 실제 응답으로 다시 확인할 것.
 */
import type { Benefit } from "../types.js";
import { findSidoMentions, parseLeadingRegion } from "../regions.js";
import { extractDates, fetchJson, normalizeServiceKey, num, redact, str } from "../util.js";

export const BIZINFO_URL = process.env.BIZINFO_URL || "https://apis.data.go.kr/1421000/bizinfo/pblancBsnsService";
const PAGE = 100;

/** HTML 태그와 엔티티를 지운다 (뜻은 바꾸지 않음) */
export function stripHtml(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/** "2026-12-17 10:23:11", "20261217", "2026.12.17" → "2026-12-17" */
export function toDate(v: unknown): string | undefined {
  const s = str(v);
  if (!s) return undefined;
  return extractDates(s)[0];
}

/** 응답에서 공고 목록과 전체 건수를 꺼낸다. 오류 응답이면 이유를 담아 던진다 */
export function extractBizinfo(body: any): { items: Record<string, unknown>[]; total?: number } {
  const err = body?.OpenAPI_ServiceResponse?.cmmMsgHeader;
  if (err) {
    const code = str(err.returnReasonCode);
    const hint =
      code === "30" || code === "20" ? " (공공데이터포털에서 15157820 활용신청이 필요하거나 아직 반영 전)" : code === "22" ? " (하루 호출 한도 초과)" : "";
    throw new Error(`기업마당 API 오류 ${code} ${str(err.returnAuthMsg) || str(err.errMsg)}${hint}`);
  }
  const header = body?.response?.header;
  if (header && str(header.resultCode) && !/^0+$/.test(str(header.resultCode))) {
    throw new Error(`기업마당 API 오류 ${str(header.resultCode)} ${str(header.resultMsg)}`);
  }
  const b = body?.response?.body ?? body?.body ?? body;
  const raw = b?.items?.item ?? b?.items ?? b?.item ?? b?.jsonArray ?? b?.data ?? [];
  const items = (Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : []) as Record<string, unknown>[];
  const total = num(b?.totalCount ?? b?.totCnt ?? items[0]?.totCnt);
  return { items, total };
}

export function normalizeBizinfo(it: Record<string, unknown>): Benefit {
  const id = str(it.pblancId) || str(it.seq);
  const title = str(it.pblancNm) || str(it.title);
  const provider = str(it.jrsdInsttNm) || str(it.author);
  const executor = str(it.excInsttNm);
  const target = str(it.trgetNm);
  const period = str(it.reqstBeginEndDe) || str(it.reqstDt);
  const summary = stripHtml(str(it.bsnsSumryCn) || str(it.description));
  const field = str(it.pldirSportRealmLclasCodeNm) || str(it.lcategory);
  const tags = str(it.hashTags) || str(it.hashtags);
  const applyMethod = stripHtml(str(it.reqstMthPapersCn));
  const contact = stripHtml(str(it.refrncNm));
  const applyUrl = str(it.rceptEngnHmpgUrl);
  let url = str(it.pblancUrl) || str(it.link);
  if (url && url.startsWith("/")) url = `https://www.bizinfo.go.kr${url}`;

  // 신청기간: "20261201 ~ 20261231" 같은 모양. 날짜가 없으면 상시·예산 소진 같은 글자로 본다
  const dates = extractDates(period);
  let applyStart: string | undefined;
  let applyEnd: string | undefined;
  if (dates.length >= 2) [applyStart, applyEnd] = [dates[0], dates[dates.length - 1]];
  else if (dates.length === 1) applyEnd = dates[0];
  const alwaysOpen = !dates.length && /상시|수시|연중|소진/.test(period);

  // 지역: 소관기관이 지자체면 그 지역, 아니면 해시태그의 시도 이름은 '추정'으로만 쓴다
  const lead = parseLeadingRegion(provider);
  const mentions = findSidoMentions(tags);
  const region: Benefit["region"] = lead
    ? { scope: "local", sido: [lead.sido], sigungu: lead.sigungu ? [lead.sigungu] : [], text: provider }
    : mentions.length && mentions.length <= 3
      ? { scope: "unknown", sido: mentions, sigungu: [], text: `해시태그: ${tags}` }
      : { scope: "national", sido: [], sigungu: [] };

  const notes = [`지원대상 원문: ${target || "표시 없음"}. 업력·매출·업종 같은 조건은 공고 원문에서 확인`];

  const details: Record<string, string> = {};
  const put = (k: string, v: string) => {
    if (v) details[k] = v;
  };
  put("공고명", title);
  put("신청기간", period);
  put("지원대상", target);
  put("지원분야", field);
  put("소관기관", provider);
  put("수행기관", executor);
  put("사업개요", summary);
  put("신청방법", applyMethod);
  put("문의처", contact);
  put("신청 사이트", applyUrl);
  put("해시태그", tags);
  put("등록일", toDate(it.creatPnttm) ?? "");

  return {
    id: `bizinfo:${id}`,
    source: "bizinfo",
    sourceId: id,
    title,
    summary,
    category: field,
    provider,
    providerType: executor || undefined,
    region,
    target,
    criteria: "",
    support: summary,
    applyMethod,
    applyPeriodText: period,
    applyStart,
    applyEnd,
    alwaysOpen: alwaysOpen || undefined,
    url: url || applyUrl || undefined,
    contact,
    keywords: tags.split(/[,\s#]+/).filter(Boolean),
    views: num(it.inqireCo),
    updatedAt: toDate(it.updtPnttm),
    registeredAt: toDate(it.creatPnttm) ?? toDate(it.pubDate),
    eligibility: { groups: [], businessOnly: true, notes },
    details,
  };
}

/** 모든 쪽을 받아 공고 목록으로 */
export async function syncBizinfo(key: string, log: (m: string) => void = () => {}): Promise<Benefit[]> {
  const k = normalizeServiceKey(key);
  const all: Record<string, unknown>[] = [];
  for (let page = 1; page <= 200; page++) {
    const u = new URL(BIZINFO_URL);
    u.searchParams.set("serviceKey", k);
    u.searchParams.set("dataType", "json");
    u.searchParams.set("_type", "json");
    u.searchParams.set("pageNo", String(page));
    u.searchParams.set("numOfRows", String(PAGE));
    let body: any;
    try {
      body = await fetchJson(u.toString(), { retries: 2 });
    } catch (e) {
      throw new Error(redact((e as Error).message, key, k));
    }
    const { items, total } = extractBizinfo(body);
    all.push(...items);
    if (page === 1) log(`bizinfo 전체 ${total ?? "?"}건`);
    if (!items.length || items.length < PAGE || (total !== undefined && all.length >= total)) break;
  }
  const seen = new Set<string>();
  return all
    .map(normalizeBizinfo)
    .filter((b) => b.sourceId && b.title && !seen.has(b.id) && (seen.add(b.id), true));
}
