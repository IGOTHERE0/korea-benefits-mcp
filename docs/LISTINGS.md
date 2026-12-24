# MCP 목록 사이트 등록 안내

## 지금 상태 (2026-12-22 확인)

| 목록 | 등록 | 확인한 것 |
| --- | --- | --- |
| 공식 MCP Registry | 됨 | 버전 0.1.0, 12-18 글 그대로. 이름으로만 찾아져 `korea-benefits`는 1위, `korean`·`welfare`·`subsidy`·`scholarship`·`지원금`은 안 나옴 |
| Glama | 됨 (자동) | `korean government benefits`·`benefits` 서버 중 3위, `지원금`·`청년정책` 도구 중 1·2위. `welfare`·`subsidy`·`scholarship`·`장학금`은 첫 화면에 없음 |
| PulseMCP | 안 됨 | 신규 등록을 멈춘 상태 |
| mcp.so | `korea` 태그 첫 화면에 없음 | 검색 화면은 자동 접근 금지라 확인 안 함 |
| Smithery | 확인 못 함 | 자동 접근이 막힘 |
| 카카오 PlayMCP | `지원금`·`청년`·`혜택`·`장학금` 검색에 없음 | 비슷한 서버가 이미 있음. `장학금` 검색은 결과 0건 |
| Claude 디렉터리 | 커넥터 검색(일부만 찾음)에 없음 | 유료 플랜이면 신청 가능 |

아래는 각 목록의 등록 방법입니다. 등록 신청과 공개는 기문 님 확인 뒤에만 합니다.

## 공통 문구

- 이름: Korea Benefits Finder (지원금 찾기)
- 한 줄 (영어, 100자 이하): Find Korean government subsidies, welfare benefits, youth policies & scholarships (정부 지원금 찾기).
- 한 줄 (한국어): 나이·지역·소득·가구·학생 여부를 말하면 받을 수 있는 정부 지원금, 청년정책, 장학금을 찾아 줍니다.
- 주소 (Streamable HTTP, 인증 없음): https://korea-benefits-mcp.onrender.com/mcp
- 저장소: https://github.com/IGOTHERE0/korea-benefits-mcp
- 분류: Government / Public data / Finance / Education
- 태그: korea, government, benefits, subsidy, scholarship, youth-policy, public-data
- 소개 (영어, 긴 버전):
  Searches about 10,000 Korean government services (Gov24 / 보조금24), 4,000 youth policies (온통청년) and 2,000 university scholarships (Korea Student Aid Foundation). Give your age, region, income, household type and student or job status, and it returns the programs you likely qualify for, with the reasons they match and what you still need to check. Data refreshes daily. No API key or install needed. Output is in Korean.

## 1. 공식 MCP Registry (registry.modelcontextprotocol.io)

저장소의 `server.json`을 그대로 씁니다.

```bash
# macOS/Linux: https://github.com/modelcontextprotocol/registry/releases 에서 mcp-publisher 받기
mcp-publisher login github     # 브라우저에서 GitHub 승인
mcp-publisher publish          # 저장소 폴더에서 실행
```

이 Registry에 올라가면 여러 클라이언트와 목록 사이트가 자동으로 가져갑니다.

## 2. Smithery (smithery.ai)

(2026-12-18 기록: 신규 등록 종료) smithery.ai 로그인 → Add Server(또는 /new) → URL 방식으로 위 주소를 넣습니다.

## 3. Glama (glama.ai/mcp/servers)

공개 GitHub 저장소를 자동으로 찾아 올립니다. 며칠 안에 안 보이면 사이트의 Add Server에서 저장소 주소를 넣습니다.

## 4. mcp.so

mcp.so 로그인 → Submit → 저장소 주소와 공통 문구를 넣습니다.

## 5. PulseMCP (pulsemcp.com)

2026-12-22 현재 신규 등록을 멈췄습니다. 다시 열리면 Submit 메뉴에서 저장소 주소를 넣습니다.

## 6. 카카오 PlayMCP (playmcp.kakao.com)

개발자 콘솔(카카오 로그인)에서 서버 주소를 넣고 심사를 요청합니다. [심사 정책](https://kko.kakao.com/playmcp_review): 도구 3~20개 권장, 데이터 출처가 분명해야 하고, 응답이 느리거나 시간 초과가 잦으면 반려될 수 있습니다.

## 7. Claude 디렉터리 (claude.ai/directory/manage)

유료 플랜 계정으로 **MCP connector**를 신청합니다. [필요한 것](https://claude.com/docs/connectors/building/submission.md).

- 사용 안내 주소: https://github.com/IGOTHERE0/korea-benefits-mcp/blob/main/docs/CONNECTOR.md
- 개인정보 안내 주소: https://korea-benefits-mcp.onrender.com/privacy
- 문의: https://github.com/IGOTHERE0/korea-benefits-mcp/issues
- 순위는 최근 30일 동안 서버에 메시지를 보낸 서로 다른 Claude 계정 수로 정해집니다 ([공식 설명](https://claude.com/docs/connectors/building/managing-your-listing)).
- 저장·기록 방식을 바꾸면 `src/privacy.ts`도 같이 고칩니다.
