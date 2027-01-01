// 주변 대기측정소의 1시간 측정값(한국환경공단 에어코리아). 정해진 두 API만 부르며 임의 주소를 대신 불러 주지 않는다.
// 인증키는 서버 환경변수 AIRKOREA_API_KEY에만 두고, 에어코리아에는 측정소 이름만 보낸다(측정 위치·파일 내용은 보내지 않음).
import air from '../src/air.js';
import {read} from '../server/session.js';
import {database} from './results.js';
export const config={maxDuration:30};

const HOST='https://apis.data.go.kr/B552584/';
const LIST={path:'MsrstnInfoInqireSvc/getMsrstnList',name:'측정소정보'},HOURLY={path:'ArpltnInforInqireSvc/getMsrstnAcctoRltmMesureDnsty',name:'대기오염정보'};
const {HOUR,DAY,fail}=air;
/** 가까운 순으로 몇 곳을, 어느 거리까지 볼지. */
export const MAX_STATIONS=5,MAX_KM=20;
// 에어코리아가 내주는 기간(최근 3개월). 마지막 날은 잘려 올 수 있다.
const REACH_DAYS=93,SLACK=3,CALL_MS=10000,TOTAL_MS=25000;

/* ---------- 받은 자료 보관: 3개월이 지나면 다시 받을 수 없으므로 DB에 남긴다. DB가 없으면 메모리만 쓴다. ---------- */
let ready=null;const memory=new Map();
export function resetCache(){ready=null;memory.clear();}
const schema=client=>ready??=client.query('CREATE TABLE IF NOT EXISTS mamo_air_cache (key text PRIMARY KEY, payload jsonb NOT NULL, retrieved_at timestamptz NOT NULL)').catch(error=>{ready=null;throw error;});
/** DB 오류로 조회가 막히지 않게, 실패하면 메모리에 있는 것만 쓴다. */
async function load(keys){
  const found=new Map(keys.filter(key=>memory.has(key)).map(key=>[key,memory.get(key)])),client=database();
  if(client)try{
    await schema(client);
    const {rows}=await client.query('SELECT key, payload, retrieved_at FROM mamo_air_cache WHERE key = ANY($1::text[])',[keys]);
    for(const row of rows){const at=new Date(row.retrieved_at).getTime();if(!(found.get(row.key)?.at>=at))found.set(row.key,{value:row.payload,at});}
  }catch(error){console.error('air cache read',error?.code||error?.message);}
  return found;
}
async function save(key,value,at){
  if(memory.size>=400)memory.delete(memory.keys().next().value);
  memory.delete(key);memory.set(key,{value,at});
  const client=database();if(!client)return;
  try{await schema(client);await client.query('INSERT INTO mamo_air_cache (key, payload, retrieved_at) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, retrieved_at = EXCLUDED.retrieved_at',[key,JSON.stringify(value),new Date(at).toISOString()]);}
  catch(error){console.error('air cache write',error?.code||error?.message);}
}

