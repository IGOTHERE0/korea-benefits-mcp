/** 웹 입력 화면: MCP를 모르는 사람도 조건을 넣어 바로 찾을 수 있게 */
import type { Benefit, CacheFile, Profile, SourceKey } from "./types.js";
import { SOURCE_LABEL } from "./types.js";
import { applyStatus, evaluate, findForProfile, STATUS_LABEL } from "./engine.js";

/** MCP 도구와 웹이 같이 쓰는 찾기 */
export function runFind(data: CacheFile, p: Profile, o: { sources?: SourceKey[]; includeClosed?: boolean; strict?: boolean; offset?: number; limit?: number }) {
  const results = findForProfile(data.benefits, p, { sources: o.sources, includeClosed: o.includeClosed, strict: o.strict });
  const offset = o.offset ?? 0;
  const shown = results.slice(offset, offset + (o.limit ?? 15));
  // 마감되어 빠졌지만 조건은 맞는 항목 수 (장학금은 학기마다 다시 모집하는 경우가 많다)
  let closedHidden = 0;
  if (!o.includeClosed) {
    const src = o.sources?.length ? new Set(o.sources) : undefined;
    for (const b of data.benefits) {
      if (src && !src.has(b.source)) continue;
      if (applyStatus(b) === "closed" && evaluate(b, p, { includeClosed: true, strict: o.strict })) closedHidden++;
    }
  }
  return { results, shown, offset, closedHidden };
}

const STUDENT = ["none", "elementary", "middle", "high", "university", "university_leave", "graduate"] as const;
const EMPLOY = ["employee", "job_seeker", "self_employed", "freelancer", "day_worker", "short_term", "startup", "farmer", "fisher", "livestock", "forestry", "sme_worker"];
const HOUSE = ["single_person", "single_parent", "multi_child", "multicultural", "north_korean_defector", "homeless", "new_resident", "extended_family"];
const SPECIAL = ["disability", "veteran", "illness", "basic_livelihood", "near_poor", "military", "foreigner"];

const num = (v: unknown, min: number, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
};
const str = (v: unknown, max = 40) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const list = (v: unknown, allowed: string[]) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && allowed.includes(x)) : undefined);

/** 웹 폼 JSON → 프로필 (모르는 값은 버린다) */
export function profileFromWeb(a: Record<string, unknown>): Profile {
  return {
    age: num(a.age, 0, 120),
    sex: a.sex === "male" || a.sex === "female" ? a.sex : undefined,
    sido: str(a.region),
    sigungu: str(a.district),
    annualIncomeManwon: num(a.annual_income_manwon, 0, 1_000_000),
    medianIncomePercent: num(a.median_income_percent, 0, 1000),
    student: STUDENT.includes(a.student as any) ? (a.student as Profile["student"]) : undefined,
    occupations: list(a.employment, EMPLOY) as Profile["occupations"],
    household: list(a.household, HOUSE) as Profile["household"],
    special: list(a.special, SPECIAL),
    married: typeof a.married === "boolean" ? a.married : undefined,
    keywords: str(a.interests, 60),
  };
}

