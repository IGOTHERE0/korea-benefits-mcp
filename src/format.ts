import type { Benefit, CacheFile, Profile } from "./types.js";
import { SOURCE_LABEL, SOURCE_SHORT } from "./types.js";
import { ageLabel, applyStatus, bandsLabel, MatchResult, STATUS_LABEL, tagLabel } from "./engine.js";
import { incomeRulesLabel } from "./income.js";
import { truncate } from "./util.js";
import { amountText, RankedResult } from "./rank.js";

export const DISCLAIMER = "※ 공공데이터를 바탕으로 자동 판정한 결과입니다. 최종 자격과 신청 기간은 각 기관 공고에서 꼭 확인하세요.";

export function dataNote(c: CacheFile): string {
  const parts = (["gov24", "youth", "scholarship"] as const).map((s) => {
    const m = c.sources[s];
    if (!m) return `${SOURCE_SHORT[s]} 없음`;
    return `${SOURCE_SHORT[s]} ${m.count}건${m.sample ? "(샘플)" : m.dataDate ? ` (원자료 ${m.dataDate} 기준)` : ` (${m.fetchedAt.slice(0, 10)} 수집)`}`;
  });
  const anySample = Object.values(c.sources).some((m) => m?.sample);
  return `데이터: ${parts.join(" · ")}${anySample ? "\n⚠ 샘플 데이터가 섞여 있습니다. 실제 공고가 아니니 API 키를 설정하고 `sync`를 실행하세요." : ""}`;
}

function periodLine(b: Benefit): string {
  const st = applyStatus(b);
  const p = b.applyPeriodText ? truncate(b.applyPeriodText, 60) : "";
  return `${STATUS_LABEL[st]}${p && st !== "always" ? ` (${p})` : ""}`;
}

function head(b: Benefit): string {
  return `[${SOURCE_SHORT[b.source]}]${b.sample ? "[샘플]" : ""} ${b.title}`;
}

export function profileLine(p: Profile): string {
  const bits: string[] = [];
  if (p.age !== undefined) bits.push(`만 ${p.age}세`);
  if (p.sex) bits.push(p.sex === "female" ? "여성" : "남성");
  if (p.sido) bits.push([p.sido, p.sigungu].filter(Boolean).join(" "));
  if (p.medianIncomePercent !== undefined) bits.push(`중위소득 ${p.medianIncomePercent}%`);
  if (p.annualIncomeManwon !== undefined) bits.push(`연소득 ${p.annualIncomeManwon}만원`);
  if (p.scholarshipBracket !== undefined) bits.push(`학자금 ${p.scholarshipBracket}구간`);
  if (p.student) bits.push(p.student === "none" ? "학생 아님" : tagLabel(`student:${p.student}`));
  if (p.occupations?.length) bits.push(p.occupations.map((o) => tagLabel(`occ:${o}`)).join("/"));
  if (p.household?.length) bits.push(p.household.map((h) => tagLabel(`family:${h}`)).join("/"));
  if (p.special?.length) bits.push(p.special.map((x) => tagLabel(`special:${x}`)).join("/"));
  if (p.pregnancy && p.pregnancy !== "none") bits.push(tagLabel(`preg:${p.pregnancy}`));
  if (p.business && p.business !== "none") bits.push(tagLabel(`biz:${p.business}`));
  if (p.married !== undefined) bits.push(p.married ? "기혼" : "미혼");
  if (p.keywords) bits.push(`관심: ${p.keywords}`);
  return bits.join(", ") || "(조건 없음)";
}

export function formatMatches(results: MatchResult[], shown: RankedResult[], p: Profile, c: CacheFile, missing: string[], offset: number, closedHidden = 0): string {
  const matchCount = results.filter((r) => r.verdict === "match").length;
  const lines: string[] = [];
  lines.push(`조건: ${profileLine(p)}`);
  lines.push(`결과: 조건에 맞는 것 ${matchCount}건, 확인이 더 필요한 것 ${results.length - matchCount}건 (총 ${results.length}건 중 ${offset + 1}~${offset + shown.length}번째)`);
  lines.push("순서: 받을 금액(1년 기준), 조건이 맞는 정도, 마감까지 남은 기간을 합친 점수가 높은 순 (1순위부터)");
  lines.push(dataNote(c));
  if (missing.length) lines.push(`더 정확하게 찾으려면 알려 주세요: ${missing.join(", ")}`);
  if (closedHidden) lines.push(`이미 마감되어 뺀 항목 ${closedHidden}건이 더 있습니다. 해마다·학기마다 다시 모집하는 경우가 많으니 include_closed=true 로 지난 공고를 보고 다음 모집을 준비할 수 있습니다.`);
  lines.push("");
  shown.forEach((r, i) => {
    const b = r.benefit;
    lines.push(`${offset + i + 1}순위. ${head(b)}  (id: ${b.id})`);
    lines.push(`   받을 금액: ${amountText(r.rank)}`);
    lines.push(`   순위 근거: ${r.rank.why.join(" · ")} (점수 ${r.rank.total})`);
    lines.push(`   판정: ${r.verdict === "match" ? "조건 맞음" : "확인 필요"} · ${periodLine(b)} · ${b.provider || "기관 미상"}`);
    if (b.support || b.summary) lines.push(`   지원: ${truncate(b.support || b.summary, 140)}`);
    if (r.reasons.length) lines.push(`   맞는 이유: ${r.reasons.join("; ")}`);
    if (r.checks.length) lines.push(`   확인할 것: ${truncate(r.checks.join("; "), 260)}`);
  });
  if (!shown.length) lines.push("조건에 맞는 항목을 찾지 못했습니다. 조건을 줄이거나 include_closed=true 로 다시 찾아보세요.");
  lines.push("");
  lines.push("금액은 원문 글에서 자동으로 읽은 대략값입니다. '금액 미정'은 숫자로 적혀 있지 않은 것(예: 등록금 전액, 실비)이에요.");
  lines.push("자세한 내용은 get_benefit_detail 에 id를 넣어 보세요.");
  lines.push(DISCLAIMER);
  return lines.join("\n");
}

