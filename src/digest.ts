/**
 * 소상공인 매일 공고 요약 (초안).
 * 규칙: 데이터가 없으면 지어내지 않고 BLOCKED, 자동 판정이 안 되면 Needs human, 항목마다 출처 링크.
 * 기업마당 이용조건(변경금지)에 맞춰 공고명·신청기간·지원대상은 원문 그대로 쓰고 다시 쓰지 않는다.
 * 이 함수는 글만 만든다. 보내기·게시는 하지 않는다.
 */
import type { CacheFile, Profile } from "./types.js";
import { evaluate, STATUS_LABEL } from "./engine.js";
import { profileLine } from "./format.js";
import { todayKST, truncate } from "./util.js";

export interface DigestOptions {
  /** 며칠 전부터 등록된 공고를 볼지 (기본 1 = 어제부터) */
  sinceDays?: number;
  limit?: number;
  today?: string;
  now?: Date;
  /** 자료가 이보다 오래되면 BLOCKED (시간, 기본 36) */
  maxAgeHours?: number;
}

const SMALL_BIZ = /소상공인|자영업|개인사업|예비창업|1인\s*창조|전통시장|상인|골목|소공인/;

function addDays(ymd: string, d: number): string {
  const t = new Date(`${ymd}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + d);
  return t.toISOString().slice(0, 10);
}

function dday(end: string | undefined, today: string): string {
  if (!end) return "";
  const n = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400_000);
  return n === 0 ? " (D-day)" : n > 0 ? ` (D-${n})` : "";
}

export function dailyDigest(data: CacheFile, p: Profile, o: DigestOptions = {}): string {
  const now = o.now ?? new Date();
  const today = o.today ?? todayKST(now);
  const meta = data.sources.bizinfo;
  const maxAge = o.maxAgeHours ?? 36;

  // 1) 입력 확인: 없으면 멈춘다
  if (!meta) return "BLOCKED: 기업마당 공고 자료가 아직 없습니다 (공공데이터포털 15157820 활용신청과 BIZINFO_ENABLED=1 설정이 필요). 오늘 요약은 보내지 마세요.";
  if (meta.sample) return "BLOCKED: 기업마당 자료가 샘플입니다. 실제 공고가 아니니 오늘 요약은 보내지 마세요.";
  const ageH = (now.getTime() - Date.parse(meta.fetchedAt)) / 3600_000;
  if (!(ageH <= maxAge)) return `BLOCKED: 기업마당 자료가 오래되었습니다 (마지막 수집 ${meta.fetchedAt}). 오늘 요약은 보내지 마세요.`;
  if (!p.sido) return "BLOCKED: 사업장 지역(시도)이 없습니다. 사장님 프로필에 지역을 넣어 주세요.";

  // 2) 새 공고 고르기
  const since = addDays(today, -Math.max(1, o.sinceDays ?? 1));
  const fresh = data.benefits.filter((b) => b.source === "bizinfo" && b.registeredAt && b.registeredAt >= since);
  const prof: Profile = { ...p, business: p.business && p.business !== "none" ? p.business : "operating" };
  const skipped = { region: 0, closed: 0, noLink: 0, other: 0 };
  const picked: Array<{ r: NonNullable<ReturnType<typeof evaluate>>; needsHuman: string[] }> = [];
  for (const b of fresh) {
    const r = evaluate(b, prof, { today });
    if (!r) {
      const loose = evaluate(b, prof, { today, includeClosed: true });
      if (loose && loose.status === "closed") skipped.closed++;
      else if (b.region.scope === "local") skipped.region++;
      else skipped.other++;
      continue;
    }
    if (!b.url) {
      skipped.noLink++; // 출처 링크가 없는 항목은 싣지 않는다
      continue;
    }
    // 지원대상 원문은 따로 보여 주므로 일반 안내 문구는 빼고 판정이 필요한 것만 남긴다
    const needsHuman = r.checks.filter((c) => !c.startsWith("신청 기간") && !c.startsWith("지원대상 원문"));
    if (r.status === "unknown") needsHuman.push("신청기간이 날짜로 적혀 있지 않음");
    // 기업마당 공고는 중소기업·법인 대상이 많다. 지원대상에 소상공인 쪽 말이 없으면 사람이 본다
    if (!SMALL_BIZ.test(`${b.target} ${b.title}`)) needsHuman.push("소상공인도 신청할 수 있는지 지원대상 원문 확인");
    picked.push({ r, needsHuman });
  }
  // 마감이 가까운 순, 날짜 없는 것은 뒤로
  picked.sort((a, b) => (a.r.benefit.applyEnd ?? "9999").localeCompare(b.r.benefit.applyEnd ?? "9999"));
  const limit = o.limit ?? 10;
  const shown = picked.slice(0, limit);

  // 3) 글 만들기
  const L: string[] = [];
  L.push(`[오늘의 지원사업] ${today} · ${profileLine(prof)}`);
  L.push(`${since} 이후 새로 올라온 공고 ${fresh.length}건 중 ${picked.length}건이 조건에 맞습니다. (자료: 기업마당, ${meta.fetchedAt.slice(0, 16).replace("T", " ")} UTC 수집)`);
  if (!shown.length) {
    L.push("");
    L.push("오늘은 조건에 맞는 새 공고가 없습니다.");
  }
  shown.forEach(({ r, needsHuman }, i) => {
    const b = r.benefit;
    L.push("");
    L.push(`${i + 1}. ${b.title}${needsHuman.length ? "  [Needs human]" : ""}`);
    L.push(`   신청기간: ${b.applyPeriodText || "표시 없음"}${dday(b.applyEnd, today)} · ${STATUS_LABEL[r.status]}`);
    L.push(`   소관기관: ${b.provider || "표시 없음"}${b.providerType ? ` / 수행기관: ${b.providerType}` : ""}`);
    if (b.target) L.push(`   지원대상(원문): ${truncate(b.target, 120)}`);
    if (needsHuman.length) L.push(`   확인할 것: ${needsHuman.join("; ")}`);
    L.push(`   출처: ${b.url}`);
  });
  if (picked.length > shown.length) L.push(`\n…외 ${picked.length - shown.length}건 더 있음`);
  const why = [
    skipped.region && `다른 지역 ${skipped.region}`,
    skipped.closed && `마감 지남 ${skipped.closed}`,
    skipped.noLink && `출처 링크 없음 ${skipped.noLink}`,
    skipped.other && `조건 안 맞음 ${skipped.other}`,
  ].filter(Boolean);
  L.push("");
  L.push(`제외: ${fresh.length - picked.length}건${why.length ? ` (${why.join(", ")})` : ""}`);
  L.push("※ 공고명·기간·대상은 기업마당 원문 그대로입니다(출처: 중소벤처기업부 기업마당). 자격은 각 공고 원문에서 확인하세요. 이 글은 초안이며 자동으로 보내지 않습니다.");
  return L.join("\n");
}
