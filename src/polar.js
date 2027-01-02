/* 바람과 농도를 함께 보는 그림 네 가지(폴라플롯·오염장미·바람장미·사업장 중심)의 계산과 SVG.
   풍향은 바람이 불어오는 방향이다. 풍속 0.4 m/s 이하는 기상청 기준의 정온이라 방향을 따지지 않고 따로 센다.
   폴라플롯의 색 = 풍향(가우스, σ 10°)과 풍속(에파네치니코프, ±1 m/s)이 가까운 자료를 더 크게 본 평균(Henry 외 2009의 방법).
   고농도 비율 = 그 바람의 자료 가운데 전체 상위 N%에 든 자료의 비율(조건부확률함수 CPF, Ashbaugh 외 1985). */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./weather.js'),require('./air.js'),require('./coefficients.js'),require('./impact.js'),require('./archive-stats.js'));
  else root.MamoPolar=factory(root.MamoWeather,root.MamoAir,root.MamoCoefficients,root.MamoImpact,root.MamoArchiveStats);
})(typeof globalThis!=='undefined'?globalThis:this,(weather,air,coefficients,impact,stats)=>{
  'use strict';
  const DIRECTIONS=['북','북북동','북동','동북동','동','동남동','남동','남남동','남','남남서','남서','서남서','서','서북서','북서','북북서'];
  /** 기상청 바람장미: 0.4 m/s 이하는 정온. 계급은 보퍼트 풍력계급 경계이고, 약한 바람을 나눠 보려고 1.5 m/s 경계를 더했다. */
  const CALM=.4,CLASSES=[{to:1.5,label:'0.5–1.5'},{to:3.3,label:'1.6–3.3'},{to:7.9,label:'3.4–7.9'},{to:13.8,label:'8.0–13.8'},{to:Infinity,label:'13.9 이상'}];
  /** MIN: 이보다 자료가 적은 칸은 비워 둔다. FEW: 이보다 적으면 빗금을 치고 참고용이라고 적는다. */
  const MIN=3,FEW=10,SIGMA=10,WIDTH=1,NEAR={deg:11.25,ws:.5},RINGS=40,STEP=2,BANDS=5,KERNEL=Array.from({length:3*SIGMA+1},(_,gap)=>Math.exp(-.5*(gap/SIGMA)**2));
  const KINDS=[['polar','폴라플롯'],['rose','오염장미'],['wind','바람장미'],['around','사업장 중심']];
  const STATS=[{id:'mean',label:'평균'},{id:'high25',top:25,label:'상위 25%에 든 비율'},{id:'high10',top:10,label:'상위 10%에 든 비율'}];
  const LIMITATION='폴라플롯·오염장미·사업장 중심 그림은 연구에서 널리 쓰는 선별 방법이며 법정 기준이나 공정시험 절차가 아닙니다. 이동측정은 바람과 장소가 함께 바뀌므로, 어느 바람에서 높다는 결과가 그 방향의 사업장이 배출원이라는 뜻은 아닙니다.';
  const SOURCES=[
    {label:'기상청 바람장미',url:'https://data.kma.go.kr/climate/ObsValSearch/selectObsValSearchWindRose.do',name:'기상자료개방포털. 16방위, 정온 0.4 m/s 이하, 보퍼트 계급',status:'공인 기준(바람장미)'},
    {label:'Carslaw·Beevers 2013',url:'https://doi.org/10.1016/j.envsoft.2012.09.005',name:'풍향·풍속 폴라플롯으로 배출원을 가리는 방법. Environ. Model. Softw. 40, 325–329',status:'학술 방법(폴라플롯)'},
    {label:'Henry 외 2009',url:'https://doi.org/10.1021/es8011723',name:'풍향·풍속 커널 평활(비모수 바람 회귀). Environ. Sci. Technol. 43, 4090–4097',status:'학술 방법(색을 계산한 식)'},
    {label:'Uria-Tellaetxe·Carslaw 2014',url:'https://doi.org/10.1016/j.envsoft.2014.05.002',name:'풍향·풍속별 고농도 비율(CBPF). Environ. Model. Softw. 59, 1–9. 풍향별 비율(CPF)은 Ashbaugh 외 1985, Atmos. Environ. 19, 1263–1270',status:'학술 방법(고농도 비율)'}];

  const none=v=>v===null||v===undefined,RAD=Math.PI/180;
  const tenth=v=>Math.round(v*10)/10,turn=(a,b)=>Math.abs(((a-b)%360+540)%360-180);
  const sector=deg=>Math.round(deg/22.5)%16,nameOf=deg=>DIRECTIONS[sector((deg%360+360)%360)];
  const num=v=>none(v)?'–':v!==0&&Math.abs(v)<.1?String(+v.toPrecision(2)):v.toLocaleString('ko-KR',{minimumFractionDigits:v<100?1:0,maximumFractionDigits:v<100?1:0});
  const pct=v=>none(v)?'–':(v*100).toLocaleString('ko-KR',{maximumFractionDigits:v>0&&v<.01?1:0})+'%';
  /** 눈금·범례의 숫자: 반올림하지 않고 그대로 쓴다. */
  const tick=(v,percent)=>percent?(v*100).toLocaleString('ko-KR',{maximumFractionDigits:2})+'%':v.toLocaleString('ko-KR',{maximumFractionDigits:4});
  const count=n=>n.toLocaleString('ko-KR')+'개',far=m=>m>=1000?`${+(m/1000).toFixed(2)} km`:`${Math.round(m)} m`;
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  /* ---------- 자료 준비 ---------- */
  const plainUnit=unit=>String(unit||'ppb').replace(/^\(|\)$/g,'');
  /** 파일마다 다르게 적은 물질 이름을 하나로 모으는 키. 단위가 다르면 다른 물질처럼 나눈다. */
  const keyOf=(name,unit)=>{const u=plainUnit(unit);return `${(u==='ppb'&&coefficients.lookup(name)?.key)||name}|${u}`;};
  /** 측정 파일 하나를 그림용으로 간추린다. 빈칸은 null로 두어 빼고, 음수(검출한계 아래)는 0으로 본다.
      rawRows: 파서가 빈칸을 0으로 바꾸기 전의 원본 행(없으면 파서 값을 쓴다). date: 시각 열에 날짜가 없을 때 쓸 측정일. */
  function run({id=null,filename='',points,chemicals=[],units={},rawRows=[],date=null}){
    const aligned=rawRows.length>0&&rawRows.length===points.length,columns=[],{metrics}=impact.analyze(points,chemicals,units,rawRows);
    const read=value=>{const n=typeof value==='number'?value:typeof value==='string'&&value.trim()!==''?Number(value):NaN;return Number.isFinite(n)?Math.max(0,n):null;};
    const add=(key,label,unit,values)=>{if(values.some(v=>v!==null))columns.push({key:columns.some(c=>c.key===key)?`${key}|${label}`:key,label,unit,values});};
    const species=chemicals.filter(name=>!impact.isTotal(name)),cell=(name,i)=>read(aligned&&name in rawRows[i]?rawRows[i][name]:points[i].chem?.[name]); // 먼지 파일은 원본 열 이름(단위 포함)이 성분 이름과 다르다
    // 모든 성분이 빈 행의 합산값 0은 잰 값이 아니므로 뺀다.
    if(points.some(p=>Number(p.tvoc)>0))add('tvoc','TVOC (합산)','ppb',points.map((p,i)=>Number(p.tvoc)>0||!species.length||species.some(name=>cell(name,i)!==null)?read(p.tvoc):null));
    for(const name of species)add(keyOf(name,units[name]),(plainUnit(units[name])==='ppb'&&coefficients.lookup(name)?.name)||name,plainUnit(units[name]),points.map((p,i)=>cell(name,i)));
    for(const metric of impact.IDS)add(metric,impact.METRICS[metric].label,impact.METRICS[metric].unit,metrics[metric].values);
    // 바람 열: 풍향이 비었거나 범위를 벗어나면 그 지점은 바람 없음. 풍속이 모두 0이면 센서가 없던 파일로 보고 쓰지 않는다.
    const file=points.map(p=>!none(p.wd)&&p.wd>=0&&p.wd<=360&&p.ws>=0?{wd:p.wd%360,ws:tenth(p.ws)}:null),time=points.map(p=>p.time);
    return {id,filename,date,time,...air.pointTimes(points,date),lat:points.map(p=>p.lat),lon:points.map(p=>p.lon),columns,file:file.some(w=>w?.ws>0)?file:null,kma:null,station:null};
  }
  const redate=(item,date)=>({...item,date,...air.pointTimes(item.time.map(time=>({time})),date),kma:null,station:null});
  const spanOf=item=>item.source?[item.at.reduce((a,b)=>Math.min(a,b)),item.at.reduce((a,b)=>Math.max(a,b))]:null;
  /** 기상청 조회 범위 {tm1,tm2}: 마지막 측정의 1분 뒤까지. 시각을 모르면 null. */
  function rangeOf(item,now=Date.now()){
    const span=spanOf(item);if(!span)return null;
    return weather.validateRange(weather.minuteText(span[0]),weather.minuteText(Math.max(span[1],Math.min(span[1]+60000,span[0]+864e5,now))),now);
  }
  /** 기상청 10분 평균 바람을 지점 시각에 붙인다. 10:34대의 측정은 10:35 값(10:25~10:35 평균)을 쓰고, 그 분이 비면 5분 안에서 가까운 값을 쓴다. */
  function attach(item,{minutes,station,retrievedISO}){
    const table=new Map(minutes.map(m=>[weather.minuteValue(m.time),{wd:m.wd,ws:tenth(m.ws)}]));
    const pick=at=>{if(none(at))return null;for(const k of [1,0,2,-1,3,-2,4,-3,5,-4]){const w=table.get(at+k*60000);if(w)return w;}return null;};
    return {...item,kma:item.at.map(pick),station:{...station,retrievedISO}};
  }
  /** source 'file': 파일에 바람이 있으면 그것을, 없으면 기상청 바람을 쓴다. 'kma': 모두 기상청 바람. */
  const windsOf=(item,source)=>source==='file'&&item.file?item.file:item.kma;
  const stationName=s=>`${s.name||'지점'}(${s.stn})`;
  /** 그림에 적는 자료와 바람의 출처 두 줄. */
  function sourceLines(runs,source){
    const show=ms=>{const t=weather.minuteText(ms);return {day:`${t.slice(0,4)}-${t.slice(4,6)}-${t.slice(6,8)}`,clock:`${t.slice(8,10)}:${t.slice(10)}`};},days=runs.flatMap(r=>{const span=spanOf(r);return span?span.map(ms=>show(ms).day):r.date?[r.date]:[];}).sort();
    const period=days.length?days[0]===days.at(-1)?days[0]:`${days[0]} ~ ${days.at(-1)}`:'측정일 미기록',span=runs.length===1?spanOf(runs[0]):null;
    const files=runs.length===1?`${runs[0].filename} · ${period}${span&&days[0]===days.at(-1)?` ${show(span[0]).clock}~${show(span[1]).clock}`:''}`:`측정 파일 ${runs.length}개 · ${period}`;
    const own=runs.filter(r=>source==='file'&&r.file).length,asked=runs.filter(r=>!(source==='file'&&r.file)&&r.kma),stations=new Map();
    for(const {station} of asked){const row=stations.get(station.stn)||{...station,files:0};row.files++;row.dist=Math.max(row.dist??0,station.dist??0);stations.set(station.stn,row);}
    const list=[...stations.values()].sort((a,b)=>b.files-a.files),one=list.length===1?`${stationName(list[0])} 10분 평균${list[0].dist?` · 측정 구역에서 ${list[0].dist.toFixed(1)} km`:''}`:`10분 평균 · ${list.slice(0,3).map(s=>`${stationName(s)} ${s.files}개 파일`).join(', ')}${list.length>3?` 외 ${list.length-3}곳`:''}`;
    return [files,'바람: '+([own?`측정 파일의 풍향·풍속 열${asked.length?` (${own}개 파일)`:''}`:'',asked.length?'기상청 AWS '+one:''].filter(Boolean).join(' / ')||'자료 없음')];
  }
  /** 여러 파일에 나오는 물질·지표를 합친 목록. */
  function columnsOf(runs){const map=new Map();for(const r of runs)for(const {key,label,unit} of r.columns)if(!map.has(key))map.set(key,{key,label,unit});return [...map.values()];}
  /** 그림에 쓰는 자료: 값이 있는 지점마다 {value,wd,ws,lat,lon,run(몇 번째 파일)}. key가 없으면 바람만 본다(바람장미). */
  function samples(runs,key,source){
    return runs.flatMap((r,run)=>{
      const column=key?r.columns.find(c=>c.key===key):null,winds=windsOf(r,source);if(key&&!column)return [];
      return r.lat.flatMap((lat,i)=>{const value=column?column.values[i]:0;return value===null?[]:[{value,wd:winds?.[i]?.wd??null,ws:winds?.[i]?.ws??null,lat,lon:r.lon[i],run}];});
    });
  }
  const windy=list=>list.filter(p=>p.ws!==null);
  /** 고농도 기준: 전체 값의 (100−top)백분위. */
  const cutOf=(list,top)=>top?stats.percentile(list.map(p=>p.value).sort((a,b)=>a-b),100-top):null;
  const filesOf=list=>new Set(list.map(p=>p.run)).size;
  function summary(list,cut=null){
    const n=list.length;if(!n)return {n,files:0,mean:null,median:null,max:null,high:null,speed:null};
    const values=list.map(p=>p.value).sort((a,b)=>a-b),sum=get=>list.reduce((total,p)=>total+get(p),0);
    return {n,files:filesOf(list),mean:sum(p=>p.value)/n,median:stats.percentile(values,50),max:values[n-1],high:cut===null?null:values.filter(v=>v>cut).length/n,speed:sum(p=>p.ws||0)/n};
  }
  const valueOf=(row,stat)=>stat.top?row.high:row.mean;
  /** 가장 높은 자리. 두세 개의 우연한 값이 뽑히지 않게 자료가 FEW개 이상인 곳을 먼저 본다. */
  const beats=(b,a,value)=>(a.n>=FEW)===(b.n>=FEW)?value(b)>value(a):b.n>=FEW;
  const highest=(rows,value)=>rows.reduce((a,b)=>beats(b,a,value)?b:a);

  /* ---------- 계산 ---------- */
  /** 16방위별 자료 수·평균·중앙값·최고·고농도 비율. 정온은 따로 모은다. */
  function sectors(list,cut){
    const groups=DIRECTIONS.map(()=>[]),calm=[],all=windy(list);
    for(const p of all)(p.ws<=CALM?calm:groups[sector(p.wd)]).push(p);
    return {rows:groups.map((group,i)=>({name:DIRECTIONS[i],deg:i*22.5,...summary(group,cut)})),calm:summary(calm,cut),all:summary(all,cut)};
  }
  /** 풍향·풍속 면. 가까운 바람(±11.25°, ±0.5 m/s)의 자료가 MIN개보다 적은 칸은 null. 그릴 칸이 없으면 null을 돌려준다. */
  function surface(list,stat,cut){
    const bins=new Map(),calm=summary(windy(list).filter(p=>p.ws<=CALM),cut);
    for(const p of windy(list)){
      if(p.ws<=CALM)continue;const wd=Math.round(p.wd)%360,key=wd+'|'+p.ws;let b=bins.get(key);if(!b){b={wd,ws:p.ws,n:0,sum:0};bins.set(key,b);}
      b.n++;b.sum+=stat.top?Number(p.value>cut):p.value;
    }
    const all=[...bins.values()];
    function grid(limit){
      const values=[],counts=[];let reach=0,min=Infinity,max=-Infinity,peak=null;
      for(let k=0;k<RINGS;k++){
        const u=(k+.5)*limit/RINGS,row=new Array(360/STEP).fill(null),local=new Array(360/STEP).fill(0);values.push(row);counts.push(local);if(u<=CALM)continue;
        // 두 커널의 곱이므로 풍속을 먼저 1°마다 모으고, 그다음 풍향으로 훑는다.
        const weight=new Float64Array(360),sum=new Float64Array(360),near=new Float64Array(360);
        for(const b of all){const gap=Math.abs(b.ws-u);if(gap>=WIDTH)continue;const w=1-(gap/WIDTH)**2;weight[b.wd]+=w*b.n;sum[b.wd]+=w*b.sum;if(gap<=NEAR.ws)near[b.wd]+=b.n;}
        for(let d=0;d<row.length;d++){
          let w=0,total=0,n=0;
          for(let gap=-3*SIGMA;gap<=3*SIGMA;gap++){const i=(d*STEP+gap+360)%360;if(!weight[i])continue;const g=KERNEL[Math.abs(gap)];w+=g*weight[i];total+=g*sum[i];if(Math.abs(gap)<=NEAR.deg)n+=near[i];}
          local[d]=n;if(n<MIN)continue;
          const value=row[d]=total/w;reach=u+limit/RINGS/2;min=Math.min(min,value);max=Math.max(max,value);const here={value,wd:d*STEP,ws:u,n};if(!peak||beats(here,peak,p=>p.value))peak=here;
        }
      }
      return {limit,values,counts,reach,min,max,peak,skipped:Boolean(peak)&&peak.value<max};
    }
    if(!all.length)return null;
    let result=grid(round(all.reduce((m,b)=>Math.max(m,b.ws),0)));if(!result.peak)return null;
    if(round(result.reach)<result.limit)result=grid(round(result.reach));
    const center=calm.n>=MIN?valueOf(calm,stat):null;if(center!==null){result.min=Math.min(result.min,center);result.max=Math.max(result.max,center);}
    return {...result,calm,center};
  }
  const nice=raw=>{const power=10**Math.floor(Math.log10(raw));return [1,2,2.5,5,10].map(k=>k*power).find(k=>k>=raw*(1-1e-9));};
  /** 축의 끝: 눈금 3–5개가 되는 깔끔한 값. */
  const axis=max=>{const step=nice((max>0?max:1)/4),end=step*Math.ceil((max>0?max:1)/step-1e-9);return {step,end,ticks:Array.from({length:Math.round(end/step)},(_,i)=>+((i+1)*step).toPrecision(6))};};
  const round=max=>axis(Math.max(max,1)).end;
  /** 16방위 × 풍속 계급별 비율. */
  function windRose(list){
    const all=windy(list),rows=DIRECTIONS.map((name,i)=>({name,deg:i*22.5,counts:CLASSES.map(()=>0),n:0}));let calm=0,speed=0;
    for(const p of all){speed+=p.ws;if(p.ws<=CALM){calm++;continue;}const row=rows[sector(p.wd)];row.n++;row.counts[CLASSES.findIndex(c=>p.ws<=c.to)]++;}
    return {rows,calm,n:all.length,speed:all.length?speed/all.length:null};
  }
  /** 벡터 평균 풍향과 한결같은 정도(1이면 늘 같은 방향). */
  function meanWind(list){
    let x=0,y=0,speed=0,n=0;for(const p of windy(list)){n++;if(p.ws<=CALM)continue;x+=p.ws*Math.sin(p.wd*RAD);y+=p.ws*Math.cos(p.wd*RAD);speed+=p.ws;}
    return speed?{wd:(Math.atan2(x,y)/RAD+360)%360,steady:Math.hypot(x,y)/speed,n}:null;
  }
  const RADII=[200,300,500,1000,2000,3000,5000];
  /** 중심에서 본 방위·거리별 값. 풍하(바람이 불어가는 쪽 ±45°)와 풍상의 평균도 함께 낸다. radius가 없으면 자료의 90%가 드는 범위를 고른다. */
  function around(list,center,{radius=null,cut=null}={}){
    const placed=list.map(p=>({...p,distance:air.distanceKm(center,p)*1000,bearing:air.bearing(center,p)})),sorted=placed.map(p=>p.distance).sort((a,b)=>a-b);
    const size=radius||RADII.find(r=>stats.percentile(sorted,90)<=r)||RADII.at(-1),inside=placed.filter(p=>p.distance<size),groups=Array.from({length:BANDS},()=>DIRECTIONS.map(()=>[])),side={down:[],up:[]};
    for(const p of inside){
      groups[Math.floor(p.distance/size*BANDS)][sector(p.bearing)].push(p);
      if(p.ws>CALM){const gap=turn(p.bearing,p.wd+180);if(gap<=45)side.down.push(p);else if(gap>=135)side.up.push(p);}
    }
    return {radius:size,cells:groups.map(row=>row.map(group=>summary(group,cut))),inside:summary(inside,cut),outside:placed.length-inside.length,down:summary(side.down,cut),up:summary(side.up,cut),wind:meanWind(inside),
      track:inside.map(p=>[p.bearing,p.distance]),nearest:sorted[0]??null};
  }

  /* ---------- 그리기 ---------- */
  // 한 색의 옅음→짙음: 짙을수록 높다. 바람장미의 계급색은 가장 옅은 색도 흰 바탕에서 보이는 단계부터 쓴다.
  const RAMP=['#cce3fd','#9dc8f7','#6aabf1','#338ced','#2370cd','#1757ac','#0e3d7e'],SPEED=['#84b9f3','#519ced','#257de0','#1757ac','#0e3d7e'],BAR='#257de0';
  const INK='#1e293b',TEXT='#475569',GRID='#cbd5e1';
  const px=v=>Math.round(v*10)/10,spot=(cx,cy,deg,r)=>[px(cx+r*Math.sin(deg*RAD)),px(cy-r*Math.cos(deg*RAD))];
  /** 부채꼴 고리의 경로: from에서 to까지 시계 방향, 안쪽 반지름 a, 바깥 반지름 b.
      끝점을 반올림하므로 호 하나는 120°를 넘기지 않는다(넘기면 원의 중심이 밀려 틈이 생긴다). */
  function slice(cx,cy,from,to,a,b){
    const parts=Math.ceil((to-from)/120-1e-9),arcs=(start,end,r,sweep)=>Array.from({length:parts},(_,i)=>`A${px(r)} ${px(r)} 0 0 ${sweep} ${spot(cx,cy,start+(end-start)*(i+1)/parts,r).join(' ')}`).join('');
    return `M${spot(cx,cy,from,b).join(' ')}${arcs(from,to,b,1)}${to-from>=360?'ZM':'L'}${spot(cx,cy,to,a).join(' ')}${a>0?arcs(to,from,a,0):''}Z`;
  }
  /** 값을 깔끔한 경계의 3–7단계 색으로 나눈다. 값이 모두 큰 자리에 몰려 있으면 0부터 시작하지 않는다. */
  function shades(min,max,zero){
    if(!(max>min))return {edges:[min,max],colors:[RAMP[3]],of:()=>0};
    const base=zero||min<=max*.4?0:min,step=nice((max-base)/6),from=Math.floor(base/step+1e-9)*step,size=Math.min(7,Math.max(1,Math.ceil((max-from)/step-1e-9)));
    return {edges:Array.from({length:size+1},(_,i)=>+(from+i*step).toPrecision(6)),colors:Array.from({length:size},(_,i)=>RAMP[size<2?3:Math.round(i*6/(size-1))]),of:v=>Math.min(size-1,Math.max(0,Math.floor((v-from)/step+1e-9)))};
  }
  const glyph=c=>c.charCodeAt(0)>0x2e7f?1:/[ilI.,:;'|()[\] ]/.test(c)?.34:.58,wide=(text,size)=>Array.from(String(text)).reduce((sum,c)=>sum+glyph(c)*size,0);
  function wrap(text,size,room){
    const out=[];let line='';
    for(const word of String(text).split(' ')){
      const next=line?line+' '+word:word;
      if(wide(next,size)<=room){line=next;continue;}
      if(line)out.push(line);line='';for(const c of Array.from(word)){if(wide(line+c,size)>room){out.push(line);line='';}line+=c;}
    }
    if(line)out.push(line);return out;
  }
  const words=(x,y,text,{size=11,anchor='middle',fill=TEXT,weight=400,halo=false}={})=>`<text x="${px(x)}" y="${px(y)}" font-size="${size}" text-anchor="${anchor}" fill="${fill}"${weight===400?'':` font-weight="${weight}"`}${halo?' stroke="#fff" stroke-width="3" stroke-linejoin="round" paint-order="stroke"':''}>${esc(text)}</text>`;
  /** 제목·부제·둥근 판·범례·설명을 세로로 쌓은 그림 한 장. paint(cx,cy,R)은 판 안을, legend(x,y,room)은 범례를 그린다. */
  function sheet({width=640,title,lines,foot,sample},paint,legend){
    const W=Math.max(300,Math.min(720,Math.round(width))),pad=14,room=W-2*pad,heads=wrap(title,16,room),subs=[...(sample?['가상 예시 · 실제 관측 아님']:[]),...lines].flatMap(t=>wrap(t,12,room)),notes=foot.flatMap(t=>wrap(t,11,room));
    const R=Math.min(W*.36,W/2-46),top=14+heads.length*22+subs.length*17,cx=W/2,cy=top+30+R,key=legend(pad,cy+R+46,room),H=key.bottom+14+notes.length*16;
    const body=paint(cx,cy,R),names=DIRECTIONS.map((name,i)=>{if(i%2)return '';const [x,y]=spot(cx,cy,i*22.5,R+17);return words(x,y+4,name,{size:12,fill:INK,weight:i%4?400:700});}).join('');
    return {W,H,cx,cy,R,title,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}"><rect width="${W}" height="${H}" fill="#fff"/><g font-family="Malgun Gothic,Apple SD Gothic Neo,sans-serif">${heads.map((t,i)=>words(pad,24+i*22,t,{size:16,anchor:'start',fill:INK,weight:700})).join('')}${subs.map((t,i)=>words(pad,24+heads.length*22+i*17,t,{size:12,anchor:'start'})).join('')}${body}${names}${key.svg}${notes.map((t,i)=>words(pad,key.bottom+20+i*16,t,{anchor:'start'})).join('')}</g></svg>`};
  }
  /** 자료가 FEW개보다 적은 곳에 덧씌우는 빗금. 짙은 칸과 옅은 칸 모두에서 보이게 흰 줄과 검은 줄을 나란히 둔다. */
  const HATCH='<pattern id="windFew" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M1.5 0V6" stroke="#fff" stroke-width="1.6"/><path d="M2.7 0V6" stroke="'+INK+'" stroke-width=".8" stroke-opacity=".55"/></pattern>';
  const hatched=d=>d?`${HATCH}<path d="${d}" fill="url(#windFew)"/>`:'',hatchNote=` 빗금은 자료가 ${FEW}개보다 적어 참고만 할 곳입니다.`;
  const plate=(cx,cy,R)=>`<circle cx="${px(cx)}" cy="${px(cy)}" r="${px(R)}" fill="#fff" stroke="${GRID}"/>`;
  const spokes=(cx,cy,R,from=0)=>Array.from({length:8},(_,i)=>{const [x1,y1]=spot(cx,cy,i*45,from),[x2,y2]=spot(cx,cy,i*45,R);return `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${GRID}" stroke-opacity=".7"/>`;}).join('');
  /** 동심원 눈금. 글자는 자료가 가장 적은 대각선 방향(quiet)에 둔다. */
  const circles=(cx,cy,ticks,quiet)=>ticks.map(([r,text])=>{const [x,y]=spot(cx,cy,quiet,r);return `<circle cx="${px(cx)}" cy="${px(cy)}" r="${px(r)}" fill="none" stroke="${GRID}"/>`+words(x,y+4,text,{halo:true});}).join('');
  const quietest=weight=>[45,135,225,315].map(deg=>[deg+11.25,weight(deg+11.25)]).sort((a,b)=>a[1]-b[1])[0][0];
  /** 범례 제목: 좁은 그림에서는 여러 줄로 접는다. */
  const line=title=>(x,y,room)=>{const rows=wrap(title,11,room);return {bottom:y+(rows.length-1)*15,svg:rows.map((text,i)=>words(x,y+i*15,text,{anchor:'start',fill:INK})).join('')};};
  function colorKey(shade,title,percent){
    return (x,top,room)=>{
      const head=line(title)(x,top,room),y=head.bottom,n=shade.colors.length,w=Math.min(46,(room-20)/n),text=v=>tick(v,percent),skip=shade.edges.some(v=>wide(text(v),11)>w-6)?2:1;
      return {bottom:y+34,svg:head.svg+shade.colors.map((c,i)=>`<rect x="${px(x+i*w)}" y="${y+8}" width="${px(w-2)}" height="10" fill="${c}"/>`).join('')+(n>1?shade.edges.map((v,i)=>i%skip?'':words(x+i*w-(i?1:0),y+32,text(v),{anchor:i?i===n?'end':'middle':'start'})).join(''):words(x,y+32,text(shade.edges[0]),{anchor:'start'}))};
    };
  }
  /** 최고 자리 옆에 적는 말: 자료가 적으면 참고용, 더 높은 빗금 칸을 빼고 골랐으면 그 사실. */
  const few=(n,skipped)=>n<FEW?' (자료가 적어 참고용)':skipped?' · 빗금 제외':'',aside=skipped=>skipped?', 빗금 제외':'';
  /** 여러 파일을 함께 그릴 때만 붙인다. */
  const from=(files,all)=>all.files>1?`(파일 ${files}개)`:'';
  const passed=(rows,best,value)=>rows.some(r=>value(r)>value(best));
  const polarAt=(s,x,y)=>{const dx=x-s.cx,dy=y-s.cy;return {r:Math.hypot(dx,dy),deg:(Math.atan2(dx,-dy)/RAD+360)%360};};
  const readings=(row,stat,unit)=>`평균 ${num(row.mean)} ${unit} · 최고 ${num(row.max)}${stat.top?` · 상위 ${stat.top}%에 든 비율 ${pct(row.high)}`:''} · 자료 ${count(row.n)}`;

  /** 칸마다의 번호(-1이면 비움)를 받아, 같은 번호의 이웃한 칸을 이은 경로를 번호별로 돌려준다. */
  function tiles(grid,kinds,cx,cy,R){
    const paths=new Array(kinds).fill(''),size=360/STEP;
    grid.forEach((code,ring)=>{
      const a=ring*R/RINGS,b=(ring+1)*R/RINGS;
      if(code.every(c=>c===code[0])){if(code[0]>=0)paths[code[0]]+=slice(cx,cy,0,360,a,b);return;}
      const first=code.findIndex((c,i)=>c!==code[(i+size-1)%size]); // 번호가 바뀌는 곳에서 시작한다
      for(let i=0;i<size;){const c=code[(first+i)%size];let j=i+1;while(j<size&&code[(first+j)%size]===c)j++;if(c>=0)paths[c]+=slice(cx,cy,(first+i-.5)*STEP,(first+j-.5)*STEP,a,b);i=j;}
    });
    return paths;
  }
  /** 폴라플롯: 중심에서 멀수록 센 바람, 색은 그 바람일 때의 값. */
  function drawPolar(list,o){
    const s=surface(list,o.stat,o.cut);if(!s)return null;
    const show=o.stat.top?pct:num,shade=shades(s.min,s.max,Boolean(o.stat.top)),title=valueTitle(o),{ticks}=axis(s.limit),spread=sectors(list,o.cut),size=360/STEP,sparse=s.values.map((row,ring)=>row.map((v,d)=>v!==null&&s.counts[ring][d]<FEW?0:-1)),rough=sparse.some(row=>row.includes(0));
    const sheetOf=sheet({...o,title:`${o.label} 폴라플롯`,lines:[`${title} · 가장 높은 바람: ${nameOf(s.peak.wd)} ${s.peak.ws.toFixed(1)} m/s (${show(s.peak.value)}${o.stat.top?'':' '+o.unit}${aside(s.skipped)})`,...o.lines],
      foot:[`풍향은 바람이 불어오는 방향이고 중심에서 멀수록 센 바람입니다(단위 m/s). 가운데 원은 정온(${CALM} m/s 이하)입니다. 색이 없는 곳은 그런 바람의 자료가 ${MIN}개보다 적은 곳입니다.${rough?hatchNote:''}`]},(cx,cy,R)=>{
      const k=R/s.limit;
      return plate(cx,cy,R)+spokes(cx,cy,R)+tiles(s.values.map(row=>row.map(v=>v===null?-1:shade.of(v))),shade.colors.length,cx,cy,R).map((d,i)=>d?`<path d="${d}" fill="${shade.colors[i]}" stroke="${shade.colors[i]}" stroke-width=".6"/>`:'').join('')+hatched(tiles(sparse,1,cx,cy,R)[0])
        +`<circle cx="${px(cx)}" cy="${px(cy)}" r="${px(Math.max(5,CALM*k))}" fill="${s.center===null?'#fff':shade.colors[shade.of(s.center)]}" stroke="#fff" stroke-width="1.5"/>`
        +circles(cx,cy,ticks.map(t=>[t*k,String(t)]),quietest(deg=>s.counts.reduce((sum,row)=>sum+row[Math.round(deg/STEP)%size],0)));
    },colorKey(shade,title,Boolean(o.stat.top)));
    const wd=spread.rows.filter(r=>r.n>=MIN).length,peakFiles=filesOf(windy(list).filter(p=>p.ws>CALM&&turn(p.wd,s.peak.wd)<=NEAR.deg&&Math.abs(p.ws-s.peak.ws)<=NEAR.ws));
    return {...sheetOf,peakFiles,
      hit(x,y){
        const {r,deg}=polarAt(sheetOf,x,y),u=r/sheetOf.R*s.limit;if(u>s.limit)return null;
        if(r<=Math.max(5,CALM*sheetOf.R/s.limit))return `정온(${CALM} m/s 이하) · `+(s.calm.n?readings(s.calm,o.stat,o.unit):'자료 없음');
        const ring=Math.min(RINGS-1,Math.floor(u/s.limit*RINGS)),d=Math.round(deg/STEP)%size,value=s.values[ring][d],where=`${nameOf(deg)}(${Math.round(deg)%360}°) ${u.toFixed(1)} m/s`;
        return value===null?`${where} · 자료 ${MIN}개 미만`:`${where} · ${o.stat.top?o.stat.label:'평균'} ${show(value)}${o.stat.top?'':' '+o.unit} · 가까운 자료 ${count(s.counts[ring][d])}`;
      },
      facts:[['가장 높은 바람',`${nameOf(s.peak.wd)} ${s.peak.ws.toFixed(1)} m/s`,`${show(s.peak.value)}${o.stat.top?'':' '+o.unit} · 가까운 자료 ${count(s.peak.n)}${from(peakFiles,spread.all)}${few(s.peak.n,s.skipped)}`],...common(spread,o,list),coverage(wd)],table:sectorTable(spread,o),coverage:wd,
      record:{peak:{windFromDeg:s.peak.wd,windSpeedMs:+s.peak.ws.toFixed(2),value:s.peak.value,nearbyCount:s.peak.n,files:peakFiles},sectors:spread}};
  }
  const valueTitle=o=>o.stat.top?`${o.stat.label} (기준 ${num(o.cut)} ${o.unit} 초과)`:`평균 (${o.unit})`;
  const common=(spread,o,list)=>[[`전체 평균 (${o.unit})`,num(spread.all.mean),`바람을 붙인 자료 ${count(spread.all.n)}${list.length>spread.all.n?` / 전체 ${count(list.length)}`:''}`],['정온일 때 평균',num(spread.calm.mean),`자료의 ${pct(spread.all.n?spread.calm.n/spread.all.n:null)} (${CALM} m/s 이하)`]];
  const coverage=n=>['자료가 있는 풍향',`16방위 중 ${n}방위`,n<8?'다른 날 파일을 함께 고르면 넓어집니다':''];
  function sectorTable(spread,o){
    const many=spread.all.files>1,high=o.stat.top?[`상위 ${o.stat.top}%에 든 비율`]:[],cells=r=>[count(r.n),...(many?[count(r.files)]:[]),num(r.speed),num(r.mean),num(r.median),num(r.max),...(o.stat.top?[pct(r.high)]:[])];
    return {head:['풍향 (불어오는 쪽)','자료',...(many?['파일']:[]),'평균 풍속 (m/s)',`평균 (${o.unit})`,'중앙값','최고',...high],rows:[...spread.rows.map(r=>({cells:[r.name,...cells(r)],weak:r.n<FEW})),{cells:['정온',...cells(spread.calm)],weak:spread.calm.n<FEW},{cells:['전체',...cells(spread.all)],total:true}],
      raw:[['풍향 (불어오는 쪽)','풍향 (°)','자료 수',...(many?['파일 수']:[]),'평균 풍속 (m/s)',`평균 (${o.unit})`,`중앙값 (${o.unit})`,`최고 (${o.unit})`,...high],...[...spread.rows,{name:'정온',deg:'',...spread.calm},{name:'전체',deg:'',...spread.all}].map(r=>[r.name,r.deg,r.n,...(many?[r.files]:[]),r.speed,r.mean,r.median,r.max,...(o.stat.top?[r.high]:[])])]};
  }

  /** 오염장미: 막대 길이가 그 풍향일 때의 값. 점선은 바람과 상관없는 전체 값이다. */
  function drawRose(list,o){
    const spread=sectors(list,o.cut),usable=spread.rows.filter(r=>r.n>=MIN);if(!usable.length)return null;
    const show=o.stat.top?pct:num,value=r=>valueOf(r,o.stat),whole=value(spread.all),best=highest(usable,value),skipped=passed(usable,best,value),{end,ticks}=axis(Math.max(...usable.map(value),whole)),title=valueTitle(o),bar=(cx,cy,R)=>r=>slice(cx,cy,r.deg-8.5,r.deg+8.5,0,value(r)/end*R);
    const s=sheet({...o,title:`${o.label} 오염장미`,lines:[`${title} · 가장 높은 풍향: ${best.name} (${show(value(best))}${o.stat.top?'':' '+o.unit}${aside(skipped)})`,...o.lines],
      foot:[`풍향은 바람이 불어오는 방향입니다. 막대가 점선보다 길면 그 바람일 때 평소보다 높았다는 뜻입니다. 막대가 없는 쪽은 자료가 ${MIN}개보다 적은 곳입니다.${usable.some(r=>r.n<FEW)?hatchNote:''}`]},(cx,cy,R)=>plate(cx,cy,R)+spokes(cx,cy,R)+circles(cx,cy,ticks.map(t=>[t/end*R,'']),0)
      +usable.filter(value).map(r=>`<path d="${bar(cx,cy,R)(r)}" fill="${BAR}" stroke="#fff"/>`).join('')+hatched(usable.filter(r=>value(r)&&r.n<FEW).map(bar(cx,cy,R)).join(''))
      +`<circle cx="${px(cx)}" cy="${px(cy)}" r="${px(whole/end*R)}" fill="none" stroke="${INK}" stroke-width="1.2" stroke-dasharray="5 4"/>`+ticks.map(t=>{const [x,y]=spot(cx,cy,quietest(deg=>{const r=spread.rows[sector(deg)];return r.n>=MIN?value(r):0;}),t/end*R);return words(x,y+4,tick(t,Boolean(o.stat.top)),{halo:true});}).join(''),
      line(`막대 길이 = ${title} · 점선 = 전체 ${show(whole)}`));
    return {...s,peakFiles:best.files,hit(x,y){const {r,deg}=polarAt(s,x,y);if(r>s.R)return null;const row=spread.rows[sector(deg)];return `${row.name} · `+(row.n?readings(row,o.stat,o.unit)+(row.n<MIN?' (참고용)':''):'자료 없음');},
      facts:[['가장 높은 풍향',best.name,`${show(value(best))}${o.stat.top?'':' '+o.unit} · 자료 ${count(best.n)}${from(best.files,spread.all)}${few(best.n,skipped)}`],...common(spread,o,list),coverage(usable.length)],table:sectorTable(spread,o),coverage:usable.length,record:{peak:{windFrom:best.name,value:value(best),count:best.n,files:best.files},sectors:spread}};
  }

  /** 바람장미: 풍향별 빈도를 풍속 계급으로 쌓는다. 가운데 원은 정온 비율. */
  function drawWind(list,o){
    const w=windRose(list);if(!w.n)return null;
    const share=n=>n/w.n,top=w.rows.reduce((a,b)=>b.n>a.n?b:a),{end,ticks}=axis(share(Math.max(top.n,1))),used=CLASSES.map((c,i)=>({...c,color:SPEED[i],i})),calm=share(w.calm);
    const s=sheet({...o,title:'측정하는 동안의 바람장미',lines:[`풍향별 빈도 (%) · 가장 잦은 풍향: ${top.n?`${top.name} (${pct(share(top.n))})`:'없음(모두 정온)'} · 평균 풍속 ${num(w.speed)} m/s`,...o.lines],
      foot:[`막대는 바람이 불어오는 방향입니다. 가운데는 정온(${CALM} m/s 이하)의 비율입니다. 정온 기준과 16방위는 기상청 바람장미를 따랐습니다.`]},(cx,cy,R)=>{
      const hole=R*.16,at=v=>hole+v/end*(R-hole);
      return plate(cx,cy,R)+spokes(cx,cy,R,hole)+circles(cx,cy,ticks.map(t=>[at(t),'']),0)+w.rows.map(r=>{let sum=0;return r.counts.map((n,i)=>{if(!n)return '';const a=at(share(sum));sum+=n;return `<path d="${slice(cx,cy,r.deg-8.5,r.deg+8.5,a,at(share(sum)))}" fill="${SPEED[i]}" stroke="#fff"/>`;}).join('');}).join('')
        +`<circle cx="${px(cx)}" cy="${px(cy)}" r="${px(hole)}" fill="#fff" stroke="${GRID}"/>`+words(cx,cy-3,'정온',{fill:INK})+words(cx,cy+12,pct(calm),{size:12,fill:INK,weight:700})
        +ticks.map(t=>{const [x,y]=spot(cx,cy,quietest(deg=>w.rows[sector(deg)].n),at(t));return words(x,y+4,tick(t,true),{halo:true});}).join('');
    },(x,y,room)=>{
      let left=x,top=y+18,svg=words(x,y,'풍속 (m/s)',{anchor:'start',fill:INK});
      for(const c of used){const size=22+wide(c.label,11)+14;if(left+size>x+room){left=x;top+=18;}svg+=`<rect x="${px(left)}" y="${top-9}" width="14" height="10" fill="${c.color}"/>`+words(left+20,top,c.label,{anchor:'start'});left+=size;}
      return {bottom:top,svg};
    });
    const dirs=w.rows.filter(r=>r.n).length,cells=r=>[...r.counts.map(n=>n?pct(share(n)):'–'),pct(share(r.n)),count(r.n)];
    return {...s,hit(x,y){const {r,deg}=polarAt(s,x,y);if(r>s.R)return null;if(r<=s.R*.16)return `정온(${CALM} m/s 이하) ${pct(calm)} · 자료 ${count(w.calm)}`;const row=w.rows[sector(deg)];return `${row.name} ${pct(share(row.n))} · `+(row.n?used.filter(c=>row.counts[c.i]).map(c=>`${c.label} m/s ${pct(share(row.counts[c.i]))}`).join(' · '):'자료 없음');},
      facts:[['가장 잦은 풍향',top.n?top.name:'없음',top.n?`전체의 ${pct(share(top.n))}`:'모두 정온'],['평균 풍속',`${num(w.speed)} m/s`,`자료 ${count(w.n)}`],['정온',pct(calm),`${CALM} m/s 이하`],coverage(dirs)],coverage:dirs,
      table:{head:['풍향 (불어오는 쪽)',...CLASSES.map(c=>c.label),'합계','자료'],rows:[...w.rows.map(r=>({cells:[r.name,...cells(r)],weak:!r.n})),{cells:['정온',...CLASSES.map(()=>'–'),pct(calm),count(w.calm)]}],raw:[['풍향 (불어오는 쪽)','풍향 (°)',...CLASSES.map(c=>`${c.label} m/s (%)`),'합계 (%)','자료 수'],...w.rows.map(r=>[r.name,r.deg,...r.counts.map(n=>share(n)*100),share(r.n)*100,r.n]),['정온','',...CLASSES.map(()=>''),calm*100,w.calm]]},
      record:{calmShare:calm,meanSpeedMs:w.speed,count:w.n,classesMs:CLASSES.map(c=>c.label),sectors:w.rows.map(r=>({name:r.name,counts:r.counts}))}};
  }

  /** 사업장(지점) 중심: 중심에서 본 방위와 거리마다의 값. 화살표는 바람이 불어가는 쪽. */
  function drawAround(list,o){
    const a=around(list,o.center,{radius:o.radius,cut:o.cut}),shown=a.cells.flatMap((row,band)=>row.map((cell,i)=>({...cell,band,i}))).filter(c=>c.n>=MIN);if(!shown.length)return {empty:true,radius:a.radius,nearest:a.nearest};
    const show=o.stat.top?pct:num,value=c=>valueOf(c,o.stat),shade=shades(Math.min(...shown.map(value)),Math.max(...shown.map(value)),Boolean(o.stat.top)),best=highest(shown,value),skipped=passed(shown,best,value),title=valueTitle(o),step=a.radius/BANDS,piece=(cx,cy,k)=>c=>slice(cx,cy,c.i*22.5-11.25,c.i*22.5+11.25,c.band*step*k,(c.band+1)*step*k),span=band=>a.radius<=1000?`${Math.round(band*step)}–${Math.round((band+1)*step)} m`:`${+(band*step/1000).toFixed(2)}–${+((band+1)*step/1000).toFixed(2)} km`;
    const arrow=a.wind&&a.wind.steady>=.7?(a.wind.wd+180)%360:null;
    const s=sheet({...o,title:`${o.center.name} 중심 ${o.label}`,lines:[`${title} · 가장 높은 곳: ${DIRECTIONS[best.i]}쪽 ${span(best.band)} (${show(value(best))}${o.stat.top?'':' '+o.unit}${aside(skipped)})`,...o.lines],
      foot:[`가운데는 ${o.center.name}이고, 방향은 그 지점에서 본 측정 위치의 방위, 중심에서 멀수록 먼 거리입니다. 작은 점은 측정 위치입니다. 색이 없는 칸은 자료가 ${MIN}개보다 적은 곳입니다.${shown.some(c=>c.n<FEW)?hatchNote:''}${arrow===null?'':' 화살표는 바람이 불어가는 쪽입니다.'} 가운데에 둔 곳이 배출원이라는 뜻은 아닙니다.`]},(cx,cy,R)=>{
      const k=R/a.radius,dots=a.track.length<=4000?`<path d="${a.track.map(([deg,m])=>{const [x,y]=spot(cx,cy,deg,m*k);return `M${x} ${y}h0`;}).join('')}" stroke="${INK}" stroke-width="1.8" stroke-linecap="round" stroke-opacity=".45"/>`:'';
      let wind='';if(arrow!==null){const [x1,y1]=spot(cx,cy,arrow,12),[x2,y2]=spot(cx,cy,arrow,R-4),[x3,y3]=spot(x2,y2,arrow+155,11),[x4,y4]=spot(x2,y2,arrow-155,11);const d=`M${x1} ${y1}L${x2} ${y2}M${x3} ${y3}L${x2} ${y2}L${x4} ${y4}`;wind=`<path d="${d}" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`;}
      return plate(cx,cy,R)+shown.map(c=>`<path d="${piece(cx,cy,k)(c)}" fill="${shade.colors[shade.of(value(c))]}" stroke="#fff"/>`).join('')+hatched(shown.filter(c=>c.n<FEW).map(piece(cx,cy,k)).join(''))+circles(cx,cy,Array.from({length:BANDS},(_,i)=>[(i+1)*step*k,'']),0)+dots+wind
        +`<circle cx="${px(cx)}" cy="${px(cy)}" r="6" fill="#f47230" stroke="#fff" stroke-width="2"/>`+Array.from({length:BANDS},(_,i)=>{const [x,y]=spot(cx,cy,quietest(deg=>a.cells.reduce((sum,row)=>sum+row[sector(deg)].n,0)+(arrow!==null&&turn(deg,arrow)<12?1e6:0)),(i+1)*step*k);return words(x,y+4,far((i+1)*step),{halo:true});}).join('');
    },colorKey(shade,title,Boolean(o.stat.top)));
    const amount=side=>side.n?`${num(side.mean)} ${o.unit}`:'–',ratio=a.down.n>=MIN&&a.up.n>=MIN&&a.up.mean>0?` (풍상의 ${num(a.down.mean/a.up.mean)}배)`:'';
    return {...s,radius:a.radius,peakFiles:best.files,hit(x,y){const {r,deg}=polarAt(s,x,y);if(r>=s.R)return null;const band=Math.floor(r/s.R*BANDS),i=sector(deg),cell=a.cells[band][i];return `${DIRECTIONS[i]}쪽 ${span(band)} · `+(cell.n?readings(cell,o.stat,o.unit)+(cell.n<MIN?' (참고용)':''):'자료 없음');},
      facts:[['바람이 불어가는 쪽(풍하)',amount(a.down),a.down.n?`±45° 안 평균 · 자료 ${count(a.down.n)}${ratio}`:'바람 자료가 없거나 그쪽에서 재지 않았습니다'],['바람이 불어오는 쪽(풍상)',amount(a.up),a.up.n?`±45° 안 평균 · 자료 ${count(a.up.n)}`:'바람 자료가 없거나 그쪽에서 재지 않았습니다'],
        ['가장 높은 곳',`${DIRECTIONS[best.i]}쪽 ${span(best.band)}`,`${show(value(best))}${o.stat.top?'':' '+o.unit} · 자료 ${count(best.n)}${from(best.files,a.inside)}${few(best.n,skipped)}`],[`${far(a.radius)} 안 평균 (${o.unit})`,num(a.inside.mean),`자료 ${count(a.inside.n)}${a.outside?` · 범위 밖 ${count(a.outside)}`:''}`]],
      table:{head:['방위',...a.cells.map((_,band)=>span(band))],rows:DIRECTIONS.map((name,i)=>({cells:[name,...a.cells.map(row=>row[i].n>=MIN?`${show(value(row[i]))} (${row[i].n})`:row[i].n?`(${row[i].n})`:'–')],weak:a.cells.every(row=>row[i].n<MIN)})),
        raw:[['방위','거리 시작 (m)','거리 끝 (m)','자료 수',...(a.inside.files>1?['파일 수']:[]),`평균 (${o.unit})`,`중앙값 (${o.unit})`,`최고 (${o.unit})`,...(o.stat.top?[`상위 ${o.stat.top}%에 든 비율`]:[])],...a.cells.flatMap((row,band)=>row.flatMap((c,i)=>c.n?[[DIRECTIONS[i],band*step,(band+1)*step,c.n,...(a.inside.files>1?[c.files]:[]),c.mean,c.median,c.max,...(o.stat.top?[c.high]:[])]]:[]))]},
      record:{center:o.center,radiusM:a.radius,downwind:a.down,upwind:a.up,peak:{bearing:DIRECTIONS[best.i],distanceM:[best.band*step,(best.band+1)*step],value:value(best),count:best.n,files:best.files}}};
  }
  const DRAW={polar:drawPolar,rose:drawRose,wind:drawWind,around:drawAround};
  /** 그림 한 장: {svg,W,H,hit(x,y),facts,table,record}. 그릴 자료가 모자라면 null(사업장 중심은 {empty,nearest}).
      options: {width,label,unit,stat,lines,center,radius,sample}. */
  function figure(kind,list,options){
    const o={label:'',unit:'',stat:STATS[0],lines:[],...options},used=kind==='around'?list:windy(list);
    const result=DRAW[kind](list,{...o,cut:o.stat.top?cutOf(used,o.stat.top):null});if(result?.table)result.table.raw=tidy(result.table.raw);return result;
  }
  /** 저장용 숫자: 계산하며 생긴 끝자리(88.38199999…)를 정리한다. 좌표가 잘리지 않게 10자리까지 둔다. */
  const tidy=rows=>rows.map(row=>row.map(v=>typeof v==='number'?+v.toPrecision(10):v));
  /** 바람을 붙인 측정값 전체(CSV). 열 이름 date·ws·wd는 R의 openair가 바로 읽는 이름이다. */
  function samplesCsv(runs,source){
    const columns=columnsOf(runs),clock=ms=>{const t=weather.minuteText(ms);return `${t.slice(0,4)}-${t.slice(4,6)}-${t.slice(6,8)} ${t.slice(8,10)}:${t.slice(10)}`;};
    return tidy([['file','time_in_file','date','latitude','longitude','ws','wd','wind_source',...columns.map(c=>`${c.label} (${c.unit})`)],...runs.flatMap(r=>{
      const winds=windsOf(r,source),from=source==='file'&&r.file?'측정 파일':r.station?`기상청 AWS ${r.station.name||''}(${r.station.stn}) 10분 평균`:'',values=columns.map(c=>r.columns.find(x=>x.key===c.key)?.values);
      return r.lat.map((lat,i)=>[r.filename,r.time[i],none(r.at[i])?'':clock(r.at[i]),lat,r.lon[i],winds?.[i]?.ws??'',winds?.[i]?.wd??'',winds?.[i]?from:'',...values.map(v=>v?.[i]??'')]);
    })]);
  }
  return {KINDS,STATS,DIRECTIONS,CLASSES,CALM,MIN,FEW,RADII,SOURCES,LIMITATION,RAMP,SPEED,nameOf,num,pct,far,keyOf,run,redate,rangeOf,attach,windsOf,sourceLines,columnsOf,samples,sectors,surface,windRose,meanWind,around,shades,axis,figure,samplesCsv};
});
