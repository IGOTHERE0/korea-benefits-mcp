/** 개인정보 안내 화면 (/privacy). 실제 코드가 하는 일만 적는다. 저장·기록 방식을 바꾸면 여기도 같이 고친다 */
export const PRIVACY_UPDATED = "2026-12-25";
export const SUPPORT_URL = "https://github.com/IGOTHERE0/korea-benefits-mcp/issues";

export const PRIVACY_HTML = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>개인정보 안내 · Privacy Policy | 지원금 찾기</title><style>body{font-family:system-ui,sans-serif;max-width:680px;margin:40px auto;padding:0 16px;line-height:1.65;color:#222}h2{margin-top:32px;font-size:19px}hr{margin:48px 0;border:0;border-top:1px solid #ddd}small{color:#666}</style></head>
<body><h1>개인정보 안내</h1>
<p><small>지원금 찾기 (Korea Benefits Finder) · 고친 날 ${PRIVACY_UPDATED} · <a href="#en">English</a></small></p>
<p>지원금 찾기는 공공데이터로 정부 지원금, 청년정책, 장학금을 찾아 주는 비공식 무료 서비스입니다. 정부 기관이 운영하지 않습니다. 가입과 로그인이 없고, 넣은 조건은 저장하지 않습니다.</p>
<h2>받는 정보와 쓰는 곳</h2><ul>
<li><b>찾기 조건</b>: 나이, 성별, 사는 곳, 소득, 학생·취업 상태, 가구 형태, 관심 단어. 원하면 장애, 질환, 임신·출산, 보훈, 기초생활수급 여부도 넣을 수 있습니다. 모두 선택이며 그 요청의 결과를 만드는 데만 쓰고 저장하거나 기록에 남기지 않습니다.</li>
<li><b>접속 주소(IP)와 프로그램 이름</b>: 과도한 요청을 막고 사용 횟수를 나눠 세는 데 씁니다. 서버 메모리에만 있고 서버가 다시 시작되면 사라집니다.</li>
<li><b>연결 번호</b>: AI 앱이 연결할 때 서버가 무작위 번호를 만들어 줍니다. 같은 연결을 한 번만 세는 데 쓰고, 알아볼 수 없게 바꾼 값을 서버 메모리에만 둡니다. 서버가 다시 시작되면 사라지고 공개하지 않습니다.</li>
<li><b>사용 횟수</b>: 날짜별 연결·검색 횟수, 연결한 앱 이름, 들어온 링크 이름만 셉니다. 누가 무엇을 찾았는지는 들어 있지 않습니다. 이 숫자는 <a href="/stats">/stats</a>와 GitHub 저장소에 공개하고 기한 없이 보관합니다.</li>
<li><b>브라우저 표시</b>: 웹 화면은 첫 검색인지 알기 위해 브라우저 저장소에 표시(kbm_seen) 하나를 남깁니다. 브라우저의 사이트 데이터를 지우면 없어집니다.</li></ul>
<p>이름, 연락처, 주민등록번호, 대화 내용은 요구하지 않습니다. 검색 칸에 넣지 마세요.</p>
<h2>다른 곳에 전달하는 정보</h2><ul>
<li>항목 상세를 볼 때 그 항목의 번호만 공공데이터포털(정부24 API)에 보냅니다. 찾기 조건은 보내지 않습니다.</li>
<li>서버는 Render(싱가포르)에서 돌아가며, Render가 서비스 운영을 위해 접속 정보를 처리할 수 있습니다. <a href="https://render.com/privacy">Render 개인정보 처리방침</a></li>
<li>Claude 같은 AI 앱에서 쓰면 대화는 그 앱의 개인정보 처리방침을 따릅니다.</li>
<li>개인정보를 팔거나 광고에 쓰지 않습니다.</li></ul>
<h2>보관과 삭제</h2><p>찾기 조건은 응답을 보낸 뒤 남지 않아 지울 기록이 없습니다. 서버 작동 기록에는 데이터 갱신과 오류 종류만 남고, 최대 7일 뒤 지워집니다.</p>
<h2>문의</h2><p><a href="${SUPPORT_URL}">GitHub 문의 게시판</a>에 남겨 주세요. 누구나 볼 수 있는 곳이니 개인정보는 적지 마세요. 내용이 바뀌면 이 화면과 고친 날을 바꿉니다.</p>
<hr><div lang="en" id="en"><h1>Privacy Policy</h1>
<p>Korea Benefits Finder is a free, unofficial service that searches public data on Korean government benefits, youth policies and scholarships. It is not run by any government agency. There is no account or sign-in, and the conditions you enter are not stored.</p>
<h2>What we receive and why</h2><ul>
<li><b>Search conditions</b>: age, sex, region, income, student or job status, household type and keywords. You may also choose to give disability, illness, pregnancy or childbirth, veteran or basic-livelihood status. All are optional, used only to produce that response, and never stored or logged.</li>
<li><b>IP address and client name</b>: used for rate limiting and to separate usage counts. Kept only in server memory and lost when the server restarts.</li>
<li><b>Connection number</b>: the server gives each connecting AI app a random number, used to count one connection only once. Only a hashed form is kept, in server memory. It is lost when the server restarts and is never published.</li>
<li><b>Usage counts</b>: daily totals of connections and searches, connecting app names and referral link names. They do not show who searched for what. They are published at <a href="/stats">/stats</a> and in the GitHub repository, and kept indefinitely.</li>
<li><b>Browser marker</b>: the web page saves one local storage entry (kbm_seen) to tell whether a search is the first one. Clearing site data removes it.</li></ul>
<p>We never ask for names, contact details, resident registration numbers or conversation content. Please do not enter them.</p>
<h2>Sharing</h2><ul>
<li>When you open a program's details, only that program's ID is sent to the Korean Public Data Portal (Gov24 API). Your conditions are not sent.</li>
<li>The server is hosted on Render (Singapore), which may process connection data to run its service. <a href="https://render.com/privacy">Render privacy policy</a></li>
<li>If you use this through an AI app such as Claude, your conversation is covered by that app's own privacy policy.</li>
<li>We do not sell personal data or use it for advertising.</li></ul>
<h2>Retention and deletion</h2><p>Search conditions are gone once the response is sent, so there is no record to delete. Server logs hold only data-refresh messages and error types, and are deleted within 7 days.</p>
<h2>Contact</h2><p>Open an issue on <a href="${SUPPORT_URL}">GitHub</a>. Issues are public, so please leave out personal information. If this policy changes, this page and its date will be updated.</p></div>
</body></html>`;
