import { stat } from "node:fs/promises";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { CacheFile, Profile, SourceKey } from "./types.js";
import { SOURCE_LABEL } from "./types.js";
import { applyStatus, evaluate, findForProfile, missingProfileHints, searchBenefits } from "./engine.js";
import { formatDetail, formatMatches, formatSearch, dataNote } from "./format.js";
import { cachePath, loadData } from "./store.js";
import { fetchGov24Detail, mergeGov24Detail } from "./sources/gov24.js";
import { configFromEnv } from "./sync.js";

export const VERSION = "0.1.1";

/** 캐시 파일이 바뀌면 다시 읽는다 */
export class DataHolder {
  private data?: CacheFile;
  private mtime = -1;
  constructor(private readonly loader: () => Promise<CacheFile> = loadData) {}
  async get(): Promise<CacheFile> {
    let m = 0;
    try {
      m = (await stat(cachePath())).mtimeMs;
    } catch {
      m = 0;
    }
    if (!this.data || m !== this.mtime) {
      this.data = await this.loader();
      this.mtime = m;
    }
    return this.data;
  }
}

const sourceEnum = z.enum(["gov24", "youth", "scholarship"]);
const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const NOT_READY = text("데이터를 준비하는 중입니다. 몇 분 뒤 다시 시도해 주세요.");

