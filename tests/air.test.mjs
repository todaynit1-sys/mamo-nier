// 주변 대기측정소: 에어코리아 응답 읽기, 시간 맞추기, 통계, 보관, 접근 권한. 실제 에어코리아는 부르지 않고 흉내 낸 응답만 쓴다.
import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {airkorea,STATIONS,stamp,reply,refuse} from './airkorea-mock.mjs';
process.env.MAMO_INSTITUTION_CODES=JSON.stringify({'capital-x':'capital','hangang-x':'hangang'});
delete process.env.DATABASE_URL;delete process.env.POSTGRES_URL;
const air=createRequire(import.meta.url)('../src/air.js');
const {default:handler,lookup,resetCache,pageFor}=await import('../api/air.js');
const {usePool}=await import('../api/results.js');
const {default:login}=await import('../api/institution.js');
const HOUR=air.HOUR,DAY=air.DAY,KEY='test+key/for=mock',at=text=>Date.parse(text+'+09:00'),NOW=at('2027-01-01T10:20:00');
const site={lat:37.325,lon:126.735},ask=(extra={},options={})=>lookup({...site,dates:['2026-12-02'],...extra},{now:NOW,...options});
const mock=options=>airkorea({now:()=>NOW,...options});
/** mamo_air_cache 한 표만 흉내 낸 DB. */
function fakeDb(){const rows=new Map();return {rows,async query(sql,args=[]){
  if(/^CREATE TABLE IF NOT EXISTS mamo_air_cache/.test(sql))return {rows:[]};
  if(/^SELECT key, payload, retrieved_at FROM mamo_air_cache/.test(sql))return {rows:args[0].filter(k=>rows.has(k)).map(k=>({key:k,...rows.get(k)}))};
  if(/^INSERT INTO mamo_air_cache/.test(sql)){rows.set(args[0],{payload:JSON.parse(args[1]),retrieved_at:new Date(args[2])});return {rows:[]};}
  throw new Error('unexpected SQL: '+sql);
}};}
beforeEach(()=>{process.env.AIRKOREA_API_KEY=KEY;resetCache();usePool(null);});

