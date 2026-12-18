# MCP 목록 사이트 등록 안내

저장소를 공개(Public)로 바꾼 뒤에 등록합니다. 모두 기문 님 GitHub 계정으로 로그인해야 합니다.

## 공통 문구

- 이름: Korea Benefits Finder (지원금 찾기)
- 한 줄 (영어): Find Korean government benefits, youth policies and scholarships that match your situation.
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

smithery.ai 로그인 → Add Server(또는 /new) → URL 방식으로 위 주소를 넣습니다.

## 3. Glama (glama.ai/mcp/servers)

공개 GitHub 저장소를 자동으로 찾아 올립니다. 며칠 안에 안 보이면 사이트의 Add Server에서 저장소 주소를 넣습니다.

## 4. mcp.so

mcp.so 로그인 → Submit → 저장소 주소와 공통 문구를 넣습니다.

## 5. PulseMCP (pulsemcp.com)

Submit 메뉴에서 저장소 주소를 넣습니다. 공식 Registry에서도 가져갑니다.
