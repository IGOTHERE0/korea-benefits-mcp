# 지원금 찾기 커넥터 안내 (Korea Benefits Finder)

[English](#english)

나이, 사는 곳, 소득, 학생·취업 상태를 말하면 받을 수 있을 만한 정부 지원금, 청년정책, 대학 장학금을 찾아 줍니다. 공공데이터를 쓰는 비공식 무료 서비스이며 정부 기관이 운영하지 않습니다.

## 연결하기

1. Claude에서 **Customize > Connectors**를 열고 사용자 지정 커넥터를 추가합니다.
2. 주소에 `https://korea-benefits-mcp.onrender.com/mcp`를 넣습니다. 가입, 로그인, 키는 필요 없습니다.
3. 대화에서 **+ > Connectors**로 커넥터를 켜고 물어봅니다.

## 이렇게 물어보세요

- "서울 관악구에 혼자 사는 27살 취준생이야. 받을 수 있는 월세 지원 찾아줘."
- "부산에 사는 21살 대학생이고 학자금 지원구간은 4구간이야. 신청할 수 있는 장학금 알려줘."
- "대전에서 가게를 하고 있어. 소상공인이 받을 수 있는 지원금 찾아줘."

마음에 드는 항목이 있으면 "첫 번째 거 신청 방법이랑 서류 알려줘"처럼 이어서 물어보면 됩니다.

## 도구 (모두 읽기 전용)

| 도구 | 하는 일 |
| --- | --- |
| `find_benefits` | 내 조건에 맞는 지원을 순위대로 보여 줍니다. |
| `search_benefits` | 이름이나 주제로 찾습니다. |
| `get_benefit_detail` | 대상, 신청 방법, 서류, 공식 링크를 보여 줍니다. |
| `data_status` | 자료 건수와 기준일을 알려 줍니다. |

신청을 대신하거나 정보를 바꾸지 않습니다.

## 알아 둘 점

- 자료: 정부24(행정안전부), 온통청년(한국고용정보원), 한국장학재단 공개 데이터.
- 정부24와 온통청년은 하루 한 번 새로 받고, 장학금은 새 파일이 나오면 직접 바꿉니다.
- 금액과 자격은 자동으로 읽은 결과입니다. 신청 전에 공식 공고를 꼭 확인하세요.

## 잘 안 될 때

- **"데이터를 준비하는 중"**: 서버가 막 다시 켜진 때입니다. 1분 뒤 다시 물어보세요.
- **연결이 안 됨**: 1분 뒤 다시 연결해 보세요. 주소 끝에 `/mcp`가 있는지도 확인하세요.
- **지역을 읽지 못함**: "서울", "경기"처럼 시도 이름을 먼저 말하고 시군구를 이어서 말하세요.
- **결과가 너무 많음**: 나이, 소득, 학생·취업 상태를 더 알려 주거나 "확실히 맞는 것만"이라고 말하세요.

문의: [GitHub 문의 게시판](https://github.com/IGOTHERE0/korea-benefits-mcp/issues) (공개된 곳이니 개인정보는 적지 마세요) · [개인정보 안내](https://korea-benefits-mcp.onrender.com/privacy)

---

## English

Tell Claude your age, region, income and student or job status, and Korea Benefits Finder looks up Korean government subsidies, youth policies and university scholarships you may qualify for. It is a free, unofficial service built on public data and is not run by any government agency. Results are in Korean, and Claude can explain them in your language.

### Connect

1. In Claude, open **Customize > Connectors** and add a custom connector.
2. Enter `https://korea-benefits-mcp.onrender.com/mcp`. No account, sign-in or key is needed.
3. In a chat, turn it on from **+ > Connectors** and ask.

### Example prompts

- "I'm 27, job hunting and living alone in Gwanak-gu, Seoul. Find rent support I could get."
- "I'm a 21-year-old university student in Busan in student aid bracket 4. Which scholarships can I apply for?"
- "I run a small shop in Daejeon. Find subsidies for small business owners."

### Tools (all read-only)

- `find_benefits`: ranks programs that match your conditions
- `search_benefits`: searches by name or topic
- `get_benefit_detail`: shows eligibility, how to apply, documents and official links
- `data_status`: shows record counts and data dates

It does not submit applications or change any data.

### Good to know

Data comes from Gov24 (Ministry of the Interior and Safety), Youth Center (Korea Employment Information Service) and the Korea Student Aid Foundation. Amounts and eligibility are read automatically, so check the official notice before applying.

### Troubleshooting

- **"데이터를 준비하는 중" (preparing data)**: the server has just restarted. Ask again in a minute.
- **Cannot connect**: try again in a minute, and check that the address ends in `/mcp`.
- **Region not recognized**: give the province or metropolitan city first, such as Seoul or Gyeonggi, then the district.
- **Too many results**: add your age, income and student or job status, or ask for exact matches only.

Support: [GitHub Issues](https://github.com/IGOTHERE0/korea-benefits-mcp/issues) (public, so leave out personal information) · [Privacy policy](https://korea-benefits-mcp.onrender.com/privacy)
