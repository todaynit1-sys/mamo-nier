/* 측정 파일명(예: "261202_김포 일반 상마")과 측정 좌표로 실적 양식 칸의 초안을 만든다.
   시도·시군구는 앱에 내장된 사업장 주소의 첫 단어(시·군·구)에서 찾고, 같은 이름이 여러 곳이면 측정 좌표에 가까운 쪽을 고른다.
   결과는 초안일 뿐이며 화면에서 사용자가 확인·수정한다. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MamoNameDraft=api;})(typeof globalThis!=='undefined'?globalThis:this,()=>{
  'use strict';
  const SIDO={부산:'부산광역시',대구:'대구광역시',인천:'인천광역시',대전:'대전광역시',울산:'울산광역시',경기:'경기도',강원:'강원특별자치도',충북:'충청북도',충남:'충청남도',전북:'전북특별자치도',경북:'경상북도',세종:'세종특별자치시',경남:'경상남도',제주:'제주특별자치도'};
  const GWANGJU_GU=new Set(['동구','서구','남구','북구','광산구']);
  const CATEGORY=/^(국가|일반|농공|도시첨단)(산단|산업단지)?$/;
  function sidoOf(regionKey,sigungu){
    if(regionKey==='광주전남')return GWANGJU_GU.has(sigungu)?'광주광역시':'전라남도';
    return SIDO[regionKey]||regionKey;
  }
  /** "261202_김포 일반 상마.txt" → {date:'2026-12-02', region:'김포', category:'일반', complex:'상마'} */
  function parseFilename(filename){
    let stem=String(filename||'').replace(/\.[^.]+$/,'').trim();
    let date=null;
    const m=stem.match(/^(\d{8}|\d{6})(?=[_\s-]|$)/);
    if(m){
      const d=m[1],y=d.length===8?+d.slice(0,4):2000+ +d.slice(0,2),mo=+d.slice(-4,-2),day=+d.slice(-2);
      if(mo>=1&&mo<=12&&day>=1&&day<=31)date=`${y}-${String(mo).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
      stem=stem.slice(m[1].length);
    }
    const tokens=stem.split(/[_\s]+/).map(t=>t.trim()).filter(Boolean);
    let category='';const rest=[];
    for(const t of tokens){const c=t.match(CATEGORY);if(c&&!category)category=c[1];else rest.push(t);}
    const region=rest.length>=2?rest[0]:'';
    const complex=rest.length>=2?rest.slice(1).join(' '):(rest[0]||'');
    return {date,region,category,complex};
  }
  /** Index of 시군구 → places (sido, sigungu, coordinates of facilities) from the embedded facility data {region:[[name,lat,lon,kind,industry,address],...]}. */
  function buildIndex(facData){
    const index=new Map();
    for(const [regionKey,rows] of Object.entries(facData||{})){
      for(const row of rows||[]){
        const sigungu=String(row?.[5]||'').trim().split(/\s+/)[0]||'';
        if(!/[시군구]$/.test(sigungu))continue;
        const key=sidoOf(regionKey,sigungu)+' '+sigungu;
        let entry=index.get(key);
        if(!entry){entry={sido:sidoOf(regionKey,sigungu),sigungu,lat:0,lon:0,n:0};index.set(key,entry);}
        if(Number.isFinite(row[1])&&Number.isFinite(row[2])){entry.lat+=row[1];entry.lon+=row[2];entry.n++;}
      }
    }
    return [...index.values()].map(e=>({sido:e.sido,sigungu:e.sigungu,lat:e.n?e.lat/e.n:null,lon:e.n?e.lon/e.n:null}));
  }
  const distance=(a,b)=>Math.hypot((a.lat-b.lat)*111.32,(a.lon-b.lon)*111.32*Math.cos(a.lat*Math.PI/180));
  /** Find 시도·시군구 for a region word (e.g. "김포" → 경기도 김포시). Ambiguous names use the measurement centroid. */
  function locate(index,region,centroid){
    const word=String(region||'').trim();
    let candidates=[];
    if(word){
      const base=word.replace(/(특별자치시|특별자치도|광역시|특별시|시|군|구)$/,'');
      candidates=index.filter(e=>e.sigungu===word||e.sigungu===base+'시'||e.sigungu===base+'군'||e.sigungu===base+'구');
    }
    const hasCentroid=centroid&&Number.isFinite(centroid.lat)&&Number.isFinite(centroid.lon)&&(centroid.lat!==0||centroid.lon!==0);
    if(candidates.length===1)return {...candidates[0],source:'filename'};
    const pool=candidates.length?candidates:(hasCentroid?index:[]);
    if(!pool.length||!hasCentroid)return null;
    const best=pool.filter(e=>e.lat!==null).sort((a,b)=>distance(centroid,a)-distance(centroid,b))[0];
    if(!best)return null;
    // Accept the nearest 시군구 only when the route is reasonably close to it (never a far-away namesake).
    if(distance(centroid,best)>(candidates.length?40:25))return null;
    return {...best,source:candidates.length?'filename+coordinates':'coordinates'};
  }
  function centroidOf(points){
    let lat=0,lon=0,n=0;
    for(const p of points||[])if(Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&(p.lat!==0||p.lon!==0)){lat+=p.lat;lon+=p.lon;n++;}
    return n?{lat:lat/n,lon:lon/n}:null;
  }
  /** Draft values for the result form. */
  function draft({filename,points,index}){
    const parsed=parseFilename(filename),place=index?locate(index,parsed.region,centroidOf(points)):null;
    return {date:parsed.date,category:parsed.category,complex:parsed.complex,sido:place?.sido||'',sigungu:place?.sigungu||'',placeSource:place?.source||null,region:parsed.region};
  }
  return {parseFilename,buildIndex,locate,centroidOf,draft,sidoOf};
});
