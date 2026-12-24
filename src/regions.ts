import { SIGUNGU } from "./sigungu.js";
/** 시도 정규화와 법정동 코드 앞 2자리 */
export interface Sido {
  name: string;
  aliases: string[];
  codePrefixes: string[];
}

export const SIDO: Sido[] = [
  { name: "서울특별시", aliases: ["서울특별시", "서울시", "서울"], codePrefixes: ["11"] },
  { name: "부산광역시", aliases: ["부산광역시", "부산시", "부산"], codePrefixes: ["26"] },
  { name: "대구광역시", aliases: ["대구광역시", "대구시", "대구"], codePrefixes: ["27"] },
  { name: "인천광역시", aliases: ["인천광역시", "인천시", "인천"], codePrefixes: ["28"] },
  { name: "광주광역시", aliases: ["광주광역시", "광주"], codePrefixes: ["29"] },
  { name: "대전광역시", aliases: ["대전광역시", "대전시", "대전"], codePrefixes: ["30"] },
  { name: "울산광역시", aliases: ["울산광역시", "울산시", "울산"], codePrefixes: ["31"] },
  { name: "세종특별자치시", aliases: ["세종특별자치시", "세종시", "세종"], codePrefixes: ["36"] },
  { name: "경기도", aliases: ["경기도", "경기"], codePrefixes: ["41"] },
  { name: "강원특별자치도", aliases: ["강원특별자치도", "강원도", "강원"], codePrefixes: ["42", "51"] },
  { name: "충청북도", aliases: ["충청북도", "충북"], codePrefixes: ["43"] },
  { name: "충청남도", aliases: ["충청남도", "충남"], codePrefixes: ["44"] },
  { name: "전북특별자치도", aliases: ["전북특별자치도", "전라북도", "전북"], codePrefixes: ["45", "52"] },
  { name: "전라남도", aliases: ["전라남도", "전남"], codePrefixes: ["46"] },
  { name: "경상북도", aliases: ["경상북도", "경북"], codePrefixes: ["47"] },
  { name: "경상남도", aliases: ["경상남도", "경남"], codePrefixes: ["48"] },
  // 2026년 자료에 나오는 광주·전남 통합 이름. 옛 이름(광주광역시, 전라남도)과 같은 곳으로 본다
  { name: "전남광주통합특별시", aliases: ["전남광주통합특별시", "전남광주특별시", "전남광주"], codePrefixes: ["12"] },
  { name: "제주특별자치도", aliases: ["제주특별자치도", "제주자치도", "제주도", "제주"], codePrefixes: ["50"] },
];

const ALIAS_LIST: Array<[string, string]> = SIDO.flatMap((s) => s.aliases.map((a) => [a, s.name] as [string, string])).sort(
  (a, b) => b[0].length - a[0].length,
);

const MERGED = new Set(["전남광주통합특별시", "광주광역시", "전라남도"]);

/** 두 시도가 같은 곳인가 (통합 전후 이름 포함) */
export function sameSido(a: string, b: string): boolean {
  return a === b || (MERGED.has(a) && MERGED.has(b));
}

/** 영어로 넣은 시도 이름 (소문자, 기호 없이 앞부분 일치) */
const ENGLISH: Record<string, string> = {
  seoul: "서울특별시", busan: "부산광역시", daegu: "대구광역시", incheon: "인천광역시", gwangju: "광주광역시", daejeon: "대전광역시",
  ulsan: "울산광역시", sejong: "세종특별자치시", gyeonggi: "경기도", gangwon: "강원특별자치도", chungcheongbuk: "충청북도", chungbuk: "충청북도",
  chungcheongnam: "충청남도", chungnam: "충청남도", jeollabuk: "전북특별자치도", jeonbuk: "전북특별자치도", jeollanam: "전라남도", jeonnam: "전라남도",
  gyeongsangbuk: "경상북도", gyeongbuk: "경상북도", gyeongsangnam: "경상남도", gyeongnam: "경상남도", jeju: "제주특별자치도",
};

/** 사용자가 입력한 시도 이름을 정규화. 모르면 undefined */
export function normalizeSido(input?: string): string | undefined {
  if (!input) return undefined;
  const t = input.replace(/\s+/g, "");
  for (const [alias, name] of ALIAS_LIST) {
    if (t.startsWith(alias)) return name;
  }
  const en = t.toLowerCase().replace(/[^a-z]/g, "");
  return en ? Object.entries(ENGLISH).find(([k]) => en.startsWith(k))?.[1] : undefined;
}

/**
 * 기관명 같은 문자열 맨 앞에서 시도·시군구를 읽는다. 예: "서울특별시 강남구" → {sido:"서울특별시", sigungu:"강남구"}
 * 맨 앞이 시도가 아니면 undefined.
 */
export function parseLeadingRegion(text?: string): { sido: string; sigungu?: string } | undefined {
  if (!text) return undefined;
  const t = text.trim();
  for (const [alias, name] of ALIAS_LIST) {
    if (t.startsWith(alias)) {
      const rest = t.slice(alias.length).replace(/^\s+/, "");
      // 시군구 표에서 이 시도에 속하는 이름으로 시작하는지 (띄어쓰기 없는 기관명도 처리)
      let sigungu: string | undefined;
      for (const [sgg, sidos] of SIGUNGU) {
        if (rest.startsWith(sgg) && sidos.some((x) => sameSido(x, name)) && (!sigungu || sgg.length > sigungu.length)) sigungu = sgg;
      }
      return { sido: name, sigungu };
    }
  }
  return undefined;
}

/** 자유 텍스트 안에 나오는 시도 이름을 모두 찾는다 (정확도 낮음: 결과에 '추정'으로 표시할 것) */
export function findSidoMentions(text?: string): string[] {
  if (!text) return [];
  const found = new Set<string>();
  // 2026년 원자료에 나오는 "전남광주통합특별시"는 광주와 전남 둘 다로 본다
  if (/전남\s*광주\s*통합/.test(text)) found.add("전남광주통합특별시");
  for (const s of SIDO) {
    for (const a of s.aliases) {
      // "충남대학교"처럼 학교 이름에 붙은 경우는 건너뛴다
      const re = new RegExp(`${a}(?!대학|대\\b|대학교|과학기술|교육대)`);
      if (re.test(text)) {
        found.add(s.name);
        break;
      }
    }
  }
  return [...found];
}

export function sidoFromCode(code: string): string | undefined {
  const p = code.slice(0, 2);
  return SIDO.find((s) => s.codePrefixes.includes(p))?.name;
}
