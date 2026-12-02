/* Cumulative result-report row (실적 양식1_이동차(SIFT-MS), 24종).
   One measurement file → one row: 기관 정보 + 24 성분·합산농도 평균(ppb) + 같은 25열 표준편차.
   Values ≤ 0, blanks and non-numeric values are treated as empty before statistics. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MamoResultSheet=api;})(typeof globalThis!=='undefined'?globalThis:this,()=>{
  'use strict';
  // Column order and header text follow 양식1_이동차(SIFT-MS) O6:AL6 (24종). acetone·acetonitrile·butanal are not form columns.
  // Each column lists alias groups; a combined column sums one value from every group present.
  const SPECIES=[
    ['1.3-butadiene',[['1.3-butadiene','1,3-butadiene','butadiene']]],
    ['aniline',[['aniline']]],
    ['styrene',[['styrene']]],
    ['trichloroethylene',[['trichloroethylene','trichloroethene']]],
    ['acetaldehyde',[['acetaldehyde']]],
    ['carbon tetrachloride',[['carbon tetrachloride','tetrachloromethane','ccl4']]],
    ['hexane',[['hexane','n-hexane']]],
    ['methanol',[['methanol']]],
    ['butanone',[['butanone','2-butanone','methyl ethyl ketone','mek']]],
    ['tetrachloroethylene',[['tetrachloroethylene','tetrachloroethene','perchloroethylene']]],
    ['vinyl acetate',[['vinyl acetate']]],
    ['methyl tert-butyl ether',[['methyl tert-butyl ether','methyl tert butyl ether','mtbe']]],
    ['formaldehyde',[['formaldehyde']]],
    ['acrylonitrile',[['acrylonitrile']]],
    ['benzene',[['benzene']]],
    ['toluene',[['toluene']]],
    ['xylenes + ethylbenzene',[['xylenes','xylene','m,p-xylene','m-xylene','p-xylene','o-xylene','mp-xylene'],['ethylbenzene','ethyl benzene']]],
    ['1.2-dichloroethane + vinyl chloride',[['1.2-dichloroethane','1,2-dichloroethane','dichloroethane'],['vinyl chloride','chloroethene']]],
    ['2-propanol',[['2-propanol','isopropanol','isopropyl alcohol','ipa']]],
    ['acrolein',[['acrolein']]],
    ['chloroform + dichloromethane',[['chloroform','trichloromethane'],['dichloromethane','methylene chloride']]],
    // The instrument reports "dimethyl disulfide" (same nominal mass as phenol); the form names the column with both.
    ['dimethyl disulfide + phenol',[['dimethyl disulfide','dmds','phenol']]],
    ['naphthalene',[['naphthalene']]],
    ['ethylene oxide',[['ethylene oxide']]]
  ];
  const INFO_HEADERS=['기관 번호','주차','측정일자','점검기관','담당자','시도','시군구','측정지점(대분류)','측정지점(소분류)','측정지점(사업장)','주요업종','사업장 수','비고','중복 계산'];
  // After the 24 species: 합산농도 = the TXT total (sum of every ppb column of the point, the same as the TXT 합산농도 column).
  const TOTAL_MEAN='합산농도 (ppb)',TOTAL_SD='합산농도';
  const HEADERS=[...INFO_HEADERS,...SPECIES.map(s=>s[0]),TOTAL_MEAN,...SPECIES.map(s=>s[0]),TOTAL_SD];
  const VALUE_COLUMNS=SPECIES.length+1;
  // 기관 번호/점검기관 from the 양식 (K1:T2).
  const OFFICES=[[1,'과학원','국립환경과학원'],[2,'수도권청','수도권대기환경청'],[3,'한강청','한강유역환경청'],[4,'금강청','금강유역환경청'],[5,'낙동강청','낙동강유역환경청'],[6,'영산강청','영산강유역환경청'],[7,'원주청','원주지방환경청'],[8,'대구청','대구지방환경청'],[9,'전북청','전북지방환경청']];
  function office(department){const hit=OFFICES.find(o=>o[2]===String(department||'').trim());return hit?{number:hit[0],short:hit[1]}:{number:null,short:String(department||'').trim()};}

  const key=text=>String(text??'').toLowerCase().replace(/\(\s*ppb\s*\)|\[\s*ppb\s*\]|ppb$/g,'').replace(/[^a-z0-9+]/g,'');
  const aliasIndex=new Map();
  SPECIES.forEach(([,groups],column)=>groups.forEach((aliases,group)=>aliases.forEach(alias=>aliasIndex.set(key(alias),{column,group}))));
  function resolve(name){
    const parts=String(name??'').split('+').map(key).filter(Boolean);
    if(!parts.length)return null;
    const hits=parts.map(part=>aliasIndex.get(part));
    if(hits.some(hit=>!hit)||new Set(hits.map(hit=>hit.column)).size!==1)return null;
    return {column:hits[0].column,groups:[...new Set(hits.map(hit=>hit.group))].sort()};
  }
  /** Match parsed chemical names to the form columns. */
  function mapChemicals(chemicals){
    const columns=SPECIES.map(([header,groups])=>({header,groupCount:groups.length,sources:[],covered:new Set()}));
    const unmatched=[];
    for(const chemical of new Set(chemicals)){
      const hit=resolve(chemical);
      if(!hit){unmatched.push(chemical);continue;}
      const column=columns[hit.column];column.sources.push({chemical,groups:hit.groups});hit.groups.forEach(g=>column.covered.add(g));
    }
    return {columns:columns.map(c=>({header:c.header,sources:c.sources,complete:c.sources.length>0&&c.covered.size===c.groupCount,partial:c.sources.length>0&&c.covered.size<c.groupCount})),unmatched:unmatched.filter(name=>!isTotal(name))};
  }
  const isTotal=name=>/tvoc|total|합산|합계/i.test(String(name??''));
  const positive=value=>{const n=typeof value==='number'?value:parseFloat(value);return Number.isFinite(n)&&n>0?n:null;};
  /** Per-point value: only positive values are kept; a combined column sums its positive parts. */
  function pointValue(point,sources){
    let sum=null;
    for(const {chemical} of sources){const v=positive(point?.chem?.[chemical]);if(v!==null)sum=(sum??0)+v;}
    return sum;
  }
  /** Per-point 합산농도: a total column if the file has one, otherwise the raw sum of all ppb columns (as the TXT does). */
  function pointTotal(point,chemicals){
    const totals=chemicals.filter(isTotal);
    if(totals.length)return positive(point?.chem?.[totals[0]]);
    let sum=null;for(const chemical of chemicals){const v=point?.chem?.[chemical],n=typeof v==='number'?v:parseFloat(v);if(Number.isFinite(n))sum=(sum??0)+n;}
    return sum!==null&&sum>0?sum:null;
  }
  function statistics(values){
    let n=0,mean=0,m2=0;
    for(const value of values){if(value===null)continue;n++;const d=value-mean;mean+=d/n;m2+=d*(value-mean);}
    return {n,mean:n?mean:null,sd:n>1?Math.sqrt(Math.max(0,m2/(n-1))):null};
  }
  function parseDate(text){
    const m=String(text||'').match(/(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/)||String(text||'').match(/(\d{4})(\d{2})(\d{2})/);
    if(!m)return null;const [y,mo,d]=[+m[1],+m[2],+m[3]];
    if(mo<1||mo>12||d<1||d>31)return null;
    return `${y}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  }
  const text=value=>String(value??'').trim();
  const intOrText=value=>{const t=text(value);return /^\d+$/.test(t)?Number(t):t;};
  /** Build the row model. fields: week, date, department, manager (or staff[]), sido, sigungu, category, complex, site, industry, facilityCount, vehicle. */
  function buildRow({points,chemicals,fields}){
    const mapping=mapChemicals(chemicals),info=office(fields.department);
    const stats=mapping.columns.map(column=>column.sources.length?{...statistics(points.map(point=>pointValue(point,column.sources))),header:column.header,partial:column.partial}:{n:0,mean:null,sd:null,header:column.header,partial:false,missing:true});
    const unique=[...new Set(chemicals)];
    stats.push(unique.length?{...statistics(points.map(point=>pointTotal(point,unique))),header:TOTAL_MEAN,partial:false}:{n:0,mean:null,sd:null,header:TOTAL_MEAN,partial:false,missing:true});
    const staff=fields.manager!==undefined?text(fields.manager):(fields.staff||[]).map(s=>text(s.name)).filter(Boolean).join(', ');
    const info14=[info.number,intOrText(fields.week),parseDate(fields.date),info.short,staff,text(fields.sido),text(fields.sigungu),text(fields.category),text(fields.complex),text(fields.site),text(fields.industry),intOrText(fields.facilityCount),text(fields.vehicle),null];
    return {info:info14,means:stats.map(s=>round(s.mean)),sds:stats.map(s=>round(s.sd)),stats,mapping,pointCount:points.length};
  }
  // 평균·표준편차는 전체 정밀도로 계산한 뒤 출력할 때만 소수 첫째 자리로 반올림(사사오입, 예: 1.45 → 1.5).
  const DECIMALS=1;
  /** Half-up decimal rounding on the decimal representation, avoiding binary artefacts (1.45 → 1.5, not 1.4). */
  function round(value){
    if(value===null||value===undefined||!Number.isFinite(value))return null;
    const sign=value<0?-1:1,shifted=Math.round(Number(Math.abs(value)+'e'+DECIMALS));
    return sign*Number(shifted+'e-'+DECIMALS);
  }
  function duplicateFormula(row){return `IF(ISBLANK(M${row}), "값없음", IF(COUNTIFS(A$7:A${row}, A${row}, C$7:C${row}, C${row}, M$7:M${row}, M${row})=1, 1, 0))`;}
  const numberText=value=>value===null||value===undefined||value===''?'':String(value);
  const roundCell=value=>typeof value==='number'?round(value):value;
  /** Tab-separated row for pasting into the 누적 양식 (column N left empty; fill its formula down in the master sheet). */
  function tsv(model){
    const cells=[...model.info.map((v,i)=>i===13?'':numberText(v)),...model.means.map(v=>numberText(roundCell(v))),...model.sds.map(v=>numberText(roundCell(v)))];
    return cells.map(c=>String(c).replace(/[\t\r\n]+/g,' ')).join('\t');
  }
  /** SheetJS workbook in the 양식 layout: guide rows 1–5, header row 6, data from row 7 (each with the 중복 계산 formula). */
  function workbook(XLSX,models){
    const list=Array.isArray(models)?models:[models];
    const aoa=Array.from({length:6},()=>[]);
    aoa[0][0]='※ 자료는 누적 작성 ';aoa[1][0]='※ 튀는 데이터 확인 (제외 or 포함)';aoa[2][0]='※ ① 맵핑프로그램 데이터 추출 → ②음수, 0값은 빈칸으로 처리 후 평균, 표준편차 입력';
    aoa[0][10]='기관 번호';aoa[1][10]='점검기관';OFFICES.forEach(([n,s],i)=>{aoa[0][11+i]=n;aoa[1][11+i]=s;});
    aoa[4][1]='숫자만 작성';aoa[4][4]='연구사,연구원 입력';aoa[4][7]='산단대분류';aoa[4][8]='산단명';aoa[4][12]='이동차 구분하여 작성(빈칸X)';aoa[4][13]='수식으로 자동 계산';aoa[3][14]=SPECIES.length+'종';aoa[4][14]='평균(ppb)';aoa[4][14+VALUE_COLUMNS]='표준편차';
    aoa[5]=HEADERS.slice();
    for(const model of list)aoa.push([...model.info,...model.means.map(roundCell),...model.sds.map(roundCell)].map(v=>v===null?undefined:v));
    const ws=XLSX.utils.aoa_to_sheet(aoa,{cellDates:false});
    list.forEach((model,i)=>{
      const r=7+i,date=model.info[2];
      if(date){const [y,m,d]=date.split('-').map(Number);ws['C'+r]={t:'n',v:(Date.UTC(y,m-1,d)-Date.UTC(1899,11,30))/86400000,z:'yyyy-mm-dd'};}
      ws['N'+r]={t:'n',f:duplicateFormula(r)};
      for(let c=14;c<HEADERS.length;c++){const ref=XLSX.utils.encode_cell({r:r-1,c});if(ws[ref]&&ws[ref].t==='n')ws[ref].z='0.0';}
    });
    ws['!ref']=XLSX.utils.encode_range({s:{r:0,c:0},e:{r:Math.max(6,5+list.length),c:HEADERS.length-1}});
    ws['!cols']=HEADERS.map((_,i)=>({wch:i<14?[8,6,12,10,16,8,10,14,18,16,12,8,12,10][i]:14}));
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,SHEET_NAME);
    return wb;
  }
  /** Validate a stored/submitted row: {info[14], means[n], sds[n]} with plain values only. */
  function validRow(row){
    const n=VALUE_COLUMNS,cell=v=>v===null||(typeof v==='number'&&Number.isFinite(v))||(typeof v==='string'&&v.length<=200);
    const num=v=>v===null||(typeof v==='number'&&Number.isFinite(v));
    return Boolean(row&&Array.isArray(row.info)&&row.info.length===14&&row.info.every(cell)&&Array.isArray(row.means)&&row.means.length===n&&row.means.every(num)&&Array.isArray(row.sds)&&row.sds.length===n&&row.sds.every(num)&&(row.info[2]===null||/^\d{4}-\d{2}-\d{2}$/.test(row.info[2])));
  }
  /** One-line summary of the chemical matching for the UI. */
  function mappingSummary(model){
    const matched=model.stats.filter(s=>!s.missing&&s.header!==TOTAL_MEAN),empty=model.stats.filter(s=>s.missing).map(s=>s.header),partial=model.stats.filter(s=>s.partial).map(s=>s.header);
    return {matched:matched.length,empty,partial,unmatched:model.mapping.unmatched};
  }
  // Bump when the column set changes so stored rows of an older form are not mixed into a newer export.
  const FORM_VERSION='sift24-v1';
  const SHEET_NAME='양식1_이동차(SIFT-MS)';
  return {round,DECIMALS,FORM_VERSION,validRow,SPECIES,HEADERS,VALUE_COLUMNS,TOTAL_MEAN,pointTotal,OFFICES,office,mapChemicals,pointValue,statistics,parseDate,buildRow,tsv,workbook,mappingSummary,duplicateFormula};
});