/* ---------- 에어코리아 호출 ---------- */
/** 공공데이터포털은 같은 키를 Encoding·Decoding 두 모양으로 준다. 어느 쪽을 등록해도 쓸 수 있게 한다. */
function serviceKey(){
  const raw=String(process.env.AIRKOREA_API_KEY||'').trim();if(!raw)return null;
  if(!raw.includes('%'))return raw;
  try{return decodeURIComponent(raw);}catch{return raw;}
}
/** 공공데이터포털 공통 오류코드(20 권한, 22 하루 한도, 23 초당 한도, 29 IP 차단, 30 미등록 키, 31 기한 만료)를 할 일로 바꾼다. */
function refusal(code,service,status){
  if(['20','30','31'].includes(code)||!code&&[401,403].includes(status))return fail('air-key',`에어코리아가 인증키를 받아들이지 않았습니다. 공공데이터포털에서 ‘한국환경공단_에어코리아_${service.name}’ 활용신청과 인증키를 확인하세요. 승인 직후라면 반영까지 시간이 걸릴 수 있습니다.`);
  if(code==='22'||!code&&status===429)return fail('air-quota','오늘 쓸 수 있는 에어코리아 조회 횟수를 모두 썼습니다. 내일 다시 조회하세요.');
  if(code==='29')return fail('air-blocked','공공데이터포털이 이 서버의 접속을 막았습니다(오류 29). 관리자가 서버 위치(서울 icn1)를 확인하고, 그래도 막히면 공공데이터활용지원센터에 차단 해제를 요청해야 합니다.');
  return fail('upstream',`에어코리아가 자료를 내주지 못했습니다${code?` (오류 ${code})`:status>=400?` (HTTP ${status})`:''}. 잠시 뒤 다시 조회하세요.`,true);
}
async function call(service,params,{key,fetchImpl,deadline}){
  const url=new URL(HOST+service.path);
  for(const [name,value] of Object.entries({serviceKey:key,returnType:'json',...params}))url.searchParams.set(name,String(value));
  let status,text;
  try{
    const response=await fetchImpl(url,{signal:AbortSignal.timeout(Math.max(1,Math.min(CALL_MS,deadline-Date.now()))),redirect:'error',headers:{Accept:'application/json'}});
    status=response.status;text=await response.text();
  }catch(error){
    // 주소에 인증키가 들어 있으므로 원래 오류 문구는 밖으로 내보내지 않는다.
    throw ['TimeoutError','AbortError'].includes(error?.name)?fail('timeout','에어코리아 응답이 늦어지고 있습니다. 잠시 뒤 다시 조회하세요.',true):fail('connection','에어코리아에 연결하지 못했습니다. 잠시 뒤 다시 조회하세요.',true);
  }
  let data=null;try{data=JSON.parse(text);}catch{}
  const tag=name=>text.match(new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`))?.[1],header=data?.response?.header;
  const code=String(header?.resultCode??data?.OpenAPI_ServiceResponse?.cmmMsgHeader?.returnReasonCode??tag('returnReasonCode')??tag('resultCode')??'');
  const body=data?.response?.body;
  if(code==='03')return {items:[],total:0};
  if(code!=='00'||status>=400||!body)throw refusal(code==='00'?'':code,service,status);
  const items=Array.isArray(body.items)?body.items:Array.isArray(body.items?.item)?body.items.item:[];
  return {items,total:Number(body.totalCount)||items.length};
}

async function stationList(context,saved){
  if(saved&&context.now-saved.at<7*DAY)return saved.value;
  try{
    const items=[];let total=1;
    for(let pageNo=1;pageNo<=3&&items.length<total;pageNo++){const page=await call(LIST,{numOfRows:1000,pageNo},context);total=page.total;items.push(...page.items);if(!page.items.length)break;}
    const list=air.stationList(items);if(!list.length)throw fail('upstream','에어코리아 측정소 목록이 비어 있습니다. 잠시 뒤 다시 조회하세요.',true);
    await save('stations',list,context.now);return list;
  }catch(error){if(saved)return saved.value;throw error;}
}

/** 최신순 목록에서 from~to번째 행이 한 쪽에 모두 들어가는 쪽 크기와 번호. 호출 횟수(하루 한도)를 아끼려는 것이다. */
export function pageFor(from,to){let size=Math.max(48,to-from+1);while(Math.floor(from/size)!==Math.floor(to/size))size++;return {numOfRows:size,pageNo:Math.floor(from/size)+1};}
/** 측정소 하나의 dates 하루치들. 보통 한 번에 끝나고, 행의 순서나 개수가 예상과 다르면 받은 시각을 보고 자리를 다시 잡는다(최대 3번). */
async function fetchDays(name,dates,context){
  const newest=Math.floor(context.now/HOUR)*HOUR,first=air.dayStart(dates[0])+HOUR,last=air.dayStart(dates.at(-1))+DAY;
  const wanted=[];for(let at=first;at<=Math.min(last,newest);at+=HOUR)wanted.push(at);
  const dataTerm=context.now-first<28*DAY?'MONTH':'3MONTH',found=new Map();
  let from=Math.max(0,(newest-last)/HOUR-SLACK),to=Math.max(0,(newest-first)/HOUR+SLACK),asked='';
  for(let attempt=0;attempt<3;attempt++){
    const page=pageFor(from,to);if(JSON.stringify(page)===asked)break;asked=JSON.stringify(page);
    const {items,total}=await call(HOURLY,{stationName:name,dataTerm,ver:'1.3',...page},context);
    const rows=items.map(item=>({at:air.labelTime(item?.dataTime),item})).filter(row=>row.at!==null);
    for(const {at,item} of rows)if(at>=first&&at<=last)found.set(at,item);
    const missing=wanted.filter(at=>!found.has(at));if(!missing.length)break;
    const start=(page.pageNo-1)*page.numOfRows;
    if(!rows.length){if(!total||start<total)break;from=Math.max(0,total-page.numOfRows);to=total-1;continue;}
    const head=rows[0].at,tail=rows.at(-1).at;
    if(missing.every(at=>at>Math.min(head,tail)&&at<Math.max(head,tail)))break; // 원래 자료에 없는 시각
    const spots=[missing[0],missing.at(-1)].map(at=>start+(head>=tail?head-at:at-head)/HOUR).sort((a,b)=>a-b);
    from=Math.max(0,spots[0]-SLACK);to=Math.max(0,spots[1]+SLACK);if(from>=total)break;
  }
  const rows=[...found].sort(([a],[b])=>a-b).map(([at,item])=>air.hourRow(at,item));
  return new Map(dates.map(date=>[date,rows.filter(row=>row.date===date)]));
}
const dayKey=(name,date)=>`day|${name}|${date}`;
async function stationDays(station,dates,saved,context){
  const kept=date=>saved.get(dayKey(station.name,date));
  // 측정일이 지나고 하루가 더 지난 뒤에 24시간을 다 받았거나, 30분 안에 받은 값이면 다시 부르지 않는다.
  const enough=date=>{const k=kept(date);return k&&(k.value.length===24&&k.at>=air.dayStart(date)+2*DAY||context.now-k.at<30*60000);};
  const within=date=>context.now-air.dayStart(date)<REACH_DAYS*DAY;
  const need=dates.filter(date=>within(date)&&(context.refresh||!enough(date)));
  let fresh=new Map(),problem=null;
  if(need.length)try{fresh=await fetchDays(station.name,need,context);}catch(error){problem=error;}
  const days=await Promise.all(dates.map(async date=>{
    const old=kept(date),rows=fresh.get(date);if(!rows?.length)return {hours:old?.value||[],at:old?.at??null};
    // 3개월 경계에서는 하루의 앞부분이 잘려 온다. 이미 받아 둔 시각은 지우지 않는다.
    const merged=new Map([...(old?.value||[]),...rows].map(row=>[row.hour,row])),hours=[...merged.values()].sort((a,b)=>a.hour-b.hour);
    await save(dayKey(station.name,date),hours,context.now);return {hours,at:context.now};
  }));
  const hours=days.flatMap(day=>day.hours);if(!hours.length&&problem)throw problem;
  const times=days.map(day=>day.at).filter(Boolean);
  return {problem,name:station.name,network:station.network,address:station.address,lat:station.lat,lon:station.lon,distanceKm:station.distanceKm,bearing:station.bearing,hours,retrievedISO:new Date(times.length?Math.min(...times):context.now).toISOString()};
}

export async function lookup({lat,lon,dates,refresh=false},{fetchImpl=fetch,now=Date.now()}={}){
  const number=(value,min,max)=>typeof value==='number'&&value>=min&&value<=max;
  if(!number(lat,32,40)||!number(lon,123,133))throw fail('invalid-position','측정 위치를 확인할 수 없습니다.');
  if(!Array.isArray(dates)||!dates.length||dates.length>2||!dates.every(air.isDate)||dates.length===2&&air.dayStart(dates[1])-air.dayStart(dates[0])!==DAY)throw fail('invalid-date','측정 날짜를 확인하세요.');
  if(dates.at(-1)>air.today(now))throw fail('invalid-date','오늘보다 뒤의 날짜입니다. 측정 날짜를 확인하세요.');
  const key=serviceKey();if(!key)throw fail('air-key-missing','에어코리아 인증키가 아직 등록되지 않았습니다. 관리자가 인증키를 등록하면 주변 측정소 값을 불러옵니다.');
  const context={key,fetchImpl,now,refresh,deadline:Date.now()+TOTAL_MS};
  const list=await stationList(context,(await load(['stations'])).get('stations')),near=air.nearest(list,{lat,lon},{limit:MAX_STATIONS,km:MAX_KM});
  const usable=near.filter(station=>!station.ambiguous),saved=usable.length?await load(usable.flatMap(s=>dates.map(date=>dayKey(s.name,date)))):new Map();
  const results=await Promise.allSettled(usable.map(station=>stationDays(station,dates,saved,context)));
  const found=results.filter(r=>r.status==='fulfilled').map(r=>r.value),stations=found.map(({problem,...station})=>station),errors=results.filter(r=>r.status==='rejected').map(r=>r.reason);
  if(!stations.length&&errors.length)throw errors.find(error=>['air-key','air-quota','air-blocked'].includes(error.code))||errors[0];
  if(stations.length&&stations.every(station=>!station.hours.length))throw now-air.dayStart(dates[0])>=(REACH_DAYS-4)*DAY?fail('range-too-old','에어코리아는 최근 3개월 자료만 내줍니다. 이 날짜는 조회해 둔 기록도 없어 값을 불러올 수 없습니다.'):fail('no-data','이 날짜에는 주변 측정소 자료가 없습니다. 날짜를 확인하거나 잠시 뒤 다시 조회하세요.',true);
  const kept=found.filter(station=>station.problem);
  return {ok:true,dates,radiusKm:MAX_KM,stations,kept:kept.map(station=>station.name),keptReason:kept[0]?.problem.message||null,failed:usable.filter((_,i)=>results[i].status==='rejected').map(s=>s.name),ambiguous:near.filter(s=>s.ambiguous).map(s=>s.name),source:air.SOURCE};
}

export default async function handler(req,res){
  const send=(status,value)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(value));};
  const refuse=(status,code,message,retryable=false)=>send(status,{ok:false,error:{code,message,retryable}});
  if(req.method!=='POST'){res.setHeader('Allow','POST');return refuse(405,'method','지원하지 않는 요청입니다.');}
  if(!read(req))return refuse(401,'session','다시 로그인하세요. (접속 확인 시간이 지났거나 로그인하지 않았습니다)');
  if(!/^application\/json\b/i.test(String(req.headers?.['content-type']||'')))return refuse(415,'invalid-request','JSON 요청만 사용할 수 있습니다.');
  let input;try{input=typeof req.body==='string'?JSON.parse(req.body):req.body;}catch{}
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(name=>!['lat','lon','dates','refresh'].includes(name)))return refuse(400,'invalid-request','요청 형식을 확인하세요.');
  try{return send(200,await lookup({...input,refresh:input.refresh===true}));}
  catch(error){
    if(error?.name!=='AirError'){console.error('air',error?.code||error?.name);return refuse(500,'internal','측정소 자료를 처리하지 못했습니다. 잠시 뒤 다시 조회하세요.',true);}
    const status=/^invalid-|^range-/.test(error.code)?400:{'air-key-missing':503,'no-data':404,timeout:504}[error.code]||502;
    return refuse(status,error.code,error.message,error.retryable);
  }
}
