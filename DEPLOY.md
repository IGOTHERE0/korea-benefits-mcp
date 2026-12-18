# 서버 한 곳에 띄우기

## Render 무료 (지금 쓰는 방법)

서버를 띄우면 다른 사람은 키 없이 `https://<서비스이름>.onrender.com/mcp` 주소만 Claude에 연결해 쓰면 됩니다.

무료 요금제의 특징:
- 15분 동안 요청이 없으면 잠들고, 다음 요청 때 깨어나는 데 1분쯤 걸립니다.
- 디스크가 남지 않아서 깨어날 때마다 데이터를 새로 받습니다. 세 출처를 동시에 받아 20초 남짓 걸리고, 그동안 도구는 "데이터를 준비하는 중"이라고 답합니다.
- 메모리 512MB 안에서 돌도록 맞춰 두었습니다 (실측 최대 약 305MB).

### 처음 배포
1. 이 코드를 GitHub 저장소(비공개도 됨)에 올립니다.
2. [Render](https://render.com)에 GitHub로 가입하고, Render가 그 저장소를 읽을 수 있게 허용합니다.
3. 대시보드 > New > Blueprint 에서 저장소를 고르면 `render.yaml` 대로 서비스가 만들어집니다.
4. 입력란이 나오면 `DATA_GO_KR_SERVICE_KEY`, `YOUTH_POLICY_API_KEY`에 키를 넣습니다.
5. 배포가 끝나면 `https://<서비스이름>.onrender.com/`에서 데이터 상태와 연결 방법을 볼 수 있습니다.

장학금 CSV를 바꿀 때는 새 파일을 `data/`에 넣고 Dockerfile의 `SCHOLARSHIP_CSV` 파일 이름을 바꿔 GitHub에 올리면 자동으로 다시 배포됩니다.

---

## Fly.io (항상 켜 두고 싶을 때)

월 5~6달러로 잠들지 않게 운영하려면 Fly.io를 씁니다. 데이터는 서버가 하루 한 번 새로 받고, `/data`에 남겨 재시작 후에도 바로 씁니다.

## 준비물
- Fly.io 계정 (카드 등록 필요). 1GB 메모리 기계 한 대를 항상 켜 두는 비용은 월 5~6달러 정도입니다. 정확한 금액은 Fly.io 요금표를 확인하세요.
- 공공데이터포털 키(`DATA_GO_KR_SERVICE_KEY`), 온통청년 키(`YOUTH_POLICY_API_KEY`)

## 처음 배포
```bash
fly auth login                                  # 브라우저에서 로그인
fly launch --no-deploy --copy-config            # app 이름을 정하라고 하면 원하는 이름으로
fly volumes create benefits_data --size 1 --region nrt
fly secrets set DATA_GO_KR_SERVICE_KEY=... YOUTH_POLICY_API_KEY=...
fly deploy
```
처음 켜지면 데이터를 받는 데 3분쯤 걸립니다. 그동안 도구는 "데이터를 준비하는 중"이라고 답합니다. `https://<앱이름>.fly.dev/`에서 데이터 상태와 연결 방법을 볼 수 있습니다.

## 장학금 CSV 바꾸기 (매달)
장학금 데이터는 자동으로 받을 수 없어 이미지에 파일을 넣습니다.
1. 새 CSV를 `data/` 폴더에 넣고 Dockerfile의 `SCHOLARSHIP_CSV` 파일 이름을 바꿉니다 (파일 이름의 날짜가 기준일로 표시됨).
2. `fly deploy`

## 기업마당 공고 켜기 (소상공인 공고)
1. 공공데이터포털에서 정부24 키를 받은 같은 계정으로 [15157820 중소기업 지원사업 공고 조회 서비스](https://www.data.go.kr/data/15157820/openapi.do) 활용신청을 합니다.
2. Render 대시보드 > 서비스 > Environment 에 `BIZINFO_ENABLED` = `1` 을 추가합니다. 키는 지금 있는 `DATA_GO_KR_SERVICE_KEY`를 같이 씁니다.
3. 재시작 후 `data_status` 에 "기업마당 공고 켜짐"과 건수가 보이면 됩니다. 실패하면 로그에 이유(예: 활용신청 미반영)가 찍히고 다른 출처는 그대로 동작합니다.

## 운영 설정 (환경변수)
| 이름 | 기본값 | 뜻 |
| --- | --- | --- |
| `SUBSIDY_MCP_SYNC_INTERVAL_HOURS` | 24 | 데이터 갱신 간격 |
| `RATE_LIMIT_PER_MIN` | 60 | IP 하나당 분당 요청 수 |
| `PUBLIC_URL` | 요청 주소 | 안내 페이지에 보일 주소 |

## 다른 호스팅
Docker 이미지를 돌릴 수 있는 곳이면 어디든 됩니다. 메모리 1GB, `/data` 영구 저장소, 항상 켜짐을 권장합니다. 잠드는 무료 요금제에서는 깨어날 때마다 데이터를 다시 받느라 몇 분씩 쓸 수 없습니다.
