/* 보관된 측정 파일 여러 개의 통계: 파일마다 요약(합산농도·성분별)을 만들고 산단·지역·월 단위로 묶는다.
   묶음 평균은 지점 수 가중 평균(모든 측정 지점을 한데 모은 평균)이다. 0·음수·빈값은 실적 양식과 같이 제외한다. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./result-sheet.js'),require('./name-draft.js'));
  else root.MamoArchiveStats=factory(root.MamoResultSheet,root.MamoNameDraft);
})(typeof globalThis!=='undefined'?globalThis:this,(sheet,nameDraft)=>{
  'use strict';
  const NONE='미기록';
  const KEYS=[['complex','산단별'],['sigungu','시군구별'],['sido','시도별'],['category','산단 구분별'],['month','월별'],['file','파일별']];
  const isTotal=name=>/tvoc|total|합산|합계/i.test(String(name??''));
  const positive=value=>{const n=typeof value==='number'?value:parseFloat(value);return Number.isFinite(n)&&n>0?n:null;};
  const acc=()=>({n:0,sum:0,max:null});
  function add(a,value){if(value===null)return;a.n++;a.sum+=value;if(a.max===null||value>a.max)a.max=value;}
  function merge(a,b){a.n+=b.n;a.sum+=b.sum;if(b.max!==null&&(a.max===null||b.max>a.max))a.max=b.max;}
  const mean=a=>a.n?a.sum/a.n:null;
  /** One stored file → summary. index: MamoNameDraft.buildIndex(...) or null. */
  function summarizeFile({id,filename,points,chemicals,index}){
    const d=nameDraft.draft({filename,points,index}),total=acc(),chem={};
    const names=(chemicals||[]).filter(name=>!isTotal(name));
    for(const name of names)chem[name]=acc();
    for(const point of points||[]){
      // 실적 양식과 같은 합산농도; 성분 열이 없는 파일은 파서가 읽은 TVOC 값을 쓴다.
      add(total,sheet.pointTotal(point,chemicals||[])??positive(point?.tvoc));
      for(const name of names)add(chem[name],positive(point?.chem?.[name]));
    }
    return {id:id??null,filename,date:d.date||null,month:d.date?d.date.slice(0,7):null,complex:d.complex||'',category:d.category||'',sido:d.sido||'',sigungu:d.sigungu||'',pointCount:(points||[]).length,total,chem};
  }
  function labelOf(summary,key){
    if(key==='file')return summary.filename;
    if(key==='sigungu')return summary.sigungu?`${summary.sido} ${summary.sigungu}`.trim():NONE;
    return summary[key]||NONE;
  }
  /** Group summaries. Rows are sorted by mean 합산농도 (highest first); 미기록 last. top = 3 components with the highest mean. */
  function group(summaries,key){
    const map=new Map();
    for(const s of summaries){
      const label=labelOf(s,key);let g=map.get(label);
      if(!g){g={label,files:0,points:0,total:acc(),chem:{},dates:[]};map.set(label,g);}
      g.files++;g.points+=s.pointCount;merge(g.total,s.total);if(s.date)g.dates.push(s.date);
      for(const [name,a] of Object.entries(s.chem)){g.chem[name]??=acc();merge(g.chem[name],a);}
    }
    return [...map.values()].map(g=>{
      const dates=g.dates.sort();
      const top=Object.entries(g.chem).map(([name,a])=>({name,mean:mean(a),max:a.max})).filter(c=>c.mean!==null).sort((a,b)=>b.mean-a.mean).slice(0,3);
      return {label:g.label,files:g.files,points:g.points,valid:g.total.n,mean:mean(g.total),max:g.total.max,top,from:dates[0]||null,to:dates.at(-1)||null};
    }).sort((a,b)=>(a.label===NONE)-(b.label===NONE)||(key==='month'?String(a.label).localeCompare(String(b.label)):(b.mean??-1)-(a.mean??-1)));
  }
  const fixed=value=>value===null||value===undefined?'':(Math.round(value*10)/10).toFixed(1);
  const quote=value=>{const text=String(value??'');return /[",\r\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;};
  /** CSV text (UTF-8 BOM added by the caller). */
  function csv(rows,keyLabel){
    const lines=[[keyLabel,'파일 수','측정 지점 수','합산농도 평균(ppb)','합산농도 최고(ppb)','측정일 시작','측정일 끝','주요 성분 1','평균 1','주요 성분 2','평균 2','주요 성분 3','평균 3']];
    for(const r of rows)lines.push([r.label,r.files,r.points,fixed(r.mean),fixed(r.max),r.from||'',r.to||'',...[0,1,2].flatMap(i=>r.top[i]?[r.top[i].name,fixed(r.top[i].mean)]:['',''])]);
    return lines.map(line=>line.map(quote).join(',')).join('\r\n');
  }
  return {KEYS,NONE,summarizeFile,group,csv,fixed};
});