function linkFor(b: Benefit): string {
  // 청년정책은 원자료 링크가 기관 홈페이지인 경우가 많아 온통청년 상세 화면으로 보낸다
  if (b.source === "youth") return `https://www.youthcenter.go.kr/youthPolicy/ythPlcyTotalSearch/ythPlcyDetail/${encodeURIComponent(b.sourceId)}`;
  if (b.url && /^https?:\/\//.test(b.url)) return b.url;
  // 링크가 없으면 검색 엔진 대신 공식 화면으로 보낸다
  if (b.source === "gov24") return `https://www.gov.kr/portal/rcvfvrSvc/dtlEx/${encodeURIComponent(b.sourceId)}`;
  return "https://www.kosaf.go.kr/";
}

/** 링크가 어느 사이트로 가는지 사람이 읽는 이름 (공식 출처 표시용) */
export function siteOf(url: string): string {
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
  if (host.endsWith("youthcenter.go.kr")) return "온통청년";
  if (host.endsWith("gov.kr")) return "정부24";
  if (host.endsWith("bokjiro.go.kr")) return "복지로";
  if (host.endsWith("kosaf.go.kr")) return "한국장학재단";
  return host;
}

export function webFind(data: CacheFile, a: Record<string, unknown>) {
  const p = profileFromWeb(a);
  const offset = num(a.offset, 0, 5000) ?? 0;
  const { results, shown, closedHidden } = runFind(data, p, { strict: a.strict === true, offset, limit: 20 });
  return {
    total: results.length,
    matches: results.filter((r) => r.verdict === "match").length,
    closedHidden,
    offset,
    items: shown.map((r) => ({
      id: r.benefit.id,
      source: SOURCE_LABEL[r.benefit.source],
      title: r.benefit.title,
      provider: r.benefit.provider,
      verdict: r.verdict === "match" ? "조건 맞음" : "확인 필요",
      status: STATUS_LABEL[r.status],
      support: (r.benefit.support || r.benefit.summary || "").replace(/\s+/g, " ").slice(0, 180),
      reasons: r.reasons.slice(0, 4),
      checks: r.checks.slice(0, 4).map((c) => c.replace(/\s+/g, " ").slice(0, 160)),
      url: linkFor(r.benefit),
      site: siteOf(linkFor(r.benefit)),
    })),
  };
}

const opt = (pairs: [string, string][]) => pairs.map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
const boxes = (name: string, pairs: [string, string][]) =>
  pairs.map(([v, l]) => `<label class="chk"><input type="checkbox" name="${name}" value="${v}"> ${l}</label>`).join("");

export function webForm(): string {
  const sidos = ["서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종", "경기", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"];
  return `<form id="f" autocomplete="off">
<div class="row"><label>만 나이<input name="age" type="number" min="0" max="120" inputmode="numeric" placeholder="예: 27"></label>
<label>성별<select name="sex">${opt([["", "선택 안 함"], ["male", "남성"], ["female", "여성"]])}</select></label></div>
<div class="row"><label>사는 시도<select name="region"><option value="">선택 안 함</option>${sidos.map((s) => `<option>${s}</option>`).join("")}</select></label>
<label>시군구<input name="district" placeholder="예: 관악구"></label></div>
<div class="row"><label>본인 연소득(만원)<input name="annual_income_manwon" type="number" min="0" inputmode="numeric" placeholder="소득 없으면 0"></label>
<label>가구 소득 (기준 중위소득 %)<input name="median_income_percent" type="number" min="0" inputmode="numeric" placeholder="모르면 비워 두기"></label></div>
<div class="row"><label>학생<select name="student">${opt([["", "선택 안 함"], ["none", "학생 아님"], ["high", "고등학생"], ["university", "대학생(재학)"], ["university_leave", "대학 휴학생"], ["graduate", "대학원생"], ["middle", "중학생"], ["elementary", "초등학생"]])}</select></label>
<label>결혼<select name="married">${opt([["", "선택 안 함"], ["false", "미혼"], ["true", "기혼"]])}</select></label></div>
<fieldset><legend>일 (해당하는 것 모두)</legend>${boxes("employment", [["job_seeker", "구직 중·미취업"], ["employee", "직장인"], ["sme_worker", "중소기업 재직"], ["self_employed", "자영업"], ["freelancer", "프리랜서"], ["startup", "창업 준비"], ["farmer", "농업"]])}</fieldset>
<fieldset><legend>가구</legend>${boxes("household", [["single_person", "1인 가구"], ["homeless", "무주택"], ["single_parent", "한부모"], ["multi_child", "다자녀"], ["multicultural", "다문화"]])}<label class="chk"><input type="checkbox" name="household_none"> 해당 없음</label></fieldset>
<fieldset><legend>해당 사항</legend>${boxes("special", [["disability", "장애"], ["basic_livelihood", "기초생활수급"], ["near_poor", "차상위"], ["veteran", "보훈대상"]])}<label class="chk"><input type="checkbox" name="special_none"> 해당 없음</label></fieldset>
<label>관심 단어<input name="interests" placeholder="예: 월세, 취업, 장학금"></label>
<label class="chk"><input type="checkbox" name="strict"> 조건이 확실히 맞는 것만 보기</label>
<button type="submit">찾기</button>
</form>
<div id="out" aria-live="polite"></div>`;
}

/** 주소의 utm 값을 이 탭에 기억해 두었다가 검색할 때 같이 보낸다 (어느 쇼츠에서 왔는지 세기 위해) */
const REF_JS = `(()=>{const q=new URLSearchParams(location.search),c=x=>(x||'').replace(/[^\\w.\\-]/g,'').slice(0,30);const s=c(q.get('utm_source')),w=c(q.get('utm_content')||q.get('utm_campaign')||q.get('ref'));if(s||w)sessionStorage.setItem('kbm_ref',(s||'direct')+(w?':'+w:''))})();`;

export const WEB_STYLE = `form label{display:block;margin:8px 0;font-size:14px;flex:1}form input:not([type=checkbox]),form select{display:block;width:100%;box-sizing:border-box;padding:8px;font-size:16px;border:1px solid #ccc;border-radius:6px;margin-top:4px}
.row{display:flex;gap:12px}fieldset{border:1px solid #ddd;border-radius:6px;margin:10px 0;padding:6px 10px}legend{font-size:14px}.chk{display:inline-block!important;margin:4px 12px 4px 0!important}
button{display:block;width:100%;margin-top:12px;padding:12px 20px;font-size:16px;border:0;border-radius:6px;background:#1a56db;color:#fff;cursor:pointer}
.card{border:1px solid #e3e3e3;border-radius:8px;padding:12px;margin:12px 0}.card h3{margin:0 0 4px;font-size:17px}.meta{font-size:13px;color:#666}.badge{font-size:12px;padding:1px 6px;border-radius:4px;margin-right:6px}.ok{background:#e6f4ea;color:#1e6b34}.maybe{background:#fff4e0;color:#8a5300}
.card ul{margin:6px 0;padding-left:18px;font-size:14px}.sum{font-weight:600;margin-top:16px}`;

export const WEB_SCRIPT = `<script>
${REF_JS}
const f=document.getElementById('f'),out=document.getElementById('out');let last=null;
function el(t,c,x){const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function body(off){const d=new FormData(f),o={offset:off};for(const k of ['age','sex','region','district','annual_income_manwon','median_income_percent','student','interests']){const v=d.get(k);if(v)o[k]=v}
const m=d.get('married');if(m)o.married=m==='true';
for(const k of ['employment','household','special']){const v=d.getAll(k);if(v.length||d.get(k+'_none'))o[k]=v}
o.strict=!!d.get('strict');if(!localStorage.getItem('kbm_seen')){o.first=true}const rf=sessionStorage.getItem('kbm_ref');if(rf)o.ref=rf;return o}
async function go(off){const o=body(off);if(!off){out.textContent='찾는 중…'}
const r=await fetch('/api/find',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(o)});
if(!r.ok){out.textContent=r.status===429?'요청이 너무 많아요. 잠시 뒤 다시 해 주세요.':'지금은 찾을 수 없어요. 잠시 뒤 다시 해 주세요.';return}
localStorage.setItem('kbm_seen','1');const j=await r.json();if(!off){out.textContent='';
out.appendChild(el('p','sum','조건에 맞는 것 '+j.matches+'건, 확인이 더 필요한 것 '+(j.total-j.matches)+'건'+(j.closedHidden?' (이미 마감된 '+j.closedHidden+'건은 뺐어요)':'')))}
const old=document.getElementById('more');if(old)old.remove();
for(const it of j.items){const c=el('div','card');const h=el('h3');const a=el('a',null,it.title);a.href=it.url;a.target='_blank';a.rel='noopener';h.appendChild(a);c.appendChild(h);
const mt=el('div','meta');mt.appendChild(el('span','badge '+(it.verdict==='조건 맞음'?'ok':'maybe'),it.verdict));mt.appendChild(document.createTextNode(it.source+' · '+it.status+' · '+it.provider));c.appendChild(mt);
if(it.support)c.appendChild(el('p',null,it.support));
if(it.reasons.length){const u=el('ul');for(const x of it.reasons)u.appendChild(el('li',null,'맞는 이유: '+x));c.appendChild(u)}
if(it.checks.length){const u=el('ul');for(const x of it.checks)u.appendChild(el('li',null,'확인할 것: '+x));c.appendChild(u)}
out.appendChild(c)}
if(j.offset+j.items.length<j.total){const b=el('button',null,'더 보기');b.id='more';b.type='button';b.onclick=()=>go(j.offset+j.items.length);out.appendChild(b)}
if(!off)out.appendChild(el('p','meta','공공데이터로 자동 판정한 결과예요. 최종 자격과 신청 기간은 각 기관 공고에서 꼭 확인하세요.'))}
f.addEventListener('submit',e=>{e.preventDefault();go(0)});
</script>`;

const SIDOS = ["서울", "경기", "인천", "부산", "대구", "광주", "대전", "울산", "세종", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"];

/** 쇼츠 고정 댓글에서 들어오는 휴대폰용 짧은 화면: 세 가지만 고르면 바로 찾는다 */
export function shortsPage(): string {
  const chip = (name: string, v: string, l: string, type = "radio") => `<label class="chip"><input type="${type}" name="${name}" value="${v}"><span>${l}</span></label>`;
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>청년 지원금 30초 찾기</title><meta name="description" content="나이, 사는 곳, 지금 상황만 고르면 받을 수 있는 청년 지원금을 찾아 드려요. 정부24·온통청년 공식 공고로 연결돼요.">
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;background:#f5f6f8;color:#191f28;line-height:1.5;-webkit-text-size-adjust:100%}
main{max-width:480px;margin:0 auto;padding:28px 18px 40px}
h1{font-size:26px;line-height:1.3;margin:0 0 6px;letter-spacing:-.5px}.lead{margin:0 0 22px;color:#4e5968;font-size:15px}
.q{background:#fff;border-radius:16px;padding:16px;margin-bottom:12px}.q h2{font-size:15px;margin:0 0 10px;color:#333d4b}
input[type=number],select{width:100%;font-size:17px;padding:12px;border:1px solid #d1d6db;border-radius:10px;background:#fff;color:inherit}
.chips{display:flex;flex-wrap:wrap;gap:8px}.chip input{position:absolute;opacity:0;pointer-events:none}.chip span{display:inline-block;padding:9px 14px;border-radius:999px;background:#f2f4f6;font-size:15px;cursor:pointer;user-select:none}
.chip input:checked+span{background:#3182f6;color:#fff}.chip input:focus-visible+span{outline:2px solid #3182f6;outline-offset:2px}
button{width:100%;padding:16px;font-size:17px;font-weight:700;border:0;border-radius:14px;background:#3182f6;color:#fff;cursor:pointer;margin-top:6px}button:disabled{opacity:.6}
#out{margin-top:22px}.sum{font-weight:700;font-size:17px;margin:0 0 10px}.note{font-size:13px;color:#6b7684}
.card{background:#fff;border-radius:16px;padding:16px;margin:10px 0}.card h3{margin:6px 0 4px;font-size:17px;line-height:1.35}.card p{margin:6px 0;font-size:14px;color:#4e5968}
.tags{display:flex;gap:6px;flex-wrap:wrap;font-size:12px}.tag{padding:2px 8px;border-radius:6px;background:#f2f4f6;color:#4e5968}.ok{background:#e8f3ff;color:#1b64da}.maybe{background:#fff3e0;color:#b25e00}
.sup{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.card ul{margin:6px 0 0;padding-left:18px;font-size:13px;color:#4e5968}
.go{display:block;margin-top:10px;padding:11px;border-radius:10px;background:#f2f4f6;color:#191f28;text-decoration:none;text-align:center;font-size:15px;font-weight:600}
.more{background:#fff;color:#3182f6;border:1px solid #d1d6db}
footer{margin-top:28px;font-size:12px;color:#8b95a1}footer a{color:#6b7684}
</style></head>
<body><main>
<h1>나도 받을 수 있는<br>청년 지원금, 30초면 찾아요</h1>
<p class="lead">세 가지만 고르세요. 가입도, 이름도 필요 없어요.</p>
<form id="f" autocomplete="off">
<div class="q"><h2>1. 만 나이</h2><input name="age" type="number" min="15" max="45" inputmode="numeric" placeholder="예: 27" required></div>
<div class="q"><h2>2. 사는 곳</h2><select name="region" required><option value="">시도를 골라 주세요</option>${SIDOS.map((s) => `<option>${s}</option>`).join("")}</select></div>
<div class="q"><h2>3. 지금 나는</h2><div class="chips">${chip("st", "job", "취업 준비 중")}${chip("st", "work", "직장인")}${chip("st", "univ", "대학생")}${chip("st", "etc", "해당 없음")}</div></div>
<div class="q"><h2>관심 있는 것 <span class="note">(고르지 않아도 돼요)</span></h2><div class="chips">${chip("in", "월세 주거 전세", "월세·주거", "checkbox")}${chip("in", "취업 일자리 구직", "취업", "checkbox")}${chip("in", "저축 자산 적금", "목돈 모으기", "checkbox")}${chip("in", "교통", "교통비", "checkbox")}${chip("in", "장학금 학자금", "장학금", "checkbox")}${chip("in", "창업", "창업", "checkbox")}</div></div>
<button type="submit" id="btn">내 지원금 찾기</button>
</form>
<div id="out" aria-live="polite"></div>
<footer><p>공공데이터포털(행정안전부 보조금24, 한국장학재단)과 온통청년(한국고용정보원)의 공개 데이터로 자동 판정한 결과예요. 최종 자격과 신청 기간은 각 기관의 공식 공고에서 꼭 확인하세요. 입력한 내용은 저장하지 않아요.</p>
<p><a href="/">소득·가구 조건까지 넣어 더 자세히 찾기</a></p></footer>
</main>
<script>
${REF_JS}
const f=document.getElementById('f'),out=document.getElementById('out'),btn=document.getElementById('btn');
function el(t,c,x){const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
const ST={job:{employment:['job_seeker'],student:'none'},work:{employment:['employee'],student:'none'},univ:{student:'university'},etc:{}};
function body(off){const d=new FormData(f),o={offset:off,age:d.get('age'),region:d.get('region')};Object.assign(o,ST[d.get('st')]||{});
const ins=d.getAll('in');if(ins.length)o.interests=ins.join(' ');if(!localStorage.getItem('kbm_seen'))o.first=true;const rf=sessionStorage.getItem('kbm_ref');if(rf)o.ref=rf;return o}
async function go(off){const o=body(off);if(!off){out.textContent='';out.appendChild(el('p','note','찾는 중이에요… 처음엔 몇 초 걸릴 수 있어요.'));btn.disabled=true}
let r;try{r=await fetch('/api/find',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(o)})}catch{r={ok:false,status:0}}
btn.disabled=false;if(!r.ok){out.textContent=r.status===429?'요청이 너무 많아요. 잠시 뒤 다시 해 주세요.':r.status===503?'데이터를 준비하는 중이에요. 30초 뒤 다시 눌러 주세요.':'지금은 찾을 수 없어요. 잠시 뒤 다시 해 주세요.';return}
localStorage.setItem('kbm_seen','1');const j=await r.json();
if(!off){out.textContent='';out.appendChild(el('p','sum',j.matches?'조건이 맞는 지원 '+j.matches+'건을 찾았어요':'확인해 볼 만한 지원 '+j.total+'건을 찾았어요'));
if(j.total>j.matches&&j.matches)out.appendChild(el('p','note','그 밖에 조건을 더 확인해야 하는 것 '+(j.total-j.matches)+'건도 아래에 이어서 보여 드려요.'))}
const old=document.getElementById('more');if(old)old.remove();
for(const it of j.items){const c=el('div','card');const tg=el('div','tags');tg.appendChild(el('span','tag '+(it.verdict==='조건 맞음'?'ok':'maybe'),it.verdict));tg.appendChild(el('span','tag',it.status));c.appendChild(tg);
c.appendChild(el('h3',null,it.title));if(it.support)c.appendChild(el('p','sup',it.support));c.appendChild(el('p','note',it.provider));
if(it.checks.length){const u=el('ul');for(const x of it.checks.slice(0,2))u.appendChild(el('li',null,'확인할 것: '+x));c.appendChild(u)}
const st=it.site||({'youthcenter.go.kr':'온통청년','gov.kr':'정부24','kosaf.go.kr':'한국장학재단'})[new URL(it.url).hostname.replace(/^www\\./,'')]||'';const a=el('a','go',(st?st+'에서 ':'')+'공식 공고 보기');a.href=it.url;a.target='_blank';a.rel='noopener';c.appendChild(a);out.appendChild(c)}
if(j.offset+j.items.length<j.total){const b=el('button','more','더 보기');b.id='more';b.type='button';b.onclick=()=>go(j.offset+j.items.length);out.appendChild(b)}
if(!off)out.scrollIntoView({behavior:'smooth'})}
f.addEventListener('submit',e=>{e.preventDefault();go(0)});
</script></body></html>`;
}