export function createServer(holder = new DataHolder()): McpServer {
  const server = new McpServer(
    { name: "korea-benefits-mcp", version: VERSION },
    {
      instructions:
        "한국의 정부 지원금(정부24·보조금24), 청년정책(온통청년), 대학 장학금(한국장학재단)을 찾아 주는 서버입니다. " +
        "사용자가 자기 조건을 말하면 find_benefits 를, 이름이나 주제로 찾으면 search_benefits 를, 한 항목을 자세히 보려면 get_benefit_detail 을 쓰세요. " +
        "나이는 만 나이입니다. 결과는 자동 판정이므로 사용자에게 '확인할 것'과 공식 공고 확인을 함께 안내하세요. " +
        "조건이 부족하면 결과에 나온 '더 정확하게 찾으려면' 항목을 사용자에게 물어보세요.",
    },
  );

  server.registerTool(
    "find_benefits",
    {
      title: "내 조건으로 지원금 찾기",
      description:
        "나이, 지역, 소득, 가구 형태, 학생·취업 상태 같은 조건을 넣으면 받을 수 있을 만한 정부 지원금, 청년정책, 장학금을 찾아 순서대로 보여 줍니다. " +
        "모르는 항목은 비워 두세요. 비운 항목에 걸린 지원은 '확인 필요'로 함께 나옵니다.",
      inputSchema: {
        age: z.number().int().min(0).max(120).optional().describe("만 나이"),
        sex: z.enum(["male", "female"]).optional(),
        region: z.string().optional().describe("사는 시도. 예: 서울, 경기도, 부산광역시"),
        district: z.string().optional().describe("사는 시군구. 예: 강남구, 수원시"),
        median_income_percent: z.number().min(0).max(1000).optional().describe("가구 소득이 기준 중위소득의 몇 %인지 (예: 80)"),
        annual_income_manwon: z.number().min(0).optional().describe("본인 연소득(만원). 청년정책 소득 조건 판정에 씀"),
        scholarship_income_bracket: z.number().int().min(0).max(10).optional().describe("한국장학재단 학자금 지원구간 (0~10)"),
        student: z.enum(["none", "elementary", "middle", "high", "university", "university_leave", "graduate"]).optional().describe("학생 여부와 학교급. 학생이 아니면 none, 대학 휴학 중이면 university_leave"),
        employment: z
          .array(z.enum(["employee", "job_seeker", "self_employed", "freelancer", "day_worker", "short_term", "startup", "farmer", "fisher", "livestock", "forestry", "sme_worker"]))
          .optional()
          .describe("취업 상태·직업. 미취업이면 job_seeker. 해당 없으면 빈 배열"),
        household: z
          .array(z.enum(["single_person", "single_parent", "multi_child", "multicultural", "north_korean_defector", "homeless", "new_resident", "extended_family"]))
          .optional()
          .describe("가구 형태. 1인가구 single_person, 한부모·조손 single_parent, 다자녀 multi_child, 무주택 homeless 등. 해당 없으면 빈 배열"),
        special: z
          .array(z.enum(["disability", "veteran", "illness", "basic_livelihood", "near_poor", "military", "foreigner"]))
          .optional()
          .describe("장애, 보훈, 질환, 기초생활수급, 차상위, 군인, 외국인(foreigner) 등. 해당 없으면 빈 배열"),
        pregnancy: z.enum(["none", "preparing", "pregnant", "birth"]).optional().describe("임신·출산 상태 (birth는 출산·입양 직후)"),
        married: z.boolean().optional(),
        business: z.enum(["none", "preparing", "operating", "closing"]).optional().describe("사업 상태. 소상공인·창업 지원을 찾을 때"),
        interests: z.string().optional().describe("관심 분야 단어. 예: 주거 월세, 취업, 교통비"),
        sources: z.array(sourceEnum).optional().describe("찾을 출처. 비우면 전부"),
        include_closed: z.boolean().optional().describe("마감된 것도 포함"),
        strict: z.boolean().optional().describe("true면 확인 필요 항목(지역·대상 미확인 포함)은 모두 빼고 조건이 확실히 맞는 것만"),
        limit: z.number().int().min(1).max(50).optional().describe("보여 줄 개수 (기본 15)"),
        offset: z.number().int().min(0).optional().describe("건너뛸 개수 (다음 쪽 보기)"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (a) => {
      const data = await holder.get();
      if (!data.benefits.length) return NOT_READY;
      const p: Profile = {
        age: a.age,
        sex: a.sex,
        sido: a.region,
        sigungu: a.district,
        medianIncomePercent: a.median_income_percent,
        annualIncomeManwon: a.annual_income_manwon,
        scholarshipBracket: a.scholarship_income_bracket,
        student: a.student,
        occupations: a.employment,
        household: a.household,
        special: a.special,
        pregnancy: a.pregnancy,
        married: a.married,
        business: a.business,
        keywords: a.interests,
      };
      const results = findForProfile(data.benefits, p, { sources: a.sources as SourceKey[] | undefined, includeClosed: a.include_closed, strict: a.strict });
      const offset = a.offset ?? 0;
      const shown = results.slice(offset, offset + (a.limit ?? 15));
      // 마감되어 빠졌지만 조건은 맞는 항목 수 (장학금은 학기마다 다시 모집하는 경우가 많다)
      let closedHidden = 0;
      if (!a.include_closed) {
        const src = a.sources?.length ? new Set(a.sources) : undefined;
        for (const b of data.benefits) {
          if (src && !src.has(b.source)) continue;
          if (applyStatus(b) === "closed" && evaluate(b, p, { includeClosed: true, strict: a.strict })) closedHidden++;
        }
      }
      return text(formatMatches(results, shown, p, data, missingProfileHints(p), offset, closedHidden));
    },
  );

  server.registerTool(
    "search_benefits",
    {
      title: "지원금·청년정책·장학금 검색",
      description: "이름이나 주제 단어로 정부 지원금, 청년정책, 장학금을 찾습니다. 예: '월세', '국가장학금', '취업 장려금'. 지역으로 좁힐 수 있습니다.",
      inputSchema: {
        query: z.string().min(1).describe("찾을 단어 (띄어쓰기로 여러 개)"),
        sources: z.array(sourceEnum).optional(),
        region: z.string().optional().describe("이 시도에서 받을 수 있는 것만 (전국 대상 포함)"),
        include_closed: z.boolean().optional(),
        limit: z.number().int().min(1).max(50).optional(),
        offset: z.number().int().min(0).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (a) => {
      const data = await holder.get();
      if (!data.benefits.length) return NOT_READY;
      const { items, partial } = searchBenefits(data.benefits, a.query, { sources: a.sources as SourceKey[] | undefined, sido: a.region, includeClosed: a.include_closed });
      const offset = a.offset ?? 0;
      return text(formatSearch(items.slice(offset, offset + (a.limit ?? 15)), items.length, a.query, partial, data, offset));
    },
  );

  server.registerTool(
    "get_benefit_detail",
    {
      title: "지원 항목 상세 보기",
      description: "find_benefits 나 search_benefits 결과의 id(예: gov24:000000000001, youth:R2025..., scholarship:123)로 지원 대상, 선정 기준, 지원 내용, 신청 방법, 서류, 링크를 보여 줍니다.",
      inputSchema: { id: z.string().min(3).describe("항목 id") },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ id }) => {
      const data = await holder.get();
      if (!data.benefits.length) return NOT_READY;
      const b = data.benefits.find((x) => x.id === id.trim()) ?? data.benefits.find((x) => x.sourceId === id.trim());
      if (!b) return { ...text(`id '${id}' 항목을 찾지 못했습니다. search_benefits 로 먼저 찾아 id를 확인하세요.`), isError: true };
      const key = configFromEnv().gov24Key;
      if (b.source === "gov24" && key && !b.sample) {
        try {
          const d = await fetchGov24Detail(key, b.sourceId);
          if (d) return text(formatDetail(mergeGov24Detail(b, d), "정부24 상세 실시간 조회"));
        } catch (e) {
          return text(formatDetail(b, `실시간 상세 조회 실패, 저장된 정보로 표시 (${(e as Error).message.slice(0, 120)})`));
        }
      }
      return text(formatDetail(b));
    },
  );

  server.registerTool(
    "data_status",
    {
      title: "데이터 상태",
      description: "어떤 출처의 데이터가 몇 건, 언제 기준으로 들어 있는지, 샘플인지 알려 줍니다.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const data = await holder.get();
      const cfg = configFromEnv();
      const lines = [
        dataNote(data),
        "",
        ...(["gov24", "youth", "scholarship"] as const).map((s) => {
          const m = data.sources[s];
          return `- ${SOURCE_LABEL[s]}: ${m ? `${m.count}건, ${m.sample ? "샘플" : `${m.fetchedAt} 수집`}` : "없음"}`;
        }),
        "",
        `설정: 공공데이터포털 키 ${cfg.gov24Key ? "있음" : "없음"}, 온통청년 키 ${cfg.youthKey ? "있음" : "없음"}, 장학금 CSV ${cfg.scholarshipCsv ? "지정됨" : "없음"}`,
        `캐시 위치: ${cachePath()}`,
      ];
      return text(lines.join("\n"));
    },
  );

  return server;
}
