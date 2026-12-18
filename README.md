# korea-benefits-mcp

나이, 사는 곳, 소득, 가구 형태, 학생·취업 상태를 말하면 **받을 수 있을 만한 정부 지원금, 청년정책, 대학 장학금**을 한 번에 찾아 주는 MCP 서버입니다. Claude Desktop, Claude Code 같은 MCP 클라이언트에 붙여서 "서울 사는 25살 취준생인데 받을 수 있는 거 있어?"처럼 물어보면 됩니다.

## 바로 쓰기 (설치·키 필요 없음)

**웹에서 바로 찾기**: https://korea-benefits-mcp.onrender.com 에서 조건을 넣으면 됩니다.

공개 서버 주소: **`https://korea-benefits-mcp.onrender.com/mcp`**

- **Claude (웹·앱)**: 설정 > 커넥터 > 사용자 지정 커넥터 추가 → 위 주소 붙여 넣기
- **Claude Code**: `claude mcp add --transport http benefits https://korea-benefits-mcp.onrender.com/mcp`
- **그 밖의 MCP 클라이언트**: Streamable HTTP 주소로 위 주소를 넣으세요.

연결한 뒤 "서울 관악구 사는 27살 취준생이고 혼자 월세 살아. 받을 수 있는 지원금 찾아줘"처럼 물어보면 됩니다. 입력한 조건은 저장하지 않으며(날짜별 연결·도구 호출 횟수만 익명으로 세어 `/stats`와 `stats` 브랜치에 공개합니다), 서버 코드는 이 저장소에 전부 공개되어 있습니다. 데이터는 하루 한 번 새로 받습니다.

## 데이터