test('시각 표기: 24시와 다음 날 0시는 같은 시각이고, 값은 끝나는 시각으로 적힌다',()=>{
  assert.equal(air.labelTime('2026-12-02 24:00'),air.labelTime('2026-12-03 00:00'));
  assert.deepEqual(air.labelOf(air.labelTime('2026-12-02 24:00')),{date:'2026-12-02',hour:24});
  assert.deepEqual(air.labelOf(air.labelTime('2026-12-31 24:00')),{date:'2026-12-31',hour:24});
  for(const bad of ['','-',null,'2026-02-30 10:00','2026-12-02 25:00','10:00'])assert.equal(air.labelTime(bad),null);
});
test('측정 시간과 겹치는 1시간 값을 고른다: 10:05~11:20은 11시와 12시 값',()=>{
  const hours=points=>air.measuringTime(points.map(time=>({time})),'2026-12-02');
  assert.deepEqual(hours(['10:05:00','11:20:00']).hours.map(h=>h.hour),[11,12]);
  assert.deepEqual(hours(['10:00:00','11:00:00']).hours.map(h=>h.hour),[11]); // 정각에 끝나면 다음 시간은 빼낸다
  assert.deepEqual(hours(['13:00:00']).hours.map(h=>h.hour),[14]);
  assert.equal(hours(['10:05:00']).source,'date');
  const dated=hours(['2026-11-30 09:10:00','2026-11-30 09:50:00']);assert.equal(dated.source,'time');assert.deepEqual(dated.dates,['2026-11-30']); // 시각 열의 날짜가 먼저다
});
test('밤샘 측정은 다음 날로 잇고, 하루를 넘거나 날짜를 모르면 지어내지 않는다',()=>{
  const night=air.measuringTime([{time:'23:10:00'},{time:'23:59:00'},{time:'00:40:00'}],'2026-12-02');
  assert.deepEqual(night.dates,['2026-12-02','2026-12-03']);assert.deepEqual(night.hours.map(h=>h.hour),[24,1]);assert.equal(air.hourText(night.hours),'23~다음 날 1시');
  assert.deepEqual(air.measuringTime([{time:'10:00:00'}],null).dates,[]);
  assert.equal(air.measuringTime([{time:'10:00:00'}],'2026-02-30').source,null);
  const unreadable=air.measuringTime([{time:'오전'},{time:'10:00:00'}],'2026-12-02');assert.deepEqual(unreadable.dates,['2026-12-02']);assert.deepEqual(unreadable.hours,[]);
  assert.throws(()=>air.measuringTime([{time:'2026-12-01 09:00'},{time:'2026-12-02 10:00'}],null),{code:'range-too-long'});
});
test('지점마다의 측정 시각: 시각 열의 날짜를 먼저 쓰고, 하나라도 읽을 수 없으면 모두 비운다',()=>{
  const times=(...list)=>list.map(time=>({time}));
  assert.deepEqual(air.pointTimes(times('2026-12-02 10:05:30','2026-12-02 10:04:00'),'2026-01-01'),{source:'time',at:[at('2026-12-02T10:05:00'),at('2026-12-02T10:04:00')]});
  assert.deepEqual(air.pointTimes(times('23:59:10','00:00:20','00:01'),'2026-12-31'),{source:'date',at:[at('2026-12-31T23:59:00'),at('2027-01-01T00:00:00'),at('2027-01-01T00:01:00')]});
  // 몇 초씩 뒤섞인 시각은 다음 날로 넘기지 않는다.
  assert.deepEqual(air.pointTimes(times('10:05:00','10:04:50'),'2026-12-02').at,[at('2026-12-02T10:05:00'),at('2026-12-02T10:04:00')]);
  for(const [list,date] of [[['10:05',''],'2026-12-02'],[['10:05'],null],[['10:05'],'2026-02-30'],[['2026-12-02 10:05','10:06'],null]])assert.deepEqual(air.pointTimes(times(...list),date),{source:null,at:list.map(()=>null)});
});
test('측정소 목록: 글자로 된 좌표를 읽고, 좌표가 없으면 빼고, 이름이 겹치면 표시한다',()=>{
  const list=air.stationList([...STATIONS,{stationName:'좌표없음',dmX:'',dmY:''},{...STATIONS[1],stationName:'가상반월'}]);
  assert.equal(list.length,STATIONS.length+1);assert.deepEqual([list[0].lat,list[0].lon],[37.34,126.74]);
  assert.equal(list.filter(s=>s.ambiguous).length,2);
  const swapped=air.stationList([{stationName:'가',dmX:'126.74',dmY:'37.34'}])[0];assert.deepEqual([swapped.lat,swapped.lon],[37.34,126.74]);
  const near=air.nearest(list,site,{limit:3,km:20});assert.equal(near[0].name,'가상시화');assert.ok(near[0].distanceKm>1.6&&near[0].distanceKm<1.8);assert.ok(near[0].distanceKm<near[1].distanceKm);
  assert.equal(air.compass(near[0].bearing),'북쪽');assert.deepEqual([0,44,46,180,350].map(air.compass),['북쪽','북동쪽','북동쪽','남쪽','북쪽']);
  assert.deepEqual([[10,350],[190,10],[100,10],[0,null]].map(([b,w])=>air.windSide(b,w)),['풍상','풍하','옆',null]);
});
test('빈값·음수·점검 중인 값은 쓰지 않고 까닭을 남긴다',()=>{
  const row=air.hourRow(at('2026-12-02T14:00:00'),{o3Value:'0.031',no2Value:'-',so2Value:'',coValue:'-0.1',pm10Value:'40',pm10Flag:'자료이상',pm25Value:'-',pm25Flag:'통신장애'});
  assert.deepEqual(row,{date:'2026-12-02',hour:14,o3:.031,no2:null,pm25:null,pm10:null,so2:null,co:null,flags:{pm25:'통신장애',pm10:'자료이상'}});
});
test('통계: 측정 시간 평균, 하루 평균(18시간 이상), 8시간 평균 최고, 환경기준 비교',()=>{
  const hours=Array.from({length:24},(_,i)=>({date:'2026-12-02',hour:i+1,o3:i+1>=13&&i+1<=20?.08:.02,no2:i<17?.03:null,pm25:35.4,pm10:null,so2:.001,co:.5}));
  const s=air.summarize({hours},[{date:'2026-12-02',hour:12},{date:'2026-12-02',hour:13}],'2026-12-02');
  assert.equal(s.o3.during,.05);assert.equal(s.o3.max,.08);assert.equal(s.o3.maxHour,13);assert.ok(Math.abs(s.o3.max8-.08)<1e-12);assert.deepEqual(s.o3.over,['max8']);
  assert.equal(s.no2.mean,null);assert.equal(s.no2.dayCount,17); // 17시간이면 하루 평균을 내지 않는다
  assert.deepEqual(s.pm25.over,[]); // 화면에 35로 보이는 35.4는 기준 35를 넘었다고 하지 않는다
  assert.equal(s.pm10.during,null);assert.equal(s.pm10.max,null);
  assert.deepEqual(air.ITEMS.map(i=>[i.id,i.limits]),[['o3',{max:.1,max8:.06}],['no2',{max:.1,mean:.06}],['pm25',{mean:35}],['pm10',{mean:100}],['so2',{max:.15,mean:.05}],['co',{max:25,max8:9}]]);
});
test('이동측정 평균: 측정소와 같은 항목만 단위를 맞춰 쓰고, 0과 환산할 수 없는 단위는 뺀다',()=>{
  const points=[{chem:{NO2:20,Ozone:0,Toluene:5,'PM2.5':30}},{chem:{NO2:40,Ozone:60,Toluene:7,'PM2.5':0}},{chem:{NO2:0,Ozone:20,Toluene:9,'PM2.5':50}}],units={NO2:'ppb',Ozone:'ppb',Toluene:'ppb','PM2.5':'µg/m³'};
  const means=air.mobileMeans(points,name=>units[name]),near=(value,expected)=>assert.ok(Math.abs(value-expected)<1e-12,`${value} ≠ ${expected}`);
  assert.deepEqual(Object.entries(means).map(([id,m])=>[id,m.chemical,m.count]),[['o3','Ozone',2],['no2','NO2',2],['pm25','PM2.5',2]]);
  near(means.o3.value,.04);near(means.no2.value,.03);near(means.pm25.value,40);
  near(air.mobileMeans([{chem:{CO:.5}}],()=>'ppm').co.value,.5);
  for(const unit of ['µg/m³','ug/m3','',undefined])assert.equal(air.mobileMeans([{chem:{NO2:40}}],()=>unit),null); // 가스의 µg/m³는 온도·기압을 알아야 환산한다
  for(const none of [[],[{}],[{chem:{Benzene:3,'CO Total':1}}],[{chem:{NO2:0}}]])assert.equal(air.mobileMeans(none,()=>'ppb'),null);
});

