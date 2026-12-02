/* Field-report UI. Inspection text stays in this browser tab and in explicit exports. */
(() => {
  'use strict';
  function mount({candidateHost,exportHost,getData,getSource,renderMap,download,saveResult}){
    const byId=id=>document.getElementById(id);
    candidateHost.querySelector('#candidateSummary').insertAdjacentHTML('afterend','<button id="btnFieldReport" class="btn primary fullButton" type="button">현장점검 보고서 · Word</button>');
    exportHost.insertAdjacentHTML('afterbegin','<section class="card"><h3>현장점검 보고서</h3><p class="hint">측정정보·지도·특이사항과 항목별 평균·표준편차·최댓값을 A4 보고서로 작성합니다.</p><button id="btnFieldReportExport" class="btn primary fullButton" type="button">현장점검 보고서 열기</button></section>');
    document.body.insertAdjacentHTML('beforeend',`<dialog id="fieldReportDialog" aria-labelledby="fieldReportTitle"><div class="dialogHeader"><h2 id="fieldReportTitle">현장점검 보고서</h2><button class="btn" type="button" id="btnCloseFieldReport">닫기</button></div><p class="hint">측정정보·지도·특이사항과 항목별 농도 통계표를 작성합니다. 기본 2쪽이며 항목이 많거나 기록이 길면 추가 쪽으로 이어집니다.</p><div class="fieldReportLayout"><form class="fieldReportForm" id="fieldReportForm"><label class="fieldLabel" for="fieldComplex">산업단지 명 / 측정 구역</label><input id="fieldComplex" type="text" maxlength="160"><label class="fieldLabel" for="fieldDate">측정일자</label><input id="fieldDate" type="text" maxlength="80" placeholder="파일에 날짜가 없다면 직접 기록"><label class="fieldLabel" for="fieldDepartment">측정자 소속</label><input id="fieldDepartment" type="text" maxlength="100" readonly aria-describedby="fieldInstitutionHint"><p class="hint" id="fieldInstitutionHint">소속은 접속 기관으로 고정됩니다. 수도권대기환경청은 지정 측정자를 사용하며 다른 기관은 직급·성명을 입력하세요.</p><fieldset><legend>측정자 1</legend><div class="fieldStaffRow"><label>직급<input id="fieldGrade1" type="text" maxlength="40"></label><label>성명<input id="fieldName1" type="text" maxlength="40"></label></div></fieldset><fieldset><legend>측정자 2</legend><div class="fieldStaffRow"><label>직급<input id="fieldGrade2" type="text" maxlength="40"></label><label>성명<input id="fieldName2" type="text" maxlength="40"></label></div></fieldset><label class="fieldLabel" for="fieldNotes">특이사항</label><textarea id="fieldNotes" rows="5" maxlength="1800" placeholder="점검에서 직접 확인한 내용과 조치 사항을 기록하세요."></textarea><label class="checkLabel"><input id="fieldBasemap" type="checkbox" checked> 배경지도 포함</label><p class="hint">빈 항목은 ‘미기록’으로 표시합니다. 특이사항은 서버에 전송하지 않으며 탭을 닫으면 입력 내용이 사라집니다. ‘누적 DB에 저장’을 누를 때만 결과 행(담당자 등 엑셀 칸)을 서버 DB에 저장합니다.</p><button class="btn fullButton" id="btnRefreshFieldReport" type="submit">미리보기 갱신</button><fieldset id="resultSheetFields" data-result-sheet><legend>결과보고서 엑셀 (누적 양식 1행)</legend><p class="hint">처음 열 때 위 보고서 입력으로 채우며, 여기서 고친 값은 엑셀에만 반영됩니다. 성분별 0·음수·빈값은 빼고 평균·표본표준편차를 계산합니다.</p><div class="fieldStaffRow"><label>주차 (숫자)<input id="rsWeek" type="text" inputmode="numeric" maxlength="4"></label><label>측정일자<input id="rsDate" type="text" maxlength="40" placeholder="2026-12-01"></label></div><label class="fieldLabel" for="rsManager">담당자</label><input id="rsManager" type="text" maxlength="100" placeholder="예: 신현준, 서현정"><label class="fieldLabel" for="rsComplex">산업단지명 · 측정지점(소분류)</label><input id="rsComplex" type="text" maxlength="160"><div class="fieldStaffRow"><label>사업장 수<input id="rsFacilityCount" type="text" inputmode="numeric" maxlength="6"></label><label>비고 (이동차, 필수)<input id="rsVehicle" type="text" maxlength="40" placeholder="예: 수도권1"></label></div><div class="fieldStaffRow"><label>시도<input id="rsSido" type="text" maxlength="40"></label><label>시군구<input id="rsSigungu" type="text" maxlength="40"></label></div><label class="fieldLabel" for="rsCategory">측정지점(대분류) · 산단대분류</label><input id="rsCategory" type="text" maxlength="80"><label class="fieldLabel" for="rsSite">측정지점(사업장)</label><input id="rsSite" type="text" maxlength="120"><label class="fieldLabel" for="rsIndustry">주요업종</label><input id="rsIndustry" type="text" maxlength="80"><p class="hint" id="rsMapping" role="status"></p><div class="fieldReportActions"><button class="btn" type="button" id="btnCopyResultRow" disabled>엑셀 행 복사</button><button class="btn primary" type="button" id="btnSaveResultXlsx" disabled>결과보고서 .xlsx</button></div><button class="btn primary fullButton" type="button" id="btnSaveResultDb" disabled hidden>누적 DB에 저장</button></fieldset></form><iframe id="fieldReportFrame" title="현장점검 보고서 미리보기" sandbox="allow-same-origin allow-modals"></iframe></div><div class="dialogFooter"><span id="fieldReportReady" role="status" aria-live="polite"></span><div class="fieldReportActions"><button class="btn" type="button" id="btnPrintFieldReport" disabled>인쇄 · PDF</button><button class="btn primary" type="button" id="btnSaveFieldDocx" disabled>Word(.docx) 저장</button></div></div></dialog>`);
    const dialog=byId('fieldReportDialog'),frame=byId('fieldReportFrame'),ready=byId('fieldReportReady');
    let revision=0,activeJob=0,cached=null,busy=false,frameReady=false,source=null,lastFocus=null,hasData=false,externalBusy=false,institution=null;
    let notesManual=false,dbBusy=false;
    const addressCache=new Map();
    async function resolveAddresses(points){
      const key=JSON.stringify(points),hit=addressCache.get(key);if(hit)return hit;
      const response=await fetch('/api/address',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({points}),cache:'no-store',signal:AbortSignal.timeout(20000)});
      if(!response.ok)throw Error('address');const data=await response.json();
      if(!data.ok||!Array.isArray(data.addresses)||data.addresses.length!==points.length)throw Error('address');
      const addresses=data.addresses.map(value=>typeof value==='string'?value.slice(0,300):null);
      if(addressCache.size>=40)addressCache.delete(addressCache.keys().next().value);
      if(addresses.some(Boolean))addressCache.set(key,addresses);return addresses;
    }
    byId('fieldNotes').insertAdjacentHTML('afterend','<p class="hint" id="fieldNotesHint" role="status">고농도 지점 위치와 측정값으로 기본 문구를 작성합니다. 직접 수정할 수 있습니다.</p>');
    byId('fieldNotes').setAttribute('aria-describedby','fieldNotesHint');
    function buttons(){
      for(const id of ['btnFieldReport','btnFieldReportExport'])byId(id).disabled=!hasData||busy||externalBusy;
      byId('btnRefreshFieldReport').disabled=busy;byId('btnSaveFieldDocx').disabled=!cached||busy||!frameReady;byId('btnPrintFieldReport').disabled=!cached||busy||!frameReady;
      byId('btnRefreshFieldReport').setAttribute('aria-busy',String(busy));
      for(const id of ['btnCopyResultRow','btnSaveResultXlsx','btnSaveResultDb'])byId(id).disabled=!hasData||!dialog.open||dbBusy;
    }
    function dirty(){revision++;cached=null;frameReady=false;ready.textContent='입력이 바뀌었습니다. 미리보기를 갱신한 뒤 저장하세요.';buttons();}
    function fields(){return {complex:byId('fieldComplex').value,date:byId('fieldDate').value,department:institution?.department||'',staff:institution?.fixedStaff?institution.staff.map(row=>({...row})):[1,2].map(i=>({grade:byId('fieldGrade'+i).value,name:byId('fieldName'+i).value})),notes:byId('fieldNotes').value};}
    function setInstitution(profile){
      if(dialog.open)dialog.close();activeJob=++revision;busy=false;cached=null;frameReady=false;source=null;
      institution=profile?JSON.parse(JSON.stringify(profile)):null;
      byId('fieldDepartment').value=institution?.department||'';byId('fieldDepartment').readOnly=true;
      for(const i of [1,2])for(const field of ['grade','name']){const input=byId('field'+(field==='grade'?'Grade':'Name')+i);input.value=institution?.staff[i-1]?.[field]||'';input.readOnly=Boolean(institution?.fixedStaff);}
      notesManual=false;byId('fieldNotes').value='';frame.srcdoc='<!doctype html><html lang="ko"><meta charset="utf-8"><p>보고서를 다시 열어 확인하세요.</p></html>';ready.textContent='';buttons();
    }
    async function refresh(){
      if(busy)return;const token=++revision;activeJob=token;busy=true;cached=null;frameReady=false;ready.textContent='현재 지도와 측정 통계를 준비하고 있습니다…';buttons();
      try{
        const context=getData();context.snapshot.meta.map.includeBasemap=byId('fieldBasemap').checked;
        if(!notesManual){
          const plan=MamoFieldReport.notePlan(context.snapshot);
          byId('fieldNotesHint').textContent=plan?'고농도 지점의 위치로 기본 문구를 작성하고 있습니다…':'고농도 문구를 자동 작성할 수 있는 유효한 농도 차이가 없습니다. 직접 입력하세요.';
          let addresses=[];if(plan)try{addresses=await resolveAddresses(plan.groups.map(({lat,lon})=>({lat,lon})));}catch{}
          if(token!==revision||getSource()!==context.source)return;
          if(!notesManual)byId('fieldNotes').value=MamoFieldReport.suggestedNotes(plan,addresses);
          if(plan)byId('fieldNotesHint').innerHTML='대표 위치 최대 3곳의 인근 주소로 작성했습니다. 같은 도로의 75m 이내 건물번호가 확인되면 함께 표시하며, 없으면 확인된 도로명·지역만 표시합니다. 주소 출처: <a href="https://photon.komoot.io/" target="_blank" rel="noopener noreferrer">Photon</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>. 직접 수정할 수 있습니다.';
        }
        const model=MamoFieldReport.buildModel({...context,fields:fields()});
        const map=await renderMap(context.snapshot);
        if(token!==revision||getSource()!==context.source)return;
        cached={model,png:map.png,size:map.size};
        frame.onload=()=>{if(token!==revision)return;frameReady=true;buttons();};
        frame.srcdoc=MamoFieldReport.preview(model,map.dataUrl);
        ready.textContent=`${model.meta.sample?'가상 예시 · ':''}${model.pointCount}개 지점 · ${model.stats.length}개 항목 준비 완료. Word는 이 미리보기 시점의 내용을 저장합니다.`;
      }catch(error){if(token===revision)ready.textContent='보고서를 만들지 못했습니다. '+error.message+' 배경지도 포함을 해제하고 다시 시도할 수 있습니다.';}
      finally{if(activeJob===token){busy=false;buttons();}}
    }
    function prefillResult(){
      byId('rsDate').value=MamoResultSheet.parseDate(byId('fieldDate').value)||'';
      byId('rsComplex').value=byId('fieldComplex').value;
      byId('rsManager').value=fields().staff.map(row=>String(row.name||'').trim()).filter(Boolean).join(', ');
    }
    function resultModel(){
      const context=getData(),f=fields();
      return MamoResultSheet.buildRow({points:context.rawPoints||context.points,chemicals:context.chemicals,fields:{...f,date:byId('rsDate').value,complex:byId('rsComplex').value,manager:byId('rsManager').value,week:byId('rsWeek').value,vehicle:byId('rsVehicle').value,sido:byId('rsSido').value,sigungu:byId('rsSigungu').value,category:byId('rsCategory').value,site:byId('rsSite').value,industry:byId('rsIndustry').value,facilityCount:byId('rsFacilityCount').value}});
    }
    function resultStatus(message){
      const box=byId('rsMapping');if(!hasData){box.textContent='';return null;}
      let model;try{model=resultModel();}catch(error){box.textContent='결과 행을 만들지 못했습니다. '+error.message;return null;}
      const s=MamoResultSheet.mappingSummary(model),parts=[`양식 ${MamoResultSheet.SPECIES.length}개 성분 중 ${s.matched}개 연결 · ${model.pointCount}개 지점.`];
      if(s.partial.length)parts.push(`일부 성분만 있음(있는 성분만 합산): ${s.partial.join(', ')}.`);
      if(s.empty.length)parts.push(`파일에 없음(빈칸): ${s.empty.join(', ')}.`);
      if(s.unmatched.length)parts.push(`양식에 열이 없는 파일 항목(평균 제외, 합산농도에는 포함): ${s.unmatched.join(', ')}.`);
      if(!model.info[2])parts.push('측정일자를 입력하세요(예: 2026-12-01).');
      if(!String(byId('rsVehicle').value).trim())parts.push('비고(이동차)를 입력하세요.');
      box.textContent=(message?message+' ':'')+parts.join(' ');return model;
    }
    byId('btnCopyResultRow').onclick=async()=>{
      const model=resultStatus();if(!model)return;
      if(!String(byId('rsVehicle').value).trim()){byId('rsVehicle').focus();return;}
      try{await navigator.clipboard.writeText(MamoResultSheet.tsv(model));resultStatus('복사했습니다. 누적 양식 A열에 붙여넣고 N열(중복 계산)은 위 행 수식을 채우기로 복사하세요.');}
      catch{resultStatus('클립보드에 복사하지 못했습니다. .xlsx로 저장해 7행을 복사하세요.');}
    };
    byId('btnSaveResultXlsx').onclick=()=>{
      const model=resultStatus();if(!model)return;
      if(!String(byId('rsVehicle').value).trim()){byId('rsVehicle').focus();return;}
      const bytes=XLSX.write(MamoResultSheet.workbook(XLSX,model),{bookType:'xlsx',type:'array'});
      const name=String(byId('fieldComplex').value||'미기록').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,60);
      download(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),`MAMO_결과보고서_${(model.info[2]||'').replace(/-/g,'')}_${name}.xlsx`);
      resultStatus('저장했습니다. 7행을 복사해 누적 양식에 붙여넣으면 N열 수식도 함께 맞춰집니다.');
    };
    byId('btnSaveResultDb').onclick=async()=>{
      const model=resultStatus();if(!model||dbBusy)return;
      if(!String(byId('rsVehicle').value).trim()){byId('rsVehicle').focus();return;}
      const context=getData();
      if(context.snapshot.meta.sample){resultStatus('가상 예시 자료는 DB에 저장하지 않습니다.');return;}
      dbBusy=true;buttons();
      try{await saveResult(model,context.snapshot.meta.source);resultStatus('누적 DB에 저장했습니다. 결과 저장 탭의 ‘누적 결과 관리’에서 확인·삭제할 수 있습니다.');}
      catch(error){resultStatus('DB에 저장하지 못했습니다. '+error.message);}
      finally{dbBusy=false;buttons();}
    };
    function open(){
      if(!hasData||externalBusy||busy)return;
      lastFocus=document.activeElement;const context=getData();
      if(source!==context.source){source=context.source;notesManual=false;byId('fieldComplex').value=context.site||MamoFieldReport.guessComplex(context.snapshot.meta.source?.filename);byId('fieldDate').value=MamoFieldReport.guessDate(context.points,MamoWeather.measurementMinute);byId('fieldNotes').value='';byId('rsSite').value='';byId('rsFacilityCount').value='';prefillResult();}
      dialog.showModal();buttons();resultStatus();refresh();
    }
    byId('btnFieldReport').onclick=open;byId('btnFieldReportExport').onclick=open;
    byId('btnCloseFieldReport').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>{activeJob=++revision;busy=false;cached=null;frameReady=false;buttons();lastFocus?.focus();});
    byId('fieldReportForm').addEventListener('input',event=>{if(event.target.closest('[data-result-sheet]')){resultStatus();return;}if(event.target.id==='fieldNotes'){notesManual=true;byId('fieldNotesHint').textContent='직접 입력한 문구를 유지합니다.';}dirty();});
    byId('fieldReportForm').onsubmit=event=>{event.preventDefault();refresh();};
    byId('btnSaveFieldDocx').onclick=async()=>{
      if(!cached||busy||!frameReady)return;const report=cached,token=++revision;activeJob=token;busy=true;buttons();
      try{
        const blob=await MamoArchive.zip(MamoFieldReport.files(report.model,report.png,report.size),new Date(report.model.meta.createdISO),{allowFolders:true,type:MamoFieldReport.mime});
        const name=report.model.complex.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,70);
        if(token!==revision)return;download(blob,`MAMO_${report.model.meta.sample?'SAMPLE_':''}현장점검_${name}.docx`);ready.textContent='미리보기와 같은 지도·입력 내용·통계를 Word 파일로 저장했습니다.';
      }catch(error){if(token===revision)ready.textContent='Word 파일을 저장하지 못했습니다. '+error.message;}
      finally{if(activeJob===token){busy=false;buttons();}}
    };
    byId('btnPrintFieldReport').onclick=()=>{if(!cached||!frameReady)return;frame.contentWindow.focus();frame.contentWindow.print();};
    frame.srcdoc='<!doctype html><html lang="ko"><meta charset="utf-8"><p>측정 파일을 준비한 뒤 보고서를 확인하세요.</p></html>';
    return {setInstitution,update(dataAvailable,appBusy){hasData=dataAvailable;externalBusy=appBusy;buttons();}};
  }
  globalThis.MamoFieldWorkspace={mount};
})();