| 출처 | 내용 | 받는 방법 |
| --- | --- | --- |
| 행정안전부 대한민국 공공서비스(혜택) 정보 (정부24·보조금24) | 중앙부처·지자체 지원 서비스 약 1만 건과 구조화된 자격 조건 | 공공데이터포털 API ([15113968](https://www.data.go.kr/data/15113968/openapi.do)) |
| 한국고용정보원 온통청년 청년정책 | 청년정책(일자리, 주거, 교육, 복지문화, 참여권리) | 온통청년 오픈API (`getPlcy`) |
| 한국장학재단 학자금지원정보(대학생) | 정부·지자체·재단·대학 장학금 약 2천 건, 월간 갱신 | 공공데이터포털 CSV 파일 ([15028252](https://www.data.go.kr/data/15028252/fileData.do)) |
| 중소벤처기업부 기업마당 지원사업 공고 (선택, 기본 꺼짐) | 중앙부처·지자체·유관기관의 중소기업·소상공인 지원사업 공고, 매일 갱신 | 공공데이터포털 API ([15157820](https://www.data.go.kr/data/15157820/openapi.do), 활용신청 후 `BIZINFO_ENABLED=1`) |

기업마당 공고는 이용조건이 출처표시·변경금지(제3유형)라서 공고명·신청기간·지원대상을 원문 그대로 보여 주고 다시 쓰지 않습니다.

## 도구

| 도구 | 하는 일 |
| --- | --- |
| `find_benefits` | 내 조건으로 찾기. 조건이 맞는 것(조건 맞음)과 정보가 더 필요한 것(확인 필요)을 점수 순으로 보여 주고, 각 항목에 **맞는 이유**와 **확인할 것**을 붙입니다. |
| `search_benefits` | 단어로 찾기 (예: "월세", "국가장학금"). 시도와 출처로 좁힐 수 있습니다. |
| `get_benefit_detail` | id로 상세 보기: 지원 대상, 선정 기준, 지원 내용, 신청 방법, 서류, 링크. 정부24 항목은 키가 있으면 상세 API를 실시간으로 불러옵니다. |
| `daily_digest` | 소상공인용 오늘의 새 공고 초안. 사업장 지역으로 최근 등록된 기업마당 공고를 마감 순으로 보여 주고, 자료가 없거나 오래되면 `BLOCKED`, 자동 판정이 안 되는 항목은 `[Needs human]`, 항목마다 출처 링크를 붙입니다. 보내기는 하지 않습니다. |
| `data_status` | 어떤 데이터가 몇 건, 언제 기준인지, 샘플인지 알려 줍니다. |

`find_benefits` 입력 (모두 선택, 모르면 비워 두기):
`age`(만 나이), `sex`, `region`(시도), `district`(시군구), `median_income_percent`(가구 소득이 기준 중위소득의 몇 %), `annual_income_manwon`(본인 연소득, 만원), `scholarship_income_bracket`(학자금 지원구간 0~10), `student`(none/elementary/middle/high/university/graduate), `employment`(employee, job_seeker, self_employed, freelancer, startup, farmer 등), `household`(single_person, single_parent, multi_child, multicultural, homeless 등), `special`(disability, veteran, basic_livelihood, near_poor 등), `pregnancy`, `married`, `business`, `interests`(관심 단어), `sources`, `include_closed`, `strict`, `limit`, `offset`, `new_since_days`(최근 며칠 안에 등록된 공고만, 기업마당 공고에만 해당).

## 빠른 시작 (키 없이, 샘플 데이터)

```bash
npm install
npm run build
npm test
node dist/src/cli.js   # stdio MCP 서버
```

키가 없으면 `sample/` 폴더의 **가상 샘플 데이터**로 동작합니다. 샘플 항목은 결과에 `[샘플]`이 붙고 상단에 경고가 나옵니다. 실제 공고가 아닙니다.

## 실제 데이터 연결

### 1. 키와 파일 준비 (본인 계정으로 신청)

1. **정부24 공공서비스 API 키**: [공공데이터포털](https://www.data.go.kr) 가입 → [대한민국 공공서비스(혜택) 정보](https://www.data.go.kr/data/15113968/openapi.do)에서 활용신청 → 마이페이지의 일반 인증키. "Encoding"과 "Decoding" 키 어느 쪽을 넣어도 됩니다.
2. **온통청년 청년정책 API 키**: [온통청년](https://www.youthcenter.go.kr) 오픈API 메뉴에서 청년정책 API 이용 신청. 공공데이터포털 키와 **다른 키**입니다.
3. **장학금 CSV**: [한국장학재단_학자금지원정보(대학생)](https://www.data.go.kr/data/15028252/fileData.do)에서 CSV 내려받기 (키 필요 없음, 매월 갱신). UTF-8, CP949 모두 읽습니다.

장학금 CSV는 공공데이터포털에 고정 다운로드 주소나 API가 없어 자동으로 받을 수 없습니다. 매달(보통 중순) 새 파일이 올라오면 내려받아 `SCHOLARSHIP_CSV`를 바꾸고 `sync --only scholarship`을 실행하세요. 파일 이름의 날짜(예: `_20261110`)를 원자료 기준일로 표시합니다.

장학금은 대부분 학기마다 모집하고 끝나서, 기본 결과에는 마감된 공고가 빠지고 "마감되어 뺀 항목 N건"으로 알려 줍니다. `include_closed: true`로 지난 공고를 보고 다음 모집을 준비할 수 있습니다.

### 2. 내려받기

```bash
export DATA_GO_KR_SERVICE_KEY="공공데이터포털 키"
export YOUTH_POLICY_API_KEY="온통청년 키"
export SCHOLARSHIP_CSV="/경로/한국장학재단_학자금지원정보.csv"   # URL도 가능
node dist/src/cli.js sync              # 세 출처 모두
node dist/src/cli.js sync --only gov24 # 하나만
node dist/src/cli.js status
```

키가 있는 출처만 받고, 나머지는 샘플로 채웁니다. 한 출처가 실패해도 이미 받은 데이터는 지워지지 않습니다. 데이터는 `~/.korea-benefits-mcp/benefits.json`에 저장됩니다 (`SUBSIDY_MCP_DATA_DIR`로 바꿀 수 있음). 서버를 띄울 때 데이터가 7일보다 오래되었으면 백그라운드에서 새로 받습니다.

### 3. Claude Desktop에 붙이기

`claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "korea-benefits": {
      "command": "node",
      "args": ["/절대경로/korea-benefits-mcp/dist/src/cli.js"],
      "env": {
        "DATA_GO_KR_SERVICE_KEY": "...",
        "YOUTH_POLICY_API_KEY": "...",
        "SCHOLARSHIP_CSV": "/절대경로/학자금지원정보.csv"
      }
    }
  }
}
```

Claude Code: `claude mcp add korea-benefits -e DATA_GO_KR_SERVICE_KEY=... -- node /절대경로/dist/src/cli.js`

npm에 올린 뒤에는 `"command": "npx", "args": ["-y", "korea-benefits-mcp"]`로 바꿀 수 있습니다.

### 4. 여러 사람이 쓰는 원격 서버 (선택)

배포 방법은 [DEPLOY.md](DEPLOY.md)에 있습니다. 서버 모드는 하루 한 번 데이터를 새로 받고, IP별 요청 수를 제한하며, `/`에 연결 안내 페이지를 보여 줍니다.

```bash
node dist/src/cli.js --http --port 8787   # POST /mcp (Streamable HTTP, 상태 없음), GET /healthz
```

서버 한 곳에서 키와 데이터를 관리하면 사용자는 키 없이 URL만 연결해 쓸 수 있습니다. 공개 운영 시에는 앞단에 HTTPS와 요청 제한을 두세요. 공공데이터 이용 조건(출처 표시 등)도 확인하세요.

## 판정 방식

- **확실히 안 되는 것은 뺍니다**: 나이 범위 밖, 다른 시도(지자체 사업), 다른 시군구, 소득 구간 초과, 학자금 지원구간 초과, 결혼 조건 불일치, 사업자 전용, 마감된 것 (`include_closed`로 포함 가능).
- **대상 특성**(장애, 한부모, 농업인, 대학생 등): 사업이 특정 대상을 지정했는데 사용자가 그 항목을 **답했고** 해당하지 않으면 뺍니다. 그 항목을 **답하지 않았으면** "확인 필요"로 남깁니다. `strict: true`면 확인 필요 항목을 모두 뺍니다.
- 정부24 supportConditions의 대상 특성 코드는 원자료에 AND/OR 구분이 없어 **하나라도 해당하면 된다**고 봅니다 (놓치는 것보다 보여 주고 확인을 권하는 쪽).
- 선정 기준, 성적, 추천, 전공, 자유 텍스트로 된 조건은 자동 판정하지 않고 "확인할 것"에 원문을 붙입니다.
- 점수: 맞은 조건이 구체적일수록(지역 한정, 대상 특성 일치) 높고, 관심 키워드와 조회수를 더합니다. 확인 필요 항목은 감점됩니다.
- 모든 결과에 "최종 자격과 신청 기간은 기관 공고에서 확인" 안내가 붙습니다.

## 환경변수

| 이름 | 뜻 |
| --- | --- |
| `DATA_GO_KR_SERVICE_KEY` | 공공데이터포털 키 (정부24). `GOV24_SERVICE_KEY`도 인식 |
| `YOUTH_POLICY_API_KEY` | 온통청년 청년정책 키 |
| `SCHOLARSHIP_CSV` | 장학금 CSV 경로 또는 URL |
| `BIZINFO_ENABLED` | `1`이면 공공데이터포털 키로 기업마당 공고도 받음 (15157820 활용신청 후). 따로 받은 키는 `BIZINFO_SERVICE_KEY` |
| `SUBSIDY_MCP_DATA_DIR` | 캐시 폴더 (기본 `~/.korea-benefits-mcp`) |
| `SUBSIDY_MCP_REFRESH_DAYS` | 자동 갱신 주기 일수 (기본 7, 0이면 끔) |
| `SUBSIDY_MCP_SAMPLE` | `0`이면 샘플 데이터를 쓰지 않음 |
| `PORT` | HTTP 모드 포트 |
| `GOV24_BASE_URL`, `YOUTH_API_URL`, `BIZINFO_URL` | API 주소 바꾸기 (테스트용) |

## 실제 데이터에서 확인한 것

원자료 형식이 바뀌면 `src/sources/*.ts`의 정규화 함수만 고치면 됩니다.

정부24는 실제 키로 확인했습니다 (2026-12-17, 10,858건, 전체 받기 약 1분): 조건 코드는 `"Y"`/`null`이고, 제한이 없으면 그 묶음의 코드를 모두 `Y`로 채우면서 "해당사항없음"(`JA0322`, `JA0410`)도 `Y`로 둡니다. 나이 제한이 없으면 `0~120`처럼 들어옵니다. `소관기관유형`은 `시군구`, `광역시도`, `교육청`, `지방출자_출연기관`, `지방공기업`, `중앙행정기관`, `공공기관`이고, 앞의 다섯은 그 지역 주민 대상으로 봅니다(10,858건 중 9,207건 지역 판정, 6건만 미판정). 2026년 자료에는 `전남광주통합특별시`가 나오며 "광주", "전남"으로 입력해도 맞도록 같은 곳으로 봅니다. `신청기한`은 자유 텍스트라 "시작~끝" 모양의 기간만 날짜로 씁니다.

장학금 CSV는 실제 파일(2026-11-10 기준, 1,944건)로 확인했습니다: CP949 인코딩, 날짜는 `YYYY-MM-DD`, `대학구분`·`학년구분`은 여러 값이 구분자 없이 붙어 있습니다(예: `4년제(5~6년제포함)전문대(2~3년제)`). 거주 지역은 1,800건을 시도·시군구로 판정하고(나머지는 읍·면 단위 등이라 "확인 필요"), 소득은 "N구간 이하", "1~6구간 이내", "N분위", "중위소득 N% 이하"를 읽습니다.

온통청년은 실제 키로 확인했습니다 (2026-12-18, 4,000건, 전체 받기 약 1분 30초): 여러 코드는 쉼표로 구분되고, `earnMaxAmt`는 만원 단위입니다. `sprtTrgtAgeLmtYn`은 Y/N 어느 쪽이든 나이가 채워진 경우가 많아 나이 값이 있으면(0이 아니면) 그대로 씁니다. 지역 코드 앞 2자리 `12`는 전남광주통합특별시입니다. 지역 코드 → 시군구 이름은 자료 안의 기관명과 정책명에서 배워(262개 중 139개) 시군구 단위로 판정하고, 모르는 코드가 섞이면 시도 단위로만 판정합니다.

## 구조

```
src/
  cli.ts              실행 진입점: serve(stdio) | --http | sync | status
  server.ts           MCP 도구 4개
  engine.ts           조건 판정, 점수, 검색
  format.ts           결과 문장 만들기
  store.ts            캐시 읽기·쓰기, 샘플 대체
  sync.ts             출처별 내려받기
  sources/gov24.ts    정부24 API → 공통 형식
  sources/youth.ts    온통청년 API → 공통 형식
  sources/scholarship.ts  장학금 CSV → 공통 형식
sample/               원자료 모양의 가상 샘플
test/                 판정, MCP, HTTP, sync(가짜 API 서버) 테스트
```

## English

**korea-benefits-mcp** is an MCP server that finds Korean government benefits (Gov24 / 보조금24, about 10,000 services), youth policies (온통청년, about 4,000) and university scholarships (Korea Student Aid Foundation, about 2,000) that match a person's age, region, income, household and student or job status. Each result explains why it matches and what still needs checking. Output is in Korean.

- Hosted endpoint (no key, no install): `https://korea-benefits-mcp.onrender.com/mcp` (Streamable HTTP)
- Tools: `find_benefits`, `search_benefits`, `get_benefit_detail`, `data_status`
- Self-host: `npm install && npm run build && node dist/src/cli.js` (stdio) or `--http`. Real data needs a data.go.kr key and an 온통청년 key (see above).

Unofficial project using public data from data.go.kr and youthcenter.go.kr. Always confirm final eligibility with the issuing agency.

## 라이선스

코드는 MIT. 데이터는 공공데이터포털(행정안전부, 한국장학재단)과 온통청년(한국고용정보원)의 공개 데이터이며 각 이용 조건을 따릅니다.