test('가까운 5곳의 하루치를 측정소마다 한 번씩만 불러 받는다',async()=>{
  const api=mock(),result=await ask({},api);
  assert.deepEqual(result.stations.map(s=>s.name),['가상시화','가상정왕','가상반월','가상송도','가상군포']);
  assert.ok(result.stations.every(s=>s.hours.length===24&&s.hours[0].hour===1&&s.hours[23].hour===24&&s.hours.every(h=>h.date==='2026-12-02')));
  assert.equal(api.calls.length,6);assert.ok(api.hourlyCalls().every(c=>c.dataTerm==='3MONTH'&&c.returnType==='json'&&Number(c.numOfRows)<=107));
  const first=api.calls[0];assert.ok(first.url.startsWith('https://apis.data.go.kr/B552584/'));assert.equal(first.serviceKey,KEY);
  assert.ok(api.hourlyCalls().every(c=>!/37\.|126\./.test(c.url))); // 측정 위치는 에어코리아로 보내지 않는다
  assert.ok(!JSON.stringify(result).includes(KEY));
});
test('최근 날짜·오늘·두 날에 걸친 측정도 각각 한 번에 받는다',async()=>{
  for(const [dates,term,count] of [[['2026-12-30'],'MONTH',24],[['2027-01-01'],'MONTH',10],[['2026-12-31','2027-01-01'],'MONTH',34],[['2026-12-10','2026-12-11'],'MONTH',48]]){
    resetCache();const api=mock(),result=await ask({dates},api);
    assert.equal(result.stations[0].hours.length,count,dates.join());assert.equal(api.hourlyCalls().length,5,dates.join());assert.equal(api.hourlyCalls()[0].dataTerm,term);
  }
});
test('아직 올라오지 않은 시각, 순서가 거꾸로인 응답, 빠진 행도 바르게 처리한다',async()=>{
  const late=mock({lag:1}),today=await ask({dates:['2027-01-01']},late);assert.equal(today.stations[0].hours.length,9);assert.equal(late.hourlyCalls().length,5); // 안 올라온 값 때문에 다시 부르지 않는다
  for(const options of [{ascending:true},{lag:5},{gap:(name,t)=>t>at('2026-12-10T00:00:00')&&t<at('2026-12-14T00:00:00')}]){
    resetCache();const api=mock(options),result=await ask({},api);assert.equal(result.stations[0].hours.length,24);assert.ok(api.hourlyCalls().length<=15);
  }
  resetCache();const holes=mock({gap:(name,t)=>t===at('2026-12-02T14:00:00')}),result=await ask({},holes);
  assert.equal(result.stations[0].hours.length,23);assert.equal(holes.hourlyCalls().length,5);assert.ok(!result.stations[0].hours.some(h=>h.hour===14));
});
test('석 달 안 어느 날이든 하루치가 한 쪽에 들어가고 쪽 크기가 커지지 않는다',()=>{
  for(let end=0;end<=24*93;end++)for(const days of [1,2]){const from=Math.max(0,end-3),to=end+24*days+2,{numOfRows,pageNo}=pageFor(from,to);assert.ok((pageNo-1)*numOfRows<=from&&to<pageNo*numOfRows&&numOfRows<=110,`${end}/${days}`);}
});
test('한 번 받은 값은 DB에 남아 다시 부르지 않고, 석 달이 지나도 볼 수 있다',async()=>{
  const db=fakeDb();usePool(db);const api=mock();await ask({},api);assert.equal(db.rows.size,6);
  resetCache();const again=mock(),second=await ask({},again);assert.equal(again.calls.length,0);assert.equal(second.stations[0].hours.length,24);assert.equal(second.stations[0].retrievedISO,new Date(NOW).toISOString());
  resetCache();const refreshed=mock();await ask({refresh:true},refreshed);assert.equal(refreshed.hourlyCalls().length,5); // '다시 조회'는 새로 받는다
  resetCache();const later=at('2027-06-01T10:00:00'),old=airkorea({now:()=>later});
  const kept=await lookup({...site,dates:['2026-12-02'],refresh:true},{fetchImpl:old.fetchImpl,now:later});assert.equal(old.hourlyCalls().length,0);assert.equal(kept.stations[0].hours.length,24);
  await assert.rejects(lookup({...site,dates:['2026-12-03']},{fetchImpl:old.fetchImpl,now:later}),{code:'range-too-old'});
});
test('새로 받지 못하면 전에 받아 둔 값을 보여 주고 그 사실을 알린다',async()=>{
  usePool(fakeDb());await ask({},mock());resetCache();
  const partly=await ask({refresh:true},mock({hourly:q=>q.stationName==='가상정왕'?reply('',500):null}));
  assert.deepEqual([partly.kept,partly.failed],[['가상정왕'],[]]);assert.match(partly.keptReason,/HTTP 500/);
  assert.deepEqual(partly.stations.map(s=>s.hours.length),[24,24,24,24,24]);assert.ok(partly.stations.every(s=>!('problem' in s)));
  resetCache();const limited=await ask({refresh:true},mock({hourly:()=>refuse('22','LIMITED')}));
  assert.equal(limited.kept.length,5);assert.match(limited.keptReason,/조회 횟수/);assert.equal(limited.stations[0].hours.length,24);
  resetCache();const fine=await ask({refresh:true},mock());assert.deepEqual([fine.kept,fine.keptReason],[[],null]);
});
test('석 달 경계에서 잘려 온 값이 이미 받아 둔 값을 지우지 않는다',async()=>{
  usePool(fakeDb());await ask({},mock());resetCache();
  const edge=at('2027-03-04T12:30:00'),api=airkorea({now:()=>edge}); // 92일 전까지만 남아 12월 2일 앞부분이 사라진 시점
  const result=await lookup({...site,dates:['2026-12-02'],refresh:true},{fetchImpl:api.fetchImpl,now:edge});
  assert.ok(api.hourlyCalls().length>=5);assert.equal(result.stations[0].hours.length,24);
});
test('아직 끝나지 않은 날은 30분 뒤 다시 받아 채운다',async()=>{
  let now=at('2027-01-01T10:20:00');const api=airkorea({now:()=>now}),today=()=>lookup({...site,dates:['2027-01-01']},{fetchImpl:api.fetchImpl,now});
  assert.equal((await today()).stations[0].hours.length,10);now+=10*60000;await today();assert.equal(api.hourlyCalls().length,5);
  now+=5*HOUR;assert.equal((await today()).stations[0].hours.length,15);assert.equal(api.hourlyCalls().length,10);
});
test('DB가 고장 나도 조회는 된다',async()=>{
  const log=console.error;console.error=()=>{};try{usePool({query:async()=>{throw Object.assign(new Error('down'),{code:'57P01'});}});assert.equal((await ask({},mock())).stations.length,5);}finally{console.error=log;}
});
test('이름이 겹치는 측정소는 빼고 알려 주며, 20km 안에 없으면 빈 목록을 낸다',async()=>{
  const twin=mock({stations:[...STATIONS,{...STATIONS[6],stationName:'가상시화'}]}),result=await ask({},twin);
  assert.deepEqual(result.ambiguous,['가상시화']);assert.ok(!result.stations.some(s=>s.name==='가상시화'));
  resetCache();const far=mock(),none=await lookup({lat:33.3,lon:126.5,dates:['2026-12-02']},{now:NOW,...far});assert.deepEqual(none.stations,[]);assert.equal(far.hourlyCalls().length,0);
});
test('일부 측정소만 실패하면 나머지를 보여 주고, 모두 실패하면 까닭을 알린다',async()=>{
  const partly=mock({hourly:q=>q.stationName==='가상정왕'?reply('<html>502</html>',502):null}),result=await ask({},partly);
  assert.deepEqual(result.failed,['가상정왕']);assert.equal(result.stations.length,4);
  for(const [hourly,code] of [[()=>refuse('30','SERVICE_KEY_IS_NOT_REGISTERED_ERROR',403),'air-key'],[()=>refuse('20','PERMISSION_DENIED',403),'air-key'],[()=>refuse('22','LIMITED'),'air-quota'],[()=>refuse('29','BLACKLIST_IP_ACCESS_ERROR'),'air-blocked'],[()=>refuse('23','PER_SECOND'),'upstream'],
    [()=>reply('<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>'),'air-key'],[()=>reply('Unauthorized',401),'air-key'],[()=>reply('',500),'upstream'],[()=>reply('<html></html>'),'upstream']]){
    resetCache();await assert.rejects(ask({},mock({hourly})),{code});
  }
  resetCache();await assert.rejects(ask({},mock({hourly:()=>reply({response:{body:{totalCount:0,items:[]},header:{resultCode:'00'}}})})),{code:'no-data'});
});
test('연결 오류와 지연을 구분하고, 오류 문구에 인증키나 주소를 넣지 않는다',async()=>{
  const leak=async error=>{try{await ask({},{fetchImpl:async url=>{throw Object.assign(new Error('fetch failed '+url),{name:error});}});}catch(caught){assert.ok(!/test|serviceKey|apis\.data/.test(caught.message));return caught.code;}};
  assert.equal(await leak('TypeError'),'connection');assert.equal(await leak('TimeoutError'),'timeout');
});
test('인증키는 Encoding·Decoding 어느 쪽을 등록해도 같은 값으로 보낸다',async()=>{
  process.env.AIRKOREA_API_KEY=` ${encodeURIComponent(KEY)}\n`;const api=mock();await ask({},api);assert.equal(api.calls[0].serviceKey,KEY);assert.ok(api.calls[0].url.includes('serviceKey=test%2Bkey%2Ffor%3Dmock'));
  process.env.AIRKOREA_API_KEY='';await assert.rejects(ask({},mock()),{code:'air-key-missing'});
});
test('잘못된 위치·날짜는 에어코리아를 부르기 전에 거절한다',async()=>{
  for(const extra of [{lat:'37.3'},{lat:91},{lon:200},{dates:[]},{dates:'2026-12-02'},{dates:['2026-02-30']},{dates:['2026-12-02','2026-12-04']},{dates:['2026-12-01','2026-12-02','2026-12-03']},{dates:['2027-01-02']}]){
    const api=mock();await assert.rejects(ask(extra,api),error=>/^invalid-/.test(error.code));assert.equal(api.calls.length,0);
  }
});