export function formatSearch(items: { benefit: Benefit }[], total: number, query: string, partial: boolean, c: CacheFile, offset: number): string {
  const lines: string[] = [];
  lines.push(`검색어: "${query}" · ${total}건${partial ? " (모든 단어가 들어간 결과가 없어 일부 단어 일치로 찾음)" : ""} · ${offset + 1}~${offset + items.length}번째`);
  lines.push(dataNote(c));
  lines.push("");
  items.forEach(({ benefit: b }, i) => {
    lines.push(`${offset + i + 1}. ${head(b)}  (id: ${b.id})`);
    const region = b.region.scope === "local" ? `${b.region.sido.join(",")} ${b.region.sigungu.join(",")}`.trim() : b.region.scope === "national" ? "전국" : "지역 확인 필요";
    lines.push(`   ${periodLine(b)} · ${region} · ${b.provider || "기관 미상"}`);
    if (b.support || b.summary) lines.push(`   ${truncate(b.support || b.summary, 140)}`);
  });
  if (!items.length) lines.push("검색 결과가 없습니다. 다른 단어로 찾거나 include_closed=true 로 마감된 것도 포함해 보세요.");
  return lines.join("\n");
}

export function formatDetail(b: Benefit, liveNote?: string): string {
  const L: string[] = [];
  L.push(`# ${b.title}${b.sample ? " [샘플 데이터: 실제 공고 아님]" : ""}`);
  L.push(`id: ${b.id} · 출처: ${SOURCE_LABEL[b.source]}${liveNote ? ` · ${liveNote}` : ""}`);
  L.push(`기관: ${[b.provider, b.providerType].filter(Boolean).join(" (") + (b.providerType ? ")" : "")}`);
  if (b.category) L.push(`분야: ${b.category}`);
  const region = b.region.scope === "local" ? `${b.region.sido.join(", ")} ${b.region.sigungu.join(", ")}`.trim() : b.region.scope === "national" ? "전국" : `확인 필요${b.region.text ? ` (${b.region.text})` : ""}`;
  L.push(`지역: ${region}`);
  L.push(`신청 기간: ${periodLine(b)}`);
  const sec = (t: string, v?: string) => {
    if (v && v.trim()) L.push(`\n## ${t}\n${v.trim()}`);
  };
  sec("요약", b.summary);
  sec("지원 대상", b.target);
  sec("선정 기준", b.criteria);
  sec("지원 내용", b.support);
  sec("신청 방법", b.applyMethod);
  const e = b.eligibility;
  const cond: string[] = [];
  if (e.minAge !== undefined || e.maxAge !== undefined) cond.push(`나이: ${ageLabel(e.minAge, e.maxAge)}`);
  if (e.incomeByAge) for (const r of e.incomeByAge) cond.push(`소득(${r.minAge === undefined && r.maxAge === undefined ? "나이 공통" : ageLabel(r.minAge, r.maxAge)}): ${incomeRulesLabel([r])}`);
  else if (e.incomeMedianBands) cond.push(`기준 중위소득 ${bandsLabel(e.incomeMedianBands)}`);
  if (!e.incomeByAge && e.medianIncomeMaxPercent !== undefined) cond.push(`기준 중위소득 ${e.medianIncomeMaxPercent}% 이하`);
  if (e.annualIncomeMaxManwon !== undefined) cond.push(`연소득 상한: ${e.annualIncomeMaxManwon}만원`);
  if (e.scholarshipBracketMax !== undefined) cond.push(`학자금 지원구간: ${e.scholarshipBracketMax}구간 이내`);
  if (e.marital) cond.push(e.marital === "married" ? "기혼자" : "미혼자");
  for (const g of e.groups) cond.push(`${g.label}: ${g.anyOf.map(tagLabel).join(", ")} 중 하나`);
  if (e.businessOnly) cond.push("사업자·기관 대상");
  for (const h of e.hiddenTargets ?? []) cond.push(h.label);
  for (const n of e.notes) cond.push(n);
  if (cond.length) L.push(`\n## 자동 판정에 쓰는 조건\n- ${cond.join("\n- ")}`);
  const det = Object.entries(b.details).filter(([, v]) => v && v.trim());
  if (det.length) L.push(`\n## 기타 정보\n${det.map(([k, v]) => `- ${k}: ${truncate(v, 400)}`).join("\n")}`);
  if (b.contact) L.push(`\n문의: ${b.contact}`);
  if (b.url) L.push(`링크: ${b.url}`);
  if (b.updatedAt) L.push(`최종 수정: ${b.updatedAt}`);
  L.push(`\n${DISCLAIMER}`);
  return L.join("\n");
}
