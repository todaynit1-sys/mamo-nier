/* 실적 엑셀(양식1_이동차(SIFT-MS)) 전용 화면.
   측정 파일을 열면 헤더의 버튼으로 바로 열고, 양식과 같은 표로 미리 본 뒤 엑셀 저장·행 복사·DB 저장을 한다. */
(() => {
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const XLSX_TYPE='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  // Inputs kept for the whole tab (same vehicle/staff/region are reused file after file); per-file ones reset on a new file.
  const FIELDS=[
    ['week','주차','숫자 또는 사전','text',false],['date','측정일자','2026-12-02','text',true],
    ['manager','담당자','예: 홍길동, 김철수','text',false],['vehicle','비고(이동차) *','예: 수도권1','text',false],
    ['sido','시도','예: 경기도','text',true],['sigungu','시군구','예: 시흥시','text',true],
    ['category','측정지점(대분류)','예: 국가·일반','text',true],['complex','측정지점(소분류) · 산단명','예: 시화','text',true],
    ['site','측정지점(사업장)','','text',true],['industry','주요업종','','text',true],['facilityCount','사업장 수','숫자','text',true]
  ];
  function mount({headerAnchor,exportHost,getData,getInstitution,download,saveResult,openDb}){
    const byId=id=>document.getElementById(id);
    headerAnchor.insertAdjacentHTML('afterend','<button class="btn primary" id="btnResultSheet" type="button" hidden title="과학원 실적 양식1_이동차(SIFT-MS) 한 줄 만들기">📊 <span class="hideM">실적 엑셀(양식1)</span><span class="showM">실적</span></button>');
    exportHost.insertAdjacentHTML('afterbegin','<section class="card"><h3>실적 엑셀 (양식1_이동차)</h3><p class="hint">열어 둔 측정 파일을 과학원 실적 양식1_이동차(SIFT-MS) 한 줄로 만들어 미리 보고, 엑셀 저장·행 복사·DB 저장을 합니다.</p><button id="btnResultSheetExport" class="btn primary fullButton" type="button" disabled>실적 엑셀(양식1) 열기</button></section>');
    document.body.insertAdjacentHTML('beforeend',`<dialog id="resultSheetDialog" aria-labelledby="resultSheetTitle"><div class="dialogHeader"><h2 id="resultSheetTitle">실적 엑셀 · 양식1_이동차(SIFT-MS)</h2><button class="btn" type="button" id="btnCloseResultSheet">닫기</button></div>
      <p class="hint">① 아래 칸을 채우고 ② 미리보기(양식과 같은 열)를 확인한 뒤 ③ 저장하세요. 성분별 0·음수·빈값은 빼고 평균·표본표준편차를 계산합니다. * 표시는 필수입니다.</p>
      <form id="resultSheetForm" class="resultSheetForm">${FIELDS.map(([key,label,placeholder])=>`<label>${esc(label)}<input id="rs_${key}" type="text" maxlength="160" placeholder="${esc(placeholder)}"></label>`).join('')}</form>
      <p class="hint" id="resultSheetStatus" role="status" aria-live="polite"></p>
      <div class="resultSheetPreview" tabindex="0" aria-label="양식1 미리보기 (가로로 스크롤)"><table id="resultSheetTable"></table></div>
      <div class="dialogFooter"><button class="btn" type="button" id="btnResultSheetDb" hidden>누적 결과 보기</button><span style="flex:1"></span><button class="btn" type="button" id="btnResultSheetCopy">행 복사</button><button class="btn" type="button" id="btnResultSheetXlsx">엑셀(.xlsx) 저장</button><button class="btn primary" type="button" id="btnResultSheetSave" hidden>누적 DB에 저장</button></div></dialog>`);
    const dialog=byId('resultSheetDialog'),status=byId('resultSheetStatus');
    let hasData=false,dbEnabled=false,source=null,busy=false,placeIndex=null,draftNote='';
    function index(){
      if(placeIndex)return placeIndex;
      try{placeIndex=MamoNameDraft.buildIndex(JSON.parse(document.getElementById('facData')?.textContent||'{}'));}catch{placeIndex=[];}
      return placeIndex;
    }
    const value=key=>byId('rs_'+key).value;
    function prefill(context){
      const inst=getInstitution(),staff=(inst?.staff||[]).map(s=>String(s.name||'').trim()).filter(Boolean).join(', ');
      for(const [key,, ,,perFile] of FIELDS)if(perFile)byId('rs_'+key).value='';
      const filename=context.snapshot.meta.source?.filename||'',d=MamoNameDraft.draft({filename,points:context.rawPoints||context.points,index:index()});
      byId('rs_date').value=d.date||MamoResultSheet.parseDate(MamoFieldReport.guessDate(context.points,MamoWeather.measurementMinute))||'';
      byId('rs_complex').value=d.complex||context.site||MamoFieldReport.guessComplex(filename)||'';
      byId('rs_category').value=d.category;byId('rs_sido').value=d.sido;byId('rs_sigungu').value=d.sigungu;
      const filled=[d.date&&'측정일자',d.category&&'대분류',d.complex&&'산단명',d.sido&&'시도·시군구'].filter(Boolean);
      draftNote=filled.length?`${d.placeSource&&d.placeSource!=='filename'?'파일명·측정 좌표로':'파일명으로'} ${filled.join('·')} 초안을 채웠습니다. 확인 후 고치세요.`:'';
      if(!byId('rs_manager').value)byId('rs_manager').value=staff;
    }
    function model(){
      const context=getData(),inst=getInstitution();
      const fields=Object.fromEntries(FIELDS.map(([key])=>[key,value(key)]));
      return MamoResultSheet.buildRow({points:context.rawPoints||context.points,chemicals:context.chemicals,fields:{...fields,department:inst?.department||''}});
    }
    const cell=v=>v===null||v===undefined||v===''?'':typeof v==='number'?String(v):esc(v);
    function render(message){
      if(!hasData){status.textContent='측정 파일을 먼저 여세요.';byId('resultSheetTable').innerHTML='';return null;}
      let m;try{m=model();}catch(error){status.textContent='행을 만들지 못했습니다. '+error.message;return null;}
      const H=MamoResultSheet.HEADERS,n=MamoResultSheet.VALUE_COLUMNS,row=[...m.info.map((v,i)=>i===13?'(수식)':v),...m.means,...m.sds];
      const group=`<tr class="rsGroup"><th colspan="14">기본 정보</th><th colspan="${n}">평균(ppb) · ${MamoResultSheet.SPECIES.length}종 + 합산농도</th><th colspan="${n}">표준편차</th></tr>`;
      const head=`<tr>${H.map((h,i)=>`<th class="${i<14?'rsInfo':i<14+n?'rsMean':'rsSd'}">${esc(h)}</th>`).join('')}</tr>`;
      const body=`<tr>${row.map((v,i)=>`<td class="${i>=14?'num':''}${i===12&&!String(v).trim()?' rsMissing':''}">${cell(v)}</td>`).join('')}</tr>`;
      byId('resultSheetTable').innerHTML=`<thead>${group}${head}</thead><tbody>${body}</tbody>`;
      const s=MamoResultSheet.mappingSummary(m),parts=[`${m.pointCount}개 지점 · 양식 ${MamoResultSheet.SPECIES.length}종 중 ${s.matched}종 연결.`];
      if(s.empty.length)parts.push(`파일에 없음(빈칸): ${s.empty.join(', ')}.`);
      if(s.unmatched.length)parts.push(`양식에 열이 없는 항목(평균 제외, 합산농도에는 포함): ${s.unmatched.join(', ')}.`);
      if(!m.info[2])parts.push('측정일자를 입력하세요.');
      if(!value('vehicle').trim())parts.push('비고(이동차)를 입력하세요.');
      status.textContent=(message?message+' ':'')+(draftNote?draftNote+' ':'')+parts.join(' ');return m;
    }
    function ready(){const m=render();if(!m)return null;if(!value('vehicle').trim()){byId('rs_vehicle').focus();return null;}return m;}
    function open(){
      if(!hasData)return;const context=getData();
      if(source!==context.source){source=context.source;prefill(context);}
      byId('btnResultSheetSave').hidden=!dbEnabled;byId('btnResultSheetDb').hidden=!dbEnabled;
      dialog.showModal();render();
    }
    byId('resultSheetForm').addEventListener('input',()=>render());
    byId('resultSheetForm').onsubmit=event=>event.preventDefault();
    byId('btnResultSheet').onclick=open;byId('btnResultSheetExport').onclick=open;
    byId('btnCloseResultSheet').onclick=()=>dialog.close();
    byId('btnResultSheetCopy').onclick=async()=>{
      const m=ready();if(!m)return;
      try{await navigator.clipboard.writeText(MamoResultSheet.tsv(m));render('✔ 복사했습니다. 실적 파일 양식1 시트의 빈 행 A열에 붙여넣으세요(N열 수식은 윗행에서 채우기).');}
      catch{render('클립보드에 복사하지 못했습니다. 엑셀(.xlsx) 저장을 사용하세요.');}
    };
    byId('btnResultSheetXlsx').onclick=()=>{
      const m=ready();if(!m)return;
      const bytes=XLSX.write(MamoResultSheet.workbook(XLSX,m),{bookType:'xlsx',type:'array'});
      const name=String(value('complex')||'미기록').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,60);
      download(new Blob([bytes],{type:XLSX_TYPE}),`대기오염분석_양식1_이동차_${(m.info[2]||'').replace(/-/g,'')}_${name}.xlsx`);
      render('✔ 엑셀을 저장했습니다(다운로드 폴더). 7행을 복사해 실적 파일에 붙여넣으면 N열 수식도 맞춰집니다.');
    };
    byId('btnResultSheetSave').onclick=async()=>{
      const m=ready();if(!m||busy)return;
      const context=getData();if(context.snapshot.meta.sample){render('가상 예시 자료는 DB에 저장하지 않습니다.');return;}
      busy=true;byId('btnResultSheetSave').disabled=true;render('저장 중…');
      try{await saveResult(m,context.snapshot.meta.source);render('✔ 누적 DB에 저장했습니다. ‘누적 결과 보기’에서 확인·선택 내보내기·삭제할 수 있습니다.');}
      catch(error){render('✖ DB에 저장하지 못했습니다. '+error.message);}
      finally{busy=false;byId('btnResultSheetSave').disabled=false;}
    };
    byId('btnResultSheetDb').onclick=()=>{dialog.close();openDb();};
    return {
      update(available){hasData=available;byId('btnResultSheet').hidden=!available;byId('btnResultSheetExport').disabled=!available;if(!available&&dialog.open)dialog.close();},
      setDbEnabled(on){dbEnabled=Boolean(on);byId('btnResultSheetSave').hidden=!dbEnabled;byId('btnResultSheetDb').hidden=!dbEnabled;},
      reset(){source=null;for(const [key] of FIELDS)byId('rs_'+key).value='';if(dialog.open)dialog.close();},
      open
    };
  }
  globalThis.MamoResultWorkspace={mount};
})();
