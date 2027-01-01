/* 측정 파일 여러 개의 통계: 파일마다 요약을 만들고 산단·지역·날짜로 묶어 비교한다.
   지표(metric)는 세 가지다. conc=합산농도(ppb), ofp=오존 생성잠재량, soa=초미세먼지 생성잠재량.
   묶음 통계는 묶음 안 모든 측정 지점을 한데 모아 계산한다(지점 수 가중). 합산농도와 성분 농도의 0·음수·빈값은 실적 양식과 같이 제외한다. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./result-sheet.js'),require('./name-draft.js'),require('./impact.js'));
  else root.MamoArchiveStats=factory(root.MamoResultSheet,root.MamoNameDraft,root.MamoImpact);
})(typeof globalThis!=='undefined'?globalThis:this,(sheet,nameDraft,impact)=>{
  'use strict';
  const NONE='미기록';
  const KEYS=[['complex','산단별'],['sigungu','시군구별'],['sido','시도별'],['category','산단 구분별'],['month','월별'],['date','일별'],['file','파일별']];
  const METRICS={conc:{label:'합산농도',unit:'ppb'},ofp:{label:impact.METRICS.ofp.label,unit:impact.METRICS.ofp.unit},soa:{label:impact.METRICS.soa.label,unit:impact.METRICS.soa.unit}};
  const CHRONOLOGICAL=new Set(['month','date']);
  // 반복 고농도 구간: 그날 구간 평균의 상위 10%에 들면 '고농도일'. 구간이 너무 적은 파일은 상위 10%를 정할 수 없어 뺀다.
  const HOT_PERCENTILE=90,MIN_CELLS=10;
  const isTotal=name=>/tvoc|total|합산|합계/i.test(String(name??''));
  const positive=value=>{const n=typeof value==='number'?value:parseFloat(value);return Number.isFinite(n)&&n>0?n:null;};
  const acc=()=>({n:0,sum:0,max:null});
  function add(a,value){if(value===null)return;a.n++;a.sum+=value;if(a.max===null||value>a.max)a.max=value;}
  function merge(a,b){a.n+=b.n;a.sum+=b.sum;if(b.max!==null&&(a.max===null||b.max>a.max))a.max=b.max;}
  const mean=a=>a.n?a.sum/a.n:null;
  const average=list=>list.length?list.reduce((sum,v)=>sum+v,0)/list.length:null;
  /** Percentile (0–100) of an ascending array, linear interpolation. */
  function percentile(sorted,p){
    if(!sorted.length)return null;
    const at=(sorted.length-1)*p/100,low=Math.floor(at),high=Math.ceil(at);
    return sorted[low]+(sorted[high]-sorted[low])*(at-low);
  }
  const ascending=values=>values.slice().sort((a,b)=>a-b);
  /** mean, sample standard deviation, median, 90th percentile and max of a list of values. */
  function describe(values){
    const sorted=ascending(values),n=sorted.length;
    if(!n)return {n:0,mean:null,sd:null,median:null,p90:null,max:null};
    let m=0,m2=0,i=0;for(const v of sorted){i++;const d=v-m;m+=d/i;m2+=d*(v-m);}
    return {n,mean:m,sd:n>1?Math.sqrt(Math.max(0,m2/(n-1))):null,median:percentile(sorted,50),p90:percentile(sorted,90),max:sorted[n-1]};
  }
  /** One stored file → summary. index: MamoNameDraft.buildIndex(...) or null. rawRows: 파서가 0으로 바꾸기 전의 원본 행(없으면 파서 값을 쓴다). */
  function summarizeFile({id,filename,points,chemicals,units,rawRows,index}){
    points=points||[];chemicals=chemicals||[];
    const d=nameDraft.draft({filename,points,index}),total=acc(),chem={},values=[];
    const names=chemicals.filter(name=>!isTotal(name));
    for(const name of names)chem[name]=acc();
    const dataset=impact.analyze(points,chemicals,units||{},rawRows?.length===points.length?rawRows:points.map(point=>point?.chem||{}));
    const track=points.map((point,i)=>{
      // 실적 양식과 같은 합산농도; 성분 열이 없는 파일은 파서가 읽은 TVOC 값을 쓴다.
      const value=sheet.pointTotal(point,chemicals)??positive(point?.tvoc);
      add(total,value);if(value!==null)values.push(value);
      let top=null,peak=0;
      for(const name of names){const v=positive(point?.chem?.[name]);add(chem[name],v);if(v!==null&&v>peak){peak=v;top=name;}}
      const {ofp,soa}=dataset.metrics;
      return {lat:point?.lat,lon:point?.lon,conc:value,ofp:ofp.values[i],soa:soa.values[i],top:{conc:top,ofp:ofp.strongest[i],soa:soa.strongest[i]}};
    });
    const metrics={conc:{values,contributions:Object.fromEntries(Object.entries(chem).map(([name,a])=>[name,a.sum])),valid:values.length}};
    for(const metric of impact.IDS){
      const m=dataset.metrics[metric];
      metrics[metric]={values:m.values.filter(v=>v!==null),contributions:Object.fromEntries(m.summary.map(row=>[row.chemical,row.total])),valid:m.validCount};
    }
    return {id:id??null,filename,date:d.date||null,month:d.date?d.date.slice(0,7):null,complex:d.complex||'',category:d.category||'',sido:d.sido||'',sigungu:d.sigungu||'',
      pointCount:points.length,total,values,chem,metrics,track,mapping:dataset.mapping};
  }
  function labelOf(summary,key){
    if(key==='file')return summary.filename;
    if(key==='sigungu')return summary.sigungu?`${summary.sido} ${summary.sigungu}`.trim():NONE;
    return summary[key]||NONE;
  }
  /** Contribution of each chemical to the metric over several files: [{name,sum,mean,share}] highest first. */
  function contributionsOf(summaries,metric){
    const sums=new Map();let points=0,all=0;
    for(const s of summaries){
      points+=s.metrics[metric].valid;
      for(const [name,sum] of Object.entries(s.metrics[metric].contributions)){sums.set(name,(sums.get(name)||0)+sum);all+=sum;}
    }
    return [...sums].map(([name,sum])=>({name,sum,mean:points?sum/points:null,share:all>0?sum/all:null})).sort((a,b)=>b.sum-a.sum);
  }
  /** Group summaries. Default order: mean of the metric highest first (월별·일별은 날짜순); 미기록 last.
      top = 합산농도: 평균이 높은 성분 3개 / OFP·SOA: 기여가 큰 성분 3개. */
  function group(summaries,key,metric='conc'){
    const map=new Map();
    for(const s of summaries){
      const label=labelOf(s,key);let g=map.get(label);
      if(!g){g={label,list:[],points:0,values:[],chem:{},dates:[]};map.set(label,g);}
      g.list.push(s);g.points+=s.pointCount;for(const v of s.metrics[metric].values)g.values.push(v);if(s.date)g.dates.push(s.date);
      for(const [name,a] of Object.entries(s.chem)){g.chem[name]??=acc();merge(g.chem[name],a);}
    }
    return [...map.values()].map(g=>{
      const dates=g.dates.sort(),d=describe(g.values);
      const top=metric==='conc'
        ?Object.entries(g.chem).map(([name,a])=>({name,mean:mean(a),max:a.max})).filter(c=>c.mean!==null).sort((a,b)=>b.mean-a.mean).slice(0,3)
        :contributionsOf(g.list,metric).filter(c=>c.sum>0).slice(0,3);
      return {label:g.label,files:g.list.length,days:new Set(dates).size,points:g.points,valid:d.n,mean:d.mean,sd:d.sd,median:d.median,p90:d.p90,max:d.max,top,from:dates[0]||null,to:dates.at(-1)||null};
    }).sort((a,b)=>(a.label===NONE)-(b.label===NONE)||(CHRONOLOGICAL.has(key)?String(a.label).localeCompare(String(b.label)):(b.mean??-1)-(a.mean??-1)));
  }
  /** Whole-selection figures for the summary cards. */
  function overall(summaries,metric='conc'){
    const values=[],dates=[];let points=0,peak=null;
    for(const s of summaries){
      points+=s.pointCount;if(s.date)dates.push(s.date);
      for(const v of s.metrics[metric].values){values.push(v);if(!peak||v>peak.value)peak={value:v,filename:s.filename};}
    }
    dates.sort();
    return {files:summaries.length,points,days:new Set(dates).size,...describe(values),maxFile:peak?.filename||null,from:dates[0]||null,to:dates.at(-1)||null};
  }
  /** 물질별 우선순위: 농도·오존·초미세먼지에서 차지하는 비율과 급성 참고농도 대비 최고농도를 한 줄에 모은다.
      facShare는 초미세먼지 비중을 다른 계수(FAC)로 다시 계산한 값이다. 두 계수의 순위가 같으면 우선순위를 더 믿을 수 있다.
      rate = 검출 지점 / 그 성분 열이 있는 파일의 지점 수. 같은 물질의 다른 표기(예: 1.3-/1,3-butadiene)는 한 줄로 합친다. */
  function components(summaries,metric='conc'){
    const map=new Map(),sums={conc:0,ofp:0,soa:0};
    for(const s of summaries){
      const info=new Map(s.mapping.map(row=>[row.chemical,row]));
      for(const [name,a] of Object.entries(s.chem)){
        const row=info.get(name),id=row?.key||name;
        let c=map.get(id);if(!c){c={name,key:row?.key||null,label:row?.name||name,info:row||null,files:0,points:0,a:acc(),part:{conc:0,ofp:0,soa:0}};map.set(id,c);}
        c.files++;c.points+=s.pointCount;merge(c.a,a);
        for(const m of ['conc','ofp','soa']){const v=s.metrics[m].contributions[name]||0;c.part[m]+=v;sums[m]+=v;}
      }
    }
    // 계수가 없는 성분은 비중 0%가 아니라 빈칸(계수 없음)이다.
    const share=(c,m)=>sums[m]>0&&(m==='conc'||c.info&&impact.perPpb(c.info,m)!==null)?c.part[m]/sums[m]:null;
    const byFac=c=>c.info?.status===impact.USED&&c.info.fac?c.a.sum*c.info.massFactor*c.info.fac.value:null,facSum=[...map.values()].reduce((sum,c)=>sum+(byFac(c)||0),0);
    const rows=[...map.values()].map(c=>{
      const massFactor=c.info?.massFactor??null,max=c.a.max,maxMass=max===null||massFactor===null?null:max*massFactor,rel=c.info?.rel??null;
      return {name:c.name,key:c.key,label:c.label,files:c.files,detected:c.a.n,rate:c.points?c.a.n/c.points:null,mean:mean(c.a),max,
        meanMass:c.a.n&&massFactor!==null?mean(c.a)*massFactor:null,maxMass,concShare:share(c,'conc'),ofpShare:share(c,'ofp'),soaShare:share(c,'soa'),facShare:facSum>0&&byFac(c)!==null?byFac(c)/facSum:null,
        mir:c.info?.mir||null,soap:c.info?.soap||null,rel,relRatio:rel!==null&&maxMass!==null?maxMass/rel:null,law:c.info?.law||[]};
    });
    const by={conc:'mean',ofp:'ofpShare',soa:'soaShare'}[metric];
    return rows.sort((a,b)=>(b[by]??-1)-(a[by]??-1)||a.name.localeCompare(b.name));
  }

  /* ---------- 반복 고농도 구간 ---------- */
  /** 비중이 큰 순으로 상위 count개와 그 합. field: concShare·ofpShare·soaShare·facShare. */
  function leaders(rows,field,count=3){
    const list=rows.filter(r=>r[field]>0).sort((a,b)=>b[field]-a[field]).slice(0,count);
    return {list,share:list.reduce((sum,r)=>sum+r[field],0)};
  }
  const METRE=111320; // 위도 1도의 길이(m)
  /** 위도·경도를 한 변 size(m)인 칸으로 나눈다. 칸 번호는 전국 공통이라 파일이 달라도 같은 자리는 같은 칸이다. */
  function cellOf(lat,lon,size){
    const dLat=size/METRE,row=Math.floor(lat/dLat),centerLat=(row+.5)*dLat,dLon=size/(METRE*Math.cos(centerLat*Math.PI/180)),col=Math.floor(lon/dLon);
    return {id:row+':'+col,lat:centerLat,lon:(col+.5)*dLon};
  }
  /** 칸의 남서·북동 모서리 [[lat,lon],[lat,lon]]. */
  function cellBounds({lat,lon},size){const dLat=size/METRE/2,dLon=dLat/Math.cos(lat*Math.PI/180);return [[lat-dLat,lon-dLon],[lat+dLat,lon+dLon]];}
  /** 가장 가까운 사업장 {name,distance(m)}; limit보다 멀면 null. facilities: [이름,위도,경도,…] 배열의 목록. */
  function nearest(facilities,lat,lon,limit=300){
    const kx=METRE*Math.cos(lat*Math.PI/180);let best=null,least=limit;
    for(const f of facilities){const dy=(f[1]-lat)*METRE;if(Math.abs(dy)>least)continue;const d=Math.hypot(dy,(f[2]-lon)*kx);if(d<=least){least=d;best=f;}}
    return best?{name:best[0],distance:least}:null;
  }
  /** P(X ≥ k), X ~ Binomial(n, p): 고농도일이 우연히 이만큼 겹칠 확률. */
  function binomialTail(n,k,p){
    let sum=0,c=1;
    for(let i=0;i<=n;i++){if(i>0)c=c*(n-i+1)/i;if(i>=k)sum+=c*p**i*(1-p)**(n-i);}
    return Math.min(1,sum);
  }
  /** 날짜가 다른 파일에서 되풀이해 높게 나온 구간. 하루 안에서는 구간 평균끼리 비교하므로 오래 머문 곳이나 그날의 배경농도에 끌려가지 않는다. */
  function hotspots(summaries,{metric='conc',size=200}={}){
    const cells=new Map(),days=new Set(),skipped=[];
    for(const s of summaries){
      const local=new Map();
      for(const p of s.track){
        if(p[metric]===null||!Number.isFinite(p.lat)||!Number.isFinite(p.lon))continue;
        const at=cellOf(p.lat,p.lon,size);let c=local.get(at.id);
        if(!c){c={...at,n:0,sum:0,max:0,top:new Map()};local.set(at.id,c);}
        c.n++;c.sum+=p[metric];c.max=Math.max(c.max,p[metric]);
        const top=p.top[metric];if(top)c.top.set(top,(c.top.get(top)||0)+1);
      }
      if(local.size<MIN_CELLS){skipped.push(s.filename);continue;}
      const threshold=percentile(ascending([...local.values()].map(c=>c.sum/c.n)),HOT_PERCENTILE),day=s.date||'파일 '+s.filename;
      days.add(day);
      for(const c of local.values()){
        let g=cells.get(c.id);if(!g){g={id:c.id,lat:c.lat,lon:c.lon,days:new Map(),max:0,top:new Map()};cells.set(c.id,g);}
        const value=c.sum/c.n,hot=value>0&&value>=threshold,seen=g.days.get(day)||{hot:false,values:[]};
        seen.hot=seen.hot||hot;seen.values.push(value);g.days.set(day,seen);g.max=Math.max(g.max,c.max);
        if(hot)for(const [name,n] of c.top)g.top.set(name,(g.top.get(name)||0)+n);
      }
    }
    const rows=[...cells.values()].map(g=>{
      const list=[...g.days.values()],n=list.length,k=list.filter(d=>d.hot).length,p=binomialTail(n,k,1-HOT_PERCENTILE/100);
      return {id:g.id,lat:g.lat,lon:g.lon,days:n,hotDays:k,ratio:k/n,chance:p,level:p<.01?'뚜렷':p<.05?'보통':'약함',mean:average(list.map(d=>average(d.values))),max:g.max,
        dates:[...g.days].filter(([,d])=>d.hot).map(([day])=>day).sort(),top:[...g.top].sort((a,b)=>b[1]-a[1])[0]?.[0]||null};
    });
    const repeated=rows.filter(r=>r.days>=2);
    return {size,days:days.size,cells:cells.size,repeatedCells:repeated.length,skipped,others:repeated.filter(r=>r.hotDays<2),rows:repeated.filter(r=>r.hotDays>=2).sort((a,b)=>a.chance-b.chance||b.ratio-a.ratio||b.mean-a.mean)};
  }

  /* ---------- 기준일 전·후 비교 ---------- */
  /** 표준정규분포에서 z보다 클 확률(z≥0, Abramowitz–Stegun 26.2.17). */
  function normalTail(z){const t=1/(1+.2316419*z);return Math.exp(-z*z/2)/Math.sqrt(2*Math.PI)*t*(.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));}
  /** 두 집단의 차이가 우연일 확률(Mann–Whitney, 양측). 동점은 평균 순위로 처리한다. 50일까지는 정확 계산, 그보다 많으면 정규 근사. */
  function rankSumTest(a,b){
    const n=a.length,m=b.length,N=n+m;if(!n||!m)return {p:null,smallest:null};
    const all=[...a.map(v=>({v,a:true})),...b.map(v=>({v,a:false}))].sort((x,y)=>x.v-y.v),ranks=[];let ties=0;
    for(let i=0;i<N;){let j=i;while(j+1<N&&all[j+1].v===all[i].v)j++;for(let k=i;k<=j;k++)ranks[k]=i+j+2;const t=j-i+1;ties+=t**3-t;i=j+1;} // 순위의 2배(정수)
    const observed=all.reduce((sum,x,i)=>sum+(x.a?ranks[i]:0),0);
    if(N>50){
      const sd=Math.sqrt(n*m/12*(N+1-ties/(N*(N-1)))),gap=Math.abs(observed-n*(N+1))/2;
      return {p:sd?Math.min(1,2*normalTail(Math.max(0,gap-.5)/sd)):1,smallest:0};
    }
    const ways=Array.from({length:n+1},()=>new Map());ways[0].set(0,1);
    for(const r of ranks)for(let k=n;k>=1;k--)for(const [sum,count] of ways[k-1])ways[k].set(sum+r,(ways[k].get(sum+r)||0)+count);
    let total=0,low=0,high=0;for(const [sum,count] of ways[n]){total+=count;if(sum<=observed)low+=count;if(sum>=observed)high+=count;}
    return {p:Math.min(1,2*Math.min(low,high)/total),smallest:Math.min(1,2/total)};
  }
  /** 하루를 자료 1개로 보고 기준일 전과 후를 비교한다(같은 날 지점끼리는 서로 닮아 있어 지점 수로 검정하면 차이가 부풀려진다). */
  function compare(summaries,{metric='conc',date}){
    const days=new Map(),undated=summaries.filter(s=>!s.date).length;
    for(const s of summaries){if(!s.date)continue;const d=days.get(s.date)||{date:s.date,list:[]};d.list.push(s);days.set(s.date,d);}
    const daily=[...days.values()].map(d=>({date:d.date,files:d.list.length,list:d.list,...describe(d.list.flatMap(s=>s.metrics[metric].values))})).filter(d=>d.n).sort((a,b)=>a.date.localeCompare(b.date));
    const before=daily.filter(d=>d.date<date),after=daily.filter(d=>d.date>=date);
    const change=(x,y)=>x>0&&y!==null?(y-x)/x:null;
    const row=field=>{
      const a=before.map(d=>d[field]),b=after.map(d=>d[field]),x=a.length?percentile(ascending(a),50):null,y=b.length?percentile(ascending(b),50):null,test=rankSumTest(a,b);
      const verdict=!a.length||!b.length?'비교 자료 없음':test.smallest>.05?'측정일이 적어 판단 보류':test.p<.05?(y<x?'뚜렷한 감소':y>x?'뚜렷한 증가':'차이 없음'):'우연일 수 있는 차이';
      return {before:x,after:y,change:change(x,y),p:test.p,verdict};
    };
    // 성분별: 하루 평균 농도(미검출은 0)를 날짜끼리 평균한다.
    const perDay=list=>{
      const sums=new Map();
      for(const d of list){
        const points=d.list.reduce((sum,s)=>sum+s.pointCount,0),day=new Map();
        for(const s of d.list)for(const row of s.mapping){if(!s.chem[row.chemical])continue;const id=row.key||row.chemical;day.set(id,{label:row.name||row.chemical,sum:(day.get(id)?.sum||0)+s.chem[row.chemical].sum});}
        for(const [id,v] of day){const t=sums.get(id)||{label:v.label,values:[]};t.values.push(points?v.sum/points:0);sums.set(id,t);}
      }
      return sums;
    };
    const x=perDay(before),y=perDay(after),species=[...x].filter(([id])=>y.has(id)).map(([id,v])=>{const a=average(v.values),b=average(y.get(id).values);return {key:id,label:v.label,before:a,after:b,change:change(a,b)};}).sort((a,b)=>Math.max(b.before,b.after)-Math.max(a.before,a.after));
    return {metric,date,undated,beforeDays:before.length,afterDays:after.length,median:row('median'),p90:row('p90'),species,daily:daily.map(({date:day,n,median,p90})=>({date:day,n,median,p90,after:day>=date}))};
  }

  /* ---------- CSV ---------- */
  const fixed=value=>value===null||value===undefined?'':(Math.round(value*10)/10).toFixed(1);
  const percent=value=>value===null||value===undefined?'':fixed(value*100);
  // 합산농도는 0.1 ppb까지, 값이 작은 생성잠재량은 소수 셋째 자리까지 적는다.
  /** 확률은 소수 넷째 자리까지. 그보다 작으면 0.0000 대신 지수로 적는다(예: 1.0e-10). */
  const odds=p=>p===null||p===undefined?'':p>0&&p<.0001?p.toExponential(1):p.toFixed(4);
  const digits=metric=>metric==='conc'?fixed:value=>value===null||value===undefined?'':String(+value.toFixed(3));
  const quote=value=>{const text=String(value??'');return /[",\r\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;};
  const lines=rows=>rows.map(line=>line.map(quote).join(',')).join('\r\n');
  /** CSV text (UTF-8 BOM added by the caller). */
  function csv(rows,keyLabel,metric='conc'){
    const {label,unit}=METRICS[metric],conc=metric==='conc',value=digits(metric);
    const out=[[keyLabel,'파일 수','측정일 수','측정 지점 수',`${label} 평균(${unit})`,'표준편차','중앙값','상위 10% 기준(90백분위)',`${label} 최고(${unit})`,'측정일 시작','측정일 끝',...[1,2,3].flatMap(i=>[`주요 성분 ${i}`,conc?`평균 ${i}(ppb)`:`기여 ${i}(%)`])]];
    for(const r of rows)out.push([r.label,r.files,r.days,r.points,value(r.mean),value(r.sd),value(r.median),value(r.p90),value(r.max),r.from||'',r.to||'',...[0,1,2].flatMap(i=>r.top[i]?[r.top[i].name,conc?fixed(r.top[i].mean):percent(r.top[i].share)]:['',''])]);
    return lines(out);
  }
  function componentsCsv(rows){
    return lines([['성분','한글명','평균(ppb)','최고(ppb)','평균(µg/m³)','최고(µg/m³)','농도 비중(%)','오존 생성 비중(%)','초미세먼지 생성 비중(%)','초미세먼지 생성 비중(% · 대조 계수 FAC)','MIR(g O₃/g VOC)','SOAP(톨루엔=100)','급성 참고농도(µg/m³ · 1시간)','최고농도 ÷ 참고농도(%)','법정 분류','검출 지점 수','검출률(%)','파일 수'],
      ...rows.map(c=>[c.name,c.label,fixed(c.mean),fixed(c.max),fixed(c.meanMass),fixed(c.maxMass),percent(c.concShare),percent(c.ofpShare),percent(c.soaShare),percent(c.facShare),c.mir?+c.mir.value.toFixed(3):'',c.soap?+c.soap.value.toFixed(1):'',c.rel??'',percent(c.relRatio),c.law.map(l=>l.label).join(' / '),c.detected,percent(c.rate),c.files])]);
  }
  function hotspotsCsv(result,metric='conc'){
    const {label,unit}=METRICS[metric],value=digits(metric);
    return lines([['순위','위도 WGS84','경도 WGS84','구간 크기(m)','측정일 수','고농도일 수','고농도일 비율(%)','우연일 확률','반복성',`${label} 평균(${unit})`,`${label} 최고(${unit})`,'주요 성분','고농도 날짜','가까운 사업장','사업장까지 거리(m)'],
      ...result.rows.map((r,i)=>[i+1,r.lat.toFixed(6),r.lon.toFixed(6),result.size,r.days,r.hotDays,percent(r.ratio),odds(r.chance),r.level,value(r.mean),value(r.max),r.topLabel||r.top||'',r.dates.join(' / '),r.near?.name||'',r.near?Math.round(r.near.distance):''])]);
  }
  function compareCsv(result){
    const {label,unit}=METRICS[result.metric],value=digits(result.metric),change=v=>v===null?'':percent(v);
    return lines([['기준일',result.date],['전 측정일 수',result.beforeDays],['후 측정일 수',result.afterDays],[],
      ['항목','기준일 전','기준일 후','변화(%)','우연일 확률 p','판정'],
      [`${label} 일 중앙값(${unit})`,value(result.median.before),value(result.median.after),change(result.median.change),odds(result.median.p),result.median.verdict],
      [`${label} 일 상위 10% 기준(${unit})`,value(result.p90.before),value(result.p90.after),change(result.p90.change),odds(result.p90.p),result.p90.verdict],
      ...result.species.map(s=>[`${s.label} 일평균(ppb)`,fixed(s.before),fixed(s.after),change(s.change),'','']),[],
      ['측정일','구분','측정 지점 수',`일 중앙값(${unit})`,`일 상위 10% 기준(${unit})`],...result.daily.map(d=>[d.date,d.after?'후':'전',d.n,value(d.median),value(d.p90)])]);
  }
  return {KEYS,NONE,METRICS,HOT_PERCENTILE,MIN_CELLS,summarizeFile,group,overall,components,leaders,contributionsOf,hotspots,cellBounds,nearest,compare,rankSumTest,normalTail,binomialTail,cellOf,describe,percentile,csv,componentsCsv,hotspotsCsv,compareCsv,fixed};
});
