/* 보관된 측정 파일 여러 개의 통계: 파일마다 요약(합산농도·성분별)을 만들고 산단·지역·날짜 단위로 묶는다.
   묶음 통계는 묶음 안 모든 측정 지점을 한데 모아 계산한다(지점 수 가중). 0·음수·빈값은 실적 양식과 같이 제외한다. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./result-sheet.js'),require('./name-draft.js'));
  else root.MamoArchiveStats=factory(root.MamoResultSheet,root.MamoNameDraft);
})(typeof globalThis!=='undefined'?globalThis:this,(sheet,nameDraft)=>{
  'use strict';
  const NONE='미기록';
  const KEYS=[['complex','산단별'],['sigungu','시군구별'],['sido','시도별'],['category','산단 구분별'],['month','월별'],['date','일별'],['file','파일별']];
  const CHRONOLOGICAL=new Set(['month','date']);
  const isTotal=name=>/tvoc|total|합산|합계/i.test(String(name??''));
  const positive=value=>{const n=typeof value==='number'?value:parseFloat(value);return Number.isFinite(n)&&n>0?n:null;};
  const acc=()=>({n:0,sum:0,max:null});
  function add(a,value){if(value===null)return;a.n++;a.sum+=value;if(a.max===null||value>a.max)a.max=value;}
  function merge(a,b){a.n+=b.n;a.sum+=b.sum;if(b.max!==null&&(a.max===null||b.max>a.max))a.max=b.max;}
  const mean=a=>a.n?a.sum/a.n:null;
  /** Percentile (0–100) of an ascending array, linear interpolation. */
  function percentile(sorted,p){
    if(!sorted.length)return null;
    const at=(sorted.length-1)*p/100,low=Math.floor(at),high=Math.ceil(at);
    return sorted[low]+(sorted[high]-sorted[low])*(at-low);
  }
  /** mean, sample standard deviation, median, 90th percentile and max of a list of values. */
  function describe(values){
    const sorted=values.slice().sort((a,b)=>a-b),n=sorted.length;
    if(!n)return {n:0,mean:null,sd:null,median:null,p90:null,max:null};
    let m=0,m2=0,i=0;for(const v of sorted){i++;const d=v-m;m+=d/i;m2+=d*(v-m);}
    return {n,mean:m,sd:n>1?Math.sqrt(Math.max(0,m2/(n-1))):null,median:percentile(sorted,50),p90:percentile(sorted,90),max:sorted[n-1]};
  }
  /** One stored file → summary. index: MamoNameDraft.buildIndex(...) or null. */
  function summarizeFile({id,filename,points,chemicals,index}){
    const d=nameDraft.draft({filename,points,index}),total=acc(),chem={},values=[];
    const names=(chemicals||[]).filter(name=>!isTotal(name));
    for(const name of names)chem[name]=acc();
    for(const point of points||[]){
      // 실적 양식과 같은 합산농도; 성분 열이 없는 파일은 파서가 읽은 TVOC 값을 쓴다.
      const value=sheet.pointTotal(point,chemicals||[])??positive(point?.tvoc);
      add(total,value);if(value!==null)values.push(value);
      for(const name of names)add(chem[name],positive(point?.chem?.[name]));
    }
    return {id:id??null,filename,date:d.date||null,month:d.date?d.date.slice(0,7):null,complex:d.complex||'',category:d.category||'',sido:d.sido||'',sigungu:d.sigungu||'',pointCount:(points||[]).length,total,values,chem};
  }
  function labelOf(summary,key){
    if(key==='file')return summary.filename;
    if(key==='sigungu')return summary.sigungu?`${summary.sido} ${summary.sigungu}`.trim():NONE;
    return summary[key]||NONE;
  }
  /** Group summaries. Default order: mean 합산농도 highest first (월별·일별은 날짜순); 미기록 last. top = 3 components with the highest mean. */
  function group(summaries,key){
    const map=new Map();
    for(const s of summaries){
      const label=labelOf(s,key);let g=map.get(label);
      if(!g){g={label,files:0,points:0,values:[],chem:{},dates:[]};map.set(label,g);}
      g.files++;g.points+=s.pointCount;for(const v of s.values||[])g.values.push(v);if(s.date)g.dates.push(s.date);
      for(const [name,a] of Object.entries(s.chem)){g.chem[name]??=acc();merge(g.chem[name],a);}
    }
    return [...map.values()].map(g=>{
      const dates=g.dates.sort(),d=describe(g.values);
      const top=Object.entries(g.chem).map(([name,a])=>({name,mean:mean(a),max:a.max})).filter(c=>c.mean!==null).sort((a,b)=>b.mean-a.mean).slice(0,3);
      return {label:g.label,files:g.files,points:g.points,valid:d.n,mean:d.mean,sd:d.sd,median:d.median,p90:d.p90,max:d.max,top,from:dates[0]||null,to:dates.at(-1)||null};
    }).sort((a,b)=>(a.label===NONE)-(b.label===NONE)||(CHRONOLOGICAL.has(key)?String(a.label).localeCompare(String(b.label)):(b.mean??-1)-(a.mean??-1)));
  }
  /** Whole-selection figures for the summary cards. */
  function overall(summaries){
    const values=[],dates=[];let points=0,peak=null;
    for(const s of summaries){
      points+=s.pointCount;for(const v of s.values||[])values.push(v);if(s.date)dates.push(s.date);
      if(s.total.max!==null&&(!peak||s.total.max>peak.value))peak={value:s.total.max,filename:s.filename};
    }
    dates.sort();
    return {files:summaries.length,points,...describe(values),maxFile:peak?.filename||null,from:dates[0]||null,to:dates.at(-1)||null};
  }
  /** Per-component statistics over every selected file, highest mean first. rate = 검출 지점 / 그 성분 열이 있는 파일의 지점 수. */
  function components(summaries){
    const map=new Map();
    for(const s of summaries)for(const [name,a] of Object.entries(s.chem)){
      let c=map.get(name);if(!c){c={name,files:0,points:0,a:acc()};map.set(name,c);}
      c.files++;c.points+=s.pointCount;merge(c.a,a);
    }
    return [...map.values()].map(c=>({name:c.name,files:c.files,detected:c.a.n,rate:c.points?c.a.n/c.points:null,mean:mean(c.a),max:c.a.max}))
      .sort((a,b)=>(b.mean??-1)-(a.mean??-1)||a.name.localeCompare(b.name));
  }
  const fixed=value=>value===null||value===undefined?'':(Math.round(value*10)/10).toFixed(1);
  const quote=value=>{const text=String(value??'');return /[",\r\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;};
  const lines=rows=>rows.map(line=>line.map(quote).join(',')).join('\r\n');
  /** CSV text (UTF-8 BOM added by the caller). */
  function csv(rows,keyLabel){
    const out=[[keyLabel,'파일 수','측정 지점 수','합산농도 평균(ppb)','표준편차','중앙값','상위 10% 기준(90백분위)','합산농도 최고(ppb)','측정일 시작','측정일 끝','주요 성분 1','평균 1','주요 성분 2','평균 2','주요 성분 3','평균 3']];
    for(const r of rows)out.push([r.label,r.files,r.points,fixed(r.mean),fixed(r.sd),fixed(r.median),fixed(r.p90),fixed(r.max),r.from||'',r.to||'',...[0,1,2].flatMap(i=>r.top[i]?[r.top[i].name,fixed(r.top[i].mean)]:['',''])]);
    return lines(out);
  }
  function componentsCsv(rows){
    return lines([['성분','평균(ppb)','최고(ppb)','검출 지점 수','검출률(%)','파일 수'],...rows.map(c=>[c.name,fixed(c.mean),fixed(c.max),c.detected,c.rate===null?'':fixed(c.rate*100),c.files])]);
  }
  return {KEYS,NONE,summarizeFile,group,overall,components,describe,percentile,csv,componentsCsv,fixed};
});
