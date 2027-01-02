/* 주변 대기측정소: 에어코리아 자료를 읽는 규칙(서버)과 측정 시간 평균·하루 통계·CSV 계산(화면)을 한곳에 둔다.
   시각은 측정이 끝난 시각이다. 14시 값 = 13~14시 평균, 하루 = 1시~24시 값. */
(function(root,factory){
  const node=typeof module==='object'&&module.exports;
  const api=node?factory(require('./weather.js')):factory(root.MamoWeather);
  if(node)module.exports=api;else root.MamoAir=api;
})(typeof globalThis!=='undefined'?globalThis:this,weather=>{
  'use strict';
  const MINUTE=60000,HOUR=60*MINUTE,DAY=24*HOUR,KST=9*HOUR;
  const SOURCE='한국환경공단 에어코리아';
  const NOTICE='확정 전 실시간 자료라서 나중에 바뀔 수 있습니다.';
  const LIMITATION='주변 대기측정소 값은 그 측정소 자리의 1시간 평균이며 이동측정 지점의 농도가 아닙니다. 확정 전 실시간 자료라서 나중에 바뀔 수 있습니다.';
  /** limits: 환경정책기본법 시행령 별표의 대기환경기준. max=1시간 평균의 하루 최고, max8=8시간 평균의 하루 최고, mean=하루(24시간) 평균. */
  const ITEMS=[
    {id:'o3',label:'오존',unit:'ppm',digits:3,limits:{max:.1,max8:.06}},
    {id:'no2',label:'이산화질소',unit:'ppm',digits:3,limits:{max:.1,mean:.06}},
    {id:'pm25',label:'초미세먼지',unit:'µg/m³',digits:0,limits:{mean:35}},
    {id:'pm10',label:'미세먼지',unit:'µg/m³',digits:0,limits:{mean:100}},
    {id:'so2',label:'아황산가스',unit:'ppm',digits:3,limits:{max:.15,mean:.05}},
    {id:'co',label:'일산화탄소',unit:'ppm',digits:1,limits:{max:25,max8:9}}];
  const STATS={max:'1시간 최고',max8:'8시간 평균 최고',mean:'하루 평균'};
  // 유효한 시간이 이만큼 있어야 평균을 낸다(각각 75%).
  const MIN_DAY=18,MIN_EIGHT=6;
  class AirError extends Error{constructor(code,message,retryable=false){super(message);this.name='AirError';this.code=code;this.retryable=retryable;}}
  const fail=(code,message,retryable=false)=>new AirError(code,message,retryable);
  const clean=value=>typeof value==='string'?value.replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,120):'';

  /* ---------- 날짜와 시각 ---------- */
  const dayStart=date=>Date.parse(date+'T00:00:00+09:00');
  const isDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(dayStart(value))&&new Date(dayStart(value)+KST).toISOString().slice(0,10)===value;
  const today=now=>new Date(now+KST).toISOString().slice(0,10);
  /** '2026-12-02 24:00'과 '2026-12-03 00:00'은 같은 시각이다. */
  function labelTime(text){
    const m=String(text??'').trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/);
    return m&&isDate(m[1])&&Number(m[2])<=24&&Number(m[3])<60?dayStart(m[1])+Number(m[2])*HOUR+Number(m[3])*MINUTE:null;
  }
  /** 시각 → {date, hour 1–24}. 자정 값은 앞날의 24시다. */
  function labelOf(at){const start=new Date(at-HOUR+KST);return {date:start.toISOString().slice(0,10),hour:start.getUTCHours()+1};}
  const clock=value=>{const m=String(value??'').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);return m&&Number(m[1])<24&&Number(m[2])<60?Number(m[1])*60+Number(m[2]):null;};
  function span(from,to,source){
    if(to-from>DAY)throw fail('range-too-long','하루를 넘는 측정 자료입니다. 날짜별로 나눈 파일에서 주변 측정소를 조회하세요.');
    const hours=[];let label=Math.floor(from/HOUR)*HOUR+HOUR;
    do{hours.push(labelOf(label));label+=HOUR;}while(label-HOUR<to);
    return {source,from,to,hours,dates:[...new Set(hours.map(h=>h.date))]};
  }
  /** 지점마다의 측정 시각(분 단위). 시각 열에 날짜가 없으면 date를 붙인다.
      source: 'time'=시각 열의 날짜, 'date'=따로 받은 날짜, null=알 수 없음(at은 모두 null). */
  function pointTimes(points,date){
    const stamps=points.map(point=>weather.measurementMinute(point.time));
    if(stamps.length&&stamps.every(Boolean))return {source:'time',at:stamps.map(weather.minuteValue)};
    const clocks=points.map(point=>clock(point.time));
    if(!isDate(date)||!clocks.length||clocks.includes(null))return {source:null,at:points.map(()=>null)};
    // 밤샘 측정: 시각이 12시간 넘게 되돌아가면 다음 날로 본다.
    let day=0,before=clocks[0];
    return {source:'date',at:clocks.map(value=>{if(before-value>720)day++;before=value;return dayStart(date)+day*DAY+value*MINUTE;})};
  }
  /** 측정 시간과 겹치는 1시간 값을 고른다. 시각을 읽을 수 없으면 날짜만 쓴다(source는 pointTimes와 같다). */
  function measuringTime(points,date){
    const {source,at}=pointTimes(points,date);
    if(source)return span(at.reduce((x,y)=>Math.min(x,y)),at.reduce((x,y)=>Math.max(x,y)),source);
    return isDate(date)?{source:'date',from:null,to:null,hours:[],dates:[date]}:{source:null,from:null,to:null,hours:[],dates:[]};
  }

  /* ---------- 에어코리아 자료 읽기 ---------- */
  /** 측정소 목록. 시간별 자료는 이름으로만 부르므로, 이름이 겹치면 어느 곳의 값인지 알 수 없어 ambiguous로 표시한다. */
  function stationList(items){
    const list=[],count=new Map();
    for(const item of items){
      const name=clean(item?.stationName),pair=[Number(item?.dmX),Number(item?.dmY)];
      const lat=pair.find(v=>v>=32&&v<=40),lon=pair.find(v=>v>=123&&v<=133);
      if(!name||lat===undefined||lon===undefined)continue;
      count.set(name,(count.get(name)||0)+1);list.push({name,network:clean(item.mangName),address:clean(item.addr),lat,lon});
    }
    return list.map(s=>count.get(s.name)>1?{...s,ambiguous:true}:s);
  }
  const rad=Math.PI/180;
  function distanceKm(a,b){
    const h=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
    return 2*6371*Math.asin(Math.min(1,Math.sqrt(h)));
  }
  const bearing=(a,b)=>(Math.atan2(Math.sin((b.lon-a.lon)*rad)*Math.cos(b.lat*rad),Math.cos(a.lat*rad)*Math.sin(b.lat*rad)-Math.sin(a.lat*rad)*Math.cos(b.lat*rad)*Math.cos((b.lon-a.lon)*rad))/rad+360)%360;
  const nearest=(list,point,{limit=5,km=20}={})=>list.map(s=>({...s,distanceKm:distanceKm(point,s),bearing:bearing(point,s)})).filter(s=>s.distanceKm<=km).sort((a,b)=>a.distanceKm-b.distanceKm).slice(0,limit);
  /** 한 시간 자료 → {date,hour,o3,…,flags}. 빈값·'-'·음수와 상태 표시(점검·이상·통신장애)가 붙은 값은 쓰지 않고 까닭만 남긴다. */
  function hourRow(at,item){
    const row={...labelOf(at)},flags={};
    for(const {id} of ITEMS){
      const raw=String(item[id+'Value']??'').trim(),value=raw===''?NaN:Number(raw),flag=clean(item[id+'Flag']);
      row[id]=!flag&&Number.isFinite(value)&&value>=0?value:null;if(flag&&flag!=='-')flags[id]=flag;
    }
    if(Object.keys(flags).length)row.flags=flags;
    return row;
  }

  /* ---------- 통계 ---------- */
  const mean=list=>list.length?list.reduce((a,b)=>a+b,0)/list.length:null;
  const valid=value=>value!==null&&value!==undefined;
  const round=(value,item)=>valid(value)?Number(value.toFixed(item.digits)):null;
  /** 측정소 하나의 항목별 통계. during=측정 시간과 겹치는 1시간 값의 평균, 나머지는 date 하루의 값. */
  function summarize(station,hours,date){
    const rows=new Map(station.hours.map(row=>[row.date+'|'+row.hour,row])),at=(day,hour,id)=>rows.get(day+'|'+hour)?.[id]??null;
    return Object.fromEntries(ITEMS.map(item=>{
      const during=hours.map(h=>at(h.date,h.hour,item.id)).filter(valid),day=Array.from({length:24},(_,i)=>at(date,i+1,item.id)),known=day.filter(valid);
      const eights=Array.from({length:17},(_,i)=>day.slice(i,i+8).filter(valid)).filter(list=>list.length>=MIN_EIGHT).map(mean);
      const max=known.length?Math.max(...known):null;
      const stats={during:mean(during),duringCount:during.length,max,maxHour:max===null?null:day.indexOf(max)+1,max8:eights.length?Math.max(...eights):null,mean:known.length>=MIN_DAY?mean(known):null,dayCount:known.length};
      const flags=[...new Set(station.hours.filter(row=>row.date===date).map(row=>row.flags?.[item.id]).filter(Boolean))];
      // 화면에 보이는 자릿수로 반올림한 값을 기준과 견준다.
      const over=Object.keys(item.limits).filter(key=>round(stats[key],item)>item.limits[key]);
      return [item.id,{...stats,over,flags}];
    }));
  }
  const SAME={o3:/^(o3|ozone|오존)$/i,no2:/^(no2|nitrogen dioxide|이산화질소)$/i,pm25:/^pm ?2\.5$/i,pm10:/^pm ?10$/i,so2:/^(so2|sulfur dioxide|아황산가스|이산화황)$/i,co:/^(co|carbon monoxide|일산화탄소)$/i};
  const SCALE=[[/ppb/i,'ppm',.001],[/ppm/i,'ppm',1],[/[µμu]g|㎍/i,'µg/m³',1]];
  /** 이동측정 파일에 측정소와 같은 항목이 있으면 그 평균. 단위만 맞추고, 환산 기준이 필요한 값(µg/m³로 적힌 가스)은 뺀다.
      파서가 빈칸을 0으로 채우므로 0은 세지 않는다. unitOf(성분명) → 단위. 같은 항목이 없으면 null. */
  function mobileMeans(points,unitOf){
    const means={},chemicals=[...new Set(points.flatMap(point=>Object.keys(point.chem||{})))];
    for(const item of ITEMS){
      const chemical=chemicals.find(name=>SAME[item.id].test(name.trim())),scale=chemical&&SCALE.find(([unit])=>unit.test(unitOf(chemical)||''));
      if(!scale||scale[1]!==item.unit)continue;
      const values=points.map(point=>Number(point.chem?.[chemical])).filter(value=>value>0);
      if(values.length)means[item.id]={chemical,value:mean(values)*scale[2],count:values.length};
    }
    return Object.keys(means).length?means:null;
  }
  const COMPASS=['북','북동','동','남동','남','남서','서','북서'];
  const compass=deg=>COMPASS[Math.round(deg/45)%8]+'쪽';
  /** 측정 구역에서 본 측정소가 바람이 불어오는 쪽(풍상)인지. windFrom이 없으면 null. */
  function windSide(deg,windFrom){
    if(!valid(windFrom))return null;
    const gap=Math.abs(((deg-windFrom)%360+540)%360-180);return gap<=45?'풍상':gap>=135?'풍하':'옆';
  }
  const hourText=hours=>{if(!hours.length)return '';const first=hours[0],last=hours.at(-1);return `${first.hour-1}~${first.date===last.date?'':'다음 날 '}${last.hour}시`;};
  /** 시간별 원자료 표(CSV). during 열로 측정 시간과 겹치는 값을 찾을 수 있다. */
  function csvRows(data){
    const inside=new Set(data.hours.map(h=>h.date+'|'+h.hour));
    return [['측정소','측정망','주소','위도 WGS84','경도 WGS84','거리 (km)','측정 구역에서 본 방향','날짜','시 (1시간 평균이 끝난 시각)','측정 시간과 겹침',...ITEMS.map(item=>`${item.label} (${item.unit})`),'빈값 까닭','조회 시각 (UTC)','출처'],
      ...data.stations.flatMap(s=>s.hours.map(row=>[s.name,s.network,s.address,s.lat,s.lon,Number(s.distanceKm.toFixed(2)),compass(s.bearing),row.date,row.hour,inside.has(row.date+'|'+row.hour)?'예':'아니오',...ITEMS.map(item=>row[item.id]),Object.entries(row.flags||{}).map(([id,flag])=>`${ITEMS.find(item=>item.id===id).label}: ${flag}`).join(' / '),s.retrievedISO,SOURCE]))];
  }

  async function request({lat,lon,dates,refresh=false,signal,fetchImpl=globalThis.fetch}){
    const controller=new AbortController(),abort=()=>controller.abort();
    signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)controller.abort();
    const timer=setTimeout(abort,29000),cancelled=()=>new DOMException('조회 취소','AbortError');
    const late=()=>fail('timeout','측정소 자료가 늦게 오고 있습니다. 잠시 뒤 다시 조회하세요.',true);
    try{
      let response,result;
      try{response=await fetchImpl('/api/air',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({lat,lon,dates,refresh}),signal:controller.signal,cache:'no-store'});}
      catch{throw signal?.aborted?cancelled():controller.signal.aborted?late():fail('connection','측정소 조회 서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 조회하세요.',true);}
      try{result=await response.json();}
      catch{throw signal?.aborted?cancelled():controller.signal.aborted?late():fail('route-unavailable','측정소 조회 서버의 응답을 읽지 못했습니다. 잠시 뒤 다시 조회하세요.',true);}
      if(!response.ok||!result.ok)throw fail(result.error?.code||'upstream',result.error?.message||'측정소 자료를 받지 못했습니다.',Boolean(result.error?.retryable));
      return result;
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }
  return {AirError,fail,ITEMS,STATS,SOURCE,NOTICE,LIMITATION,HOUR,DAY,dayStart,isDate,today,labelTime,labelOf,pointTimes,measuringTime,stationList,distanceKm,bearing,nearest,hourRow,summarize,mobileMeans,round,compass,windSide,hourText,csvRows,request};
});
