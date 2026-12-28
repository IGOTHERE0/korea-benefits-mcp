/** 웹 입력 화면: MCP를 모르는 사람도 조건을 넣어 바로 찾을 수 있게 */
import type { Benefit, CacheFile, Profile, SourceKey } from "./types.js";
import { SOURCE_LABEL } from "./types.js";
import { applyStatus, evaluate, findForProfile, prepareProfile, STATUS_LABEL } from "./engine.js";
import { amountText, rankResults } from "./rank.js";
import { todayKST } from "./util.js";

/** MCP 도구와 웹이 같이 쓰는 찾기 */
export function runFind(data: CacheFile, p: Profile, o: { sources?: SourceKey[]; includeClosed?: boolean; strict?: boolean; offset?: number; limit?: number }) {
  // 받을 금액·조건·마감을 합친 점수로 1순위부터 정렬
  const results = rankResults(findForProfile(data.benefits, p, { sources: o.sources, includeClosed: o.includeClosed, strict: o.strict }), { hasKeywords: !!p.keywords?.trim(), profile: p });
  const offset = o.offset ?? 0;
  const shown = results.slice(offset, offset + (o.limit ?? 15));
  // 마감되어 빠졌지만 조건은 맞는 항목 수 (장학금은 학기마다 다시 모집하는 경우가 많다)
  let closedHidden = 0;
  if (!o.includeClosed) {
    const src = o.sources?.length ? new Set(o.sources) : undefined;
    const today = todayKST();
    const opts = { includeClosed: true, strict: o.strict, today, prepared: prepareProfile(p) };
    for (const b of data.benefits) {
      if (src && !src.has(b.source)) continue;
      if (applyStatus(b, today) === "closed" && evaluate(b, p, opts)) closedHidden++;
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
  return `https://www.google.com/search?q=${encodeURIComponent(b.title + " " + b.provider)}`;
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
    items: shown.map((r, i) => ({
      rank: offset + i + 1,
      id: r.benefit.id,
      source: SOURCE_LABEL[r.benefit.source],
      title: r.benefit.title,
      provider: r.benefit.provider,
      verdict: r.verdict === "match" ? "조건 맞음" : "확인 필요",
      status: STATUS_LABEL[r.status],
      // 신청 기간(YYYY-MM-DD). 원문에 없으면 null. 돈 지도 앱의 캘린더(.ics)·마감 알림에 쓴다
      applyStart: r.benefit.applyStart ?? null,
      applyEnd: r.benefit.applyEnd ?? null,
      amount: amountText(r.rank),
      amountWon: r.rank.amount ? r.rank.amount.totalWon : null,
      amountKind: r.rank.amount?.kind ?? null,
      score: r.rank.total,
      why: r.rank.why,
      support: (r.benefit.support || r.benefit.summary || "").replace(/\s+/g, " ").slice(0, 180),
      reasons: r.reasons.slice(0, 4),
      checks: r.checks.slice(0, 4).map((c) => c.replace(/\s+/g, " ").slice(0, 160)),
      url: linkFor(r.benefit),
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

export const WEB_STYLE = `form label{display:block;margin:8px 0;font-size:14px;flex:1}form input:not([type=checkbox]),form select{display:block;width:100%;box-sizing:border-box;padding:8px;font-size:16px;border:1px solid #ccc;border-radius:6px;margin-top:4px}
.row{display:flex;gap:12px}fieldset{border:1px solid #ddd;border-radius:6px;margin:10px 0;padding:6px 10px}legend{font-size:14px}.chk{display:inline-block!important;margin:4px 12px 4px 0!important}
button{display:block;width:100%;margin-top:12px;padding:12px 20px;font-size:16px;border:0;border-radius:6px;background:#1a56db;color:#fff;cursor:pointer}
.card{border:1px solid #e3e3e3;border-radius:8px;padding:12px;margin:12px 0}.card h3{margin:0 0 4px;font-size:17px}.meta{font-size:13px;color:#666}.badge{font-size:12px;padding:1px 6px;border-radius:4px;margin-right:6px}.ok{background:#e6f4ea;color:#1e6b34}.maybe{background:#fff4e0;color:#8a5300}
.rank{display:inline-block;font-size:13px;font-weight:700;color:#fff;background:#1a56db;border-radius:4px;padding:1px 7px;margin-right:8px;vertical-align:middle}.amt{font-weight:600;margin:6px 0 2px;color:#1e3a8a}
.card ul{margin:6px 0;padding-left:18px;font-size:14px}.sum{font-weight:600;margin-top:16px}`;

export const WEB_SCRIPT = `<script>
const f=document.getElementById('f'),out=document.getElementById('out');let last=null;
function el(t,c,x){const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function body(off){const d=new FormData(f),o={offset:off};for(const k of ['age','sex','region','district','annual_income_manwon','median_income_percent','student','interests']){const v=d.get(k);if(v)o[k]=v}
const m=d.get('married');if(m)o.married=m==='true';
for(const k of ['employment','household','special']){const v=d.getAll(k);if(v.length||d.get(k+'_none'))o[k]=v}
o.strict=!!d.get('strict');if(!localStorage.getItem('kbm_seen')){o.first=true}const fr=new URLSearchParams(location.search).get('from');if(fr)o.from=fr;return o}
async function go(off){const o=body(off);if(!off){out.textContent='찾는 중…'}
const r=await fetch('/api/find',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(o)});
if(!r.ok){out.textContent=r.status===429?'요청이 너무 많아요. 잠시 뒤 다시 해 주세요.':'지금은 찾을 수 없어요. 잠시 뒤 다시 해 주세요.';return}
localStorage.setItem('kbm_seen','1');const j=await r.json();if(!off){out.textContent='';
out.appendChild(el('p','sum','조건에 맞는 것 '+j.matches+'건, 확인이 더 필요한 것 '+(j.total-j.matches)+'건'+(j.closedHidden?' (이미 마감된 '+j.closedHidden+'건은 뺐어요)':'')));
out.appendChild(el('p','meta','받을 금액(1년 기준), 조건이 맞는 정도, 마감까지 남은 기간을 합쳐 1순위부터 보여 드려요. 금액은 공고 글에서 자동으로 읽은 대략값이에요.'))}
const old=document.getElementById('more');if(old)old.remove();
for(const it of j.items){const c=el('div','card');const h=el('h3');h.appendChild(el('span','rank',it.rank+'순위'));const a=el('a',null,it.title);a.href=it.url;a.target='_blank';a.rel='noopener';h.appendChild(a);c.appendChild(h);
const mt=el('div','meta');mt.appendChild(el('span','badge '+(it.verdict==='조건 맞음'?'ok':'maybe'),it.verdict));mt.appendChild(document.createTextNode(it.source+' · '+it.status+' · '+it.provider));c.appendChild(mt);
c.appendChild(el('p','amt','받을 금액: '+it.amount));if(it.why&&it.why.length)c.appendChild(el('p','meta','순위 근거: '+it.why.join(' · ')));
if(it.support)c.appendChild(el('p',null,it.support));
if(it.reasons.length){const u=el('ul');for(const x of it.reasons)u.appendChild(el('li',null,'맞는 이유: '+x));c.appendChild(u)}
if(it.checks.length){const u=el('ul');for(const x of it.checks)u.appendChild(el('li',null,'확인할 것: '+x));c.appendChild(u)}
out.appendChild(c)}
if(j.offset+j.items.length<j.total){const b=el('button',null,'더 보기');b.id='more';b.type='button';b.onclick=()=>go(j.offset+j.items.length);out.appendChild(b)}
if(!off)out.appendChild(el('p','meta','공공데이터로 자동 판정한 결과예요. 최종 자격과 신청 기간은 각 기관 공고에서 꼭 확인하세요.'))}
f.addEventListener('submit',e=>{e.preventDefault();go(0)});
</script>`;