function call({method='POST',body,cookie='',type='application/json'}={}){return new Promise(resolve=>{const headers={};handler({method,url:'/api/air',body:body===undefined?undefined:JSON.stringify(body),headers:{cookie,'content-type':type}},{statusCode:200,setHeader(k,v){headers[k.toLowerCase()]=v;},end(text){resolve({status:this.statusCode,headers,json:JSON.parse(text)});}});});}
async function session(code){let cookie='';await login({method:'POST',url:'/api/institution',body:JSON.stringify({code}),headers:{'content-type':'application/json'}},{statusCode:200,setHeader(k,v){if(k==='Set-Cookie')cookie=v.split(';')[0];},end(){}});return cookie;}
test('로그인한 기관만 조회할 수 있고, 정해진 항목 외에는 받지 않는다',async()=>{
  const body={...site,dates:['2026-12-02']};
  assert.equal((await call({method:'GET'})).status,405);assert.equal((await call({body})).status,401);assert.equal((await call({body,cookie:'mamo_session=capital.9999999999.'+'A'.repeat(43)})).status,401);
  const cookie=await session('hangang-x');assert.ok(cookie.startsWith('mamo_session='));
  assert.equal((await call({body,cookie,type:'text/plain'})).status,415);
  for(const bad of [{...body,url:'https://example.com'},[body],null,{...body,dates:['x']}])assert.equal((await call({body:bad,cookie})).status,400);
  process.env.AIRKOREA_API_KEY='';const missing=await call({body,cookie});assert.equal(missing.status,503);assert.equal(missing.json.error.code,'air-key-missing');assert.equal(missing.headers['cache-control'],'no-store');
});
test('화면 쪽 요청은 같은 서버로만 보내고 서버의 오류 문구를 그대로 전한다',async()=>{
  let sent;const ok=await air.request({...site,dates:['2026-12-02'],fetchImpl:async(url,options)=>{sent={url,...options};return {ok:true,json:async()=>({ok:true,stations:[]})};}});
  assert.equal(sent.url,'/api/air');assert.deepEqual(JSON.parse(sent.body),{...site,dates:['2026-12-02'],refresh:false});assert.deepEqual(ok.stations,[]);
  await assert.rejects(air.request({...site,dates:[],fetchImpl:async()=>({ok:false,json:async()=>({ok:false,error:{code:'air-quota',message:'한도'}})})}),{code:'air-quota',message:'한도'});
  await assert.rejects(air.request({...site,dates:[],fetchImpl:async()=>{throw new TypeError('Failed to fetch');}}),{code:'connection'});
  await assert.rejects(air.request({...site,dates:[],fetchImpl:async()=>({ok:true,json:async()=>{throw new SyntaxError();}})}),{code:'route-unavailable'});
  const controller=new AbortController();controller.abort();await assert.rejects(air.request({...site,dates:[],signal:controller.signal,fetchImpl:async()=>{throw new DOMException('x','AbortError');}}),{name:'AbortError'});
});
test('시간별 CSV: 원래 값 그대로 적고 측정 시간과 겹치는 행을 표시한다',async()=>{
  const api=mock({edit:(name,t,row)=>stamp(t)==='2026-12-02 12:00'?{...row,o3Value:'-',o3Flag:'점검및교정'}:row}),result=await ask({},api);
  const rows=air.csvRows({stations:result.stations,hours:[{date:'2026-12-02',hour:11},{date:'2026-12-02',hour:12}]});
  assert.equal(rows.length,1+5*24);assert.ok(rows.every(row=>row.length===rows[0].length));
  assert.equal(rows.filter(row=>row[9]==='예').length,10);const noon=rows[12];assert.equal(noon[8],12);assert.equal(noon[10],null);assert.equal(noon[16],'오존: 점검및교정');assert.equal(noon[18],air.SOURCE);
});
test('보고서 표와 조건 기록은 화면과 같은 값을 쓰고, 측정소 이름은 글자로만 넣는다',async()=>{
  const scope=vm.createContext({MamoAir:air});vm.runInContext(await fs.readFile(new URL('../src/air-workspace.js',import.meta.url),'utf8'),scope);
  const {report,record,summaryText}=scope.MamoAirWorkspace,plain=value=>JSON.parse(JSON.stringify(value)),date='2026-12-02',hours=[{date,hour:11},{date,hour:12}];
  const result=await ask({},mock({stations:[{...STATIONS[0],stationName:'가상<b>시화'},STATIONS[1]]}));
  const view={status:'success',date,dates:[date],dateSource:'date',hours,from:null,to:null,radiusKm:20,windFrom:0,mobile:{no2:{chemical:'NO2',value:.0312,count:9}},kept:[],keptReason:null,failed:['가상반월'],ambiguous:[],stations:result.stations.map(s=>({...s,side:air.windSide(s.bearing,0),stats:air.summarize(s,hours,date)}))};
  const html=report(view,'5. 주변 대기측정소'),near=view.stations[0],shown=near.stats.o3.during.toFixed(3);
  assert.ok(html.startsWith('<h2>5. 주변 대기측정소</h2>'));assert.ok(html.includes('가상&lt;b&gt;시화')&&!html.includes('가상<b>시화'));
  for(const words of ['측정 시간(10~12시) 평균','1.7 km 북쪽<br>풍상 쪽','<td class="num">'+shown+'</td>','<td class="num">0.031</td>','응답이 없어 뺀 측정소: 가상반월.','출처: 한국환경공단 에어코리아','확정 전 실시간 자료'])assert.ok(html.includes(words),words);
  const saved=plain(record(view));assert.equal(saved.stations.length,2);assert.ok(saved.stations.every(s=>!s.hours&&s.stats.o3.dayCount===24&&s.retrievedISO));
  assert.deepEqual([saved.dateSource,saved.measuringHours,saved.failed,saved.mobileMean.no2.count],['파일명 또는 직접 고른 날짜',hours,['가상반월'],9]);assert.match(summaryText(view),/등 2곳 \/ 2026-12-02 10~12시/);
  const failed={status:'error',message:'오늘 쓸 수 있는 조회 횟수를 모두 썼습니다.'};
  for(const empty of [null,failed,{...view,stations:[]}])assert.equal(report(empty,'5. 주변 대기측정소'),'');
  assert.equal(record(null),null);assert.deepEqual(plain(record(failed)),failed);
  assert.equal(summaryText(null),'조회 기록 없음');assert.equal(summaryText(failed),'조회 실패: '+failed.message);assert.equal(summaryText({...view,stations:[]}),'20km 안에 측정소 없음');
});
