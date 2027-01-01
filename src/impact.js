/* 성분별 농도(ppb)로 오존 생성잠재량(OFP)과 초미세먼지 생성잠재량(SOA)을 계산한다.
   농도(µg/m³) = ppb × 분자량 ÷ 22.4,  OFP(µg O₃/m³) = Σ 농도 × MIR,  SOA(µg/m³) = Σ 농도 × SOAP ÷ 100 × 5.4%(톨루엔의 생성률).
   그 자리에 있는 성분이 끝까지 반응한다고 볼 때의 '잠재량'이다. 실제 오존·초미세먼지 농도나 사업장 기여율이 아니다. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./coefficients.js'));
  else root.MamoImpact=factory(root.MamoCoefficients);
})(typeof globalThis!=='undefined'?globalThis:this,coefficients=>{
  'use strict';
  // field: 계수표 칸, scale: 계수를 질량비(g/g)로 바꾸는 배율. SOAP는 톨루엔=100인 상대값이라 톨루엔의 생성률을 곱한다.
  const TOLUENE_YIELD=coefficients.FAC.toluene;
  const METRICS={
    ofp:{id:'ofp',label:'오존 생성잠재량(OFP)',name:'오존 생성잠재량',short:'OFP',unit:'µg O₃/m³',field:'mir',scale:1,coefficient:'MIR',coefficientUnit:'g O₃/g VOC',formula:'Σ 농도(µg/m³) × MIR',target:'오존'},
    soa:{id:'soa',label:'초미세먼지 생성잠재량(SOA)',name:'초미세먼지 생성잠재량',short:'SOA',unit:'µg/m³',field:'soap',scale:TOLUENE_YIELD/1e4,coefficient:'SOAP',coefficientUnit:'톨루엔=100',formula:`Σ 농도(µg/m³) × SOAP ÷ 100 × ${TOLUENE_YIELD}%`,target:'초미세먼지'}
  };
  const IDS=Object.keys(METRICS);
  const LIMITATION='생성잠재량은 측정된 성분이 모두 반응한다고 볼 때 만들어질 수 있는 양입니다. 그 자리의 실제 오존·초미세먼지 농도나 사업장별 기여율이 아니며, 성분별 감축 우선순위를 비교하는 데 씁니다.';
  const USED='사용';
  const isTotal=name=>/tvoc|total|합산|합계/i.test(String(name??''));
  /** 열 이름마다 성분·계수와 처리 상태를 정한다. */
  function match(chemicals,units={}){
    const rows=chemicals.map(chemical=>{
      const total=isTotal(chemical),info=total?null:coefficients.lookup(chemical),unit=String(units[chemical]||'ppb').trim().toLowerCase();
      return {chemical,unit,status:total?'합산 열':!info?'성분 목록에 없음':unit!=='ppb'?'ppb 단위 아님':USED,...(info||{key:null,name:null,formula:null,members:[],molarMass:null,massFactor:null,mir:null,soap:null,fac:null,rel:null,law:[]})};
    });
    // 같은 물질을 두 번 더하지 않는다. 묶음 열(자일렌)과 세부 열(m-자일렌)이 함께 있으면 묶음 열을, 같은 성분 열이 둘이면 둘 다 뺀다.
    const used=rows.filter(row=>row.status===USED);
    for(let i=0;i<used.length;i++)for(let j=i+1;j<used.length;j++){
      const a=used[i],b=used[j];if(!a.members.some(member=>b.members.includes(member)))continue;
      if(a.members.length>=b.members.length)a.status='중복 열';
      if(b.members.length>=a.members.length)b.status='중복 열';
    }
    return rows;
  }
  /** 1 ppb가 만드는 잠재량(µg/m³). 계수가 없거나 쓰지 않는 열이면 null. */
  const perPpb=(row,id)=>row.status===USED&&row[METRICS[id].field]?row.massFactor*row[METRICS[id].field].value*METRICS[id].scale:null;
  const read=raw=>{const value=typeof raw==='number'?raw:typeof raw==='string'&&raw.trim()!==''?Number(raw):NaN;return Number.isFinite(value)?value:null;};
  /** rawRows: 파서가 빈칸을 0으로 바꾸기 전의 원본 행. points와 길이가 다르면 값을 확인할 수 없어 모든 지점을 뺀다.
      빈칸·글자가 있으면 합이 실제보다 작아지므로 그 지점을 빼고, 음수(검출한계 아래)는 0으로 센다. */
  function analyze(points,chemicals,units,rawRows){
    const mapping=match(chemicals,units),aligned=Array.isArray(rawRows)&&rawRows.length===points.length,metrics={};
    const used=mapping.filter(row=>row.status===USED);let belowDetection=0;
    const cells=points.map((_,i)=>used.map(row=>{const value=aligned?read(rawRows[i][row.chemical]):null;if(value!==null&&value<0){belowDetection++;return 0;}return value;}));
    for(const id of IDS){
      const columns=used.map((row,index)=>({row,index,factor:perPpb(row,id)})).filter(column=>column.factor!==null),totals=columns.map(()=>0),values=[],strongest=[];
      for(const line of cells){
        if(!columns.length||columns.some(column=>line[column.index]===null)){values.push(null);strongest.push(null);continue;}
        let sum=0,peak=0,top=null;
        columns.forEach((column,k)=>{const part=line[column.index]*column.factor;sum+=part;totals[k]+=part;if(part>peak){peak=part;top=column.row.chemical;}});
        values.push(sum);strongest.push(top);
      }
      const valid=values.filter(value=>value!==null).length,all=totals.reduce((sum,value)=>sum+value,0);
      metrics[id]={id,columns,values,strongest,includedCount:columns.length,validCount:valid,excludedPointCount:points.length-valid,
        summary:columns.map((column,k)=>({chemical:column.row.chemical,key:column.row.key,name:column.row.name,coefficient:column.row[METRICS[id].field].value,total:totals[k],mean:valid?totals[k]/valid:null,sharePercent:all>0?totals[k]/all*100:null})).sort((a,b)=>b.total-a.total)};
    }
    return {mapping,cells,used,metrics,belowDetection,aligned,totalPointCount:points.length};
  }
  /** 한 지점의 성분별 내역(계산 내역 CSV용): 사용한 모든 열의 농도와 잠재량. */
  function breakdown(dataset,index){
    return dataset.used.map((row,k)=>{const ppb=dataset.cells[index][k],part={chemical:row.chemical,ppb,mass:ppb===null?null:ppb*row.massFactor};for(const id of IDS){const factor=perPpb(row,id);part[id]=ppb===null||factor===null?null:ppb*factor;}return part;});
  }
  /** 그 지점을 뺀 까닭이 된 열 이름들. */
  const missing=(dataset,id,index)=>dataset.metrics[id].columns.filter(column=>dataset.cells[index][column.index]===null).map(column=>column.row.chemical);
  /** 계산 내역 표(첫 줄은 열 이름): 지점 × 성분마다 농도·계수·잠재량과 합계에서 뺀 까닭. */
  function csvRows(dataset,points,sample=false){
    const round=value=>value===null||value===undefined?'':+value.toFixed(4),{ofp,soa}=dataset.metrics;
    const rows=[['지점 ID','측정 시각','위도 WGS84','경도 WGS84','입력 성분','물질','농도 (ppb)','농도 (µg/m³)','MIR (g O₃/g VOC)','오존 생성잠재량 (µg O₃/m³)','지점 합계 OFP (µg O₃/m³)','SOAP (톨루엔=100)','초미세먼지 생성잠재량 (µg/m³)','지점 합계 SOA (µg/m³)','합계에서 뺀 까닭','앱 내장 가상 예시 여부']];
    points.forEach((point,i)=>{
      const absent=[...new Set(IDS.flatMap(id=>missing(dataset,id,i)))],reason=!dataset.aligned?'원본 행을 확인하지 못함':absent.length?'빈값·비수치: '+absent.join(', '):'';
      breakdown(dataset,i).forEach((part,k)=>{const row=dataset.used[k];rows.push([point.id,point.time,point.lat,point.lon,row.chemical,row.name,round(part.ppb),round(part.mass),round(row.mir?.value),round(part.ofp),round(ofp.values[i]),round(row.soap?.value),round(part.soa),round(soa.values[i]),reason,sample?'예':'아니오']);});
    });
    return rows;
  }
  return {METRICS,IDS,USED,LIMITATION,TOLUENE_YIELD,isTotal,match,perPpb,analyze,breakdown,missing,csvRows};
});
