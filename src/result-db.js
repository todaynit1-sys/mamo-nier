/* 결과 누적 DB UI: save the current result row, list/filter/delete stored rows, export them as one workbook.
   The server decides which institution's rows are visible from the signed session cookie. */
(() => {
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const kstToday=()=>new Date(Date.now()+9*3600e3).toISOString().slice(0,10);
  const addDays=(iso,n)=>new Date(Date.parse(iso+'T00:00:00Z')+n*86400e3).toISOString().slice(0,10);
  function range(kind){
    const today=kstToday(),day=(new Date(today+'T00:00:00Z').getUTCDay()+6)%7; // Monday = 0
    if(kind==='today')return [today,today];
    if(kind==='week')return [addDays(today,-day),addDays(today,6-day)];
    if(kind==='lastweek')return [addDays(today,-day-7),addDays(today,-day-1)];
    if(kind==='month')return [today.slice(0,8)+'01',today];
    return ['',''];
  }
  async function api(method,{query='',body}={}){
    const response=await fetch('/api/results'+query,{method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(20000)});
    let data=null;try{data=await response.json();}catch{}
    if(!response.ok||!data?.ok){const error=new Error(data?.error?.message||'결과 DB에 연결하지 못했습니다.');error.status=response.status;throw error;}
    return data;
  }
  function mount({exportHost,download}){
    const byId=id=>document.getElementById(id);
    exportHost.insertAdjacentHTML('afterbegin','<section class="card" id="resultDbCard" hidden><h3>결과 누적 DB</h3><p class="hint">현장점검 보고서 창에서 저장한 결과 행을 기간별로 확인·삭제하고 누적 양식 엑셀로 내려받습니다. 우리 기관 자료만 표시합니다(마스터는 전체).</p><button id="btnResultDb" class="btn primary fullButton" type="button">누적 결과 관리</button></section>');
    document.body.insertAdjacentHTML('beforeend',`<dialog id="resultDbDialog" aria-labelledby="resultDbTitle"><div class="dialogHeader"><h2 id="resultDbTitle">누적 결과 관리</h2><button class="btn" type="button" id="btnCloseResultDb">닫기</button></div>
      <div class="resultDbFilter"><div class="resultDbQuick" role="group" aria-label="기간 빠른 선택"><button class="btn" type="button" data-range="today">오늘</button><button class="btn" type="button" data-range="week">이번 주</button><button class="btn" type="button" data-range="lastweek">지난주</button><button class="btn" type="button" data-range="month">이번 달</button><button class="btn" type="button" data-range="all">전체</button></div>
      <label>측정일 시작<input type="date" id="resultDbFrom"></label><label>끝<input type="date" id="resultDbTo"></label><button class="btn" type="button" id="btnResultDbLoad">조회</button></div>
      <p class="hint" id="resultDbStatus" role="status" aria-live="polite"></p>
      <div class="resultDbTableWrap"><table class="resultDbTable"><thead><tr><th scope="col"><input type="checkbox" id="resultDbAll" aria-label="표시된 행 모두 선택"></th><th scope="col">측정일자</th><th scope="col" class="resultDbInst">기관</th><th scope="col">산업단지명</th><th scope="col">비고</th><th scope="col">담당자</th><th scope="col">파일</th><th scope="col">저장 시각</th></tr></thead><tbody id="resultDbRows"></tbody></table></div>
      <p class="hint">행을 선택하면 선택한 행만, 선택하지 않으면 조회된 전체 행을 엑셀·복사에 사용합니다. 엑셀 시트 이름과 열은 실적 파일의 ‘양식1_이동차(SIFT-MS)’와 같습니다.</p><div class="dialogFooter"><button class="btn" type="button" id="btnResultDbDelete" disabled>선택 삭제</button><button class="btn" type="button" id="btnResultDbCopy" disabled>행 복사</button><button class="btn primary" type="button" id="btnResultDbExport" disabled>누적 엑셀(.xlsx) 내려받기</button></div></dialog>`);
    const dialog=byId('resultDbDialog'),status=byId('resultDbStatus'),tbody=byId('resultDbRows');
    let rows=[],master=false,busy=false,loadToken=0;
    const selected=()=>[...tbody.querySelectorAll('input[data-id]:checked')].map(input=>input.dataset.id);
    const selectedMine=()=>[...tbody.querySelectorAll('input[data-id][data-mine]:checked')].map(input=>input.dataset.id);
    /** Rows used for export/copy: the selected ones in display order, or every displayed row when none is selected. */
    const targetRows=()=>{const ids=new Set(selected());return ids.size?rows.filter(r=>ids.has(r.id)):rows;};
    function controls(){
      const picked=selected().length,mine=selectedMine().length,scope=picked?`선택 ${picked}행`:`전체 ${rows.length}행`;
      byId('btnResultDbExport').disabled=busy||!rows.length;byId('btnResultDbCopy').disabled=busy||!rows.length;byId('btnResultDbDelete').disabled=busy||!mine;
      byId('btnResultDbDelete').textContent=mine?`선택 삭제 (${mine})`:'선택 삭제';
      byId('btnResultDbExport').textContent=rows.length?`엑셀(.xlsx) · ${scope}`:'엑셀(.xlsx)';
      byId('btnResultDbCopy').textContent=rows.length?`행 복사 · ${scope}`:'행 복사';
    }
    function render(){
      dialog.classList.toggle('resultDbMaster',master);
      tbody.innerHTML=rows.map(r=>{const info=r.row.info;return `<tr><td><input type="checkbox" data-id="${esc(r.id)}"${r.mine?' data-mine':''} aria-label="${esc(info[2]||'')} ${esc(info[8]||'')} 선택"></td><td>${esc(info[2]||'미기록')}</td><td class="resultDbInst">${esc(r.institution)}</td><td>${esc(info[8])}</td><td>${esc(info[12])}</td><td>${esc(info[4])}</td><td>${esc(r.sourceName||'')}</td><td>${esc(new Date(r.createdAt).toLocaleString('ko-KR'))}</td></tr>`;}).join('')||'<tr><td colspan="8" class="resultDbEmpty">해당 기간에 저장된 결과가 없습니다.</td></tr>';
      byId('resultDbAll').checked=false;controls();
    }
    async function load(){
      const token=++loadToken,from=byId('resultDbFrom').value,to=byId('resultDbTo').value;
      if(from&&to&&from>to){status.textContent='시작일이 끝일보다 늦습니다.';return;}
      busy=true;controls();status.textContent='불러오는 중…';
      try{
        const query=new URLSearchParams();if(from)query.set('from',from);if(to)query.set('to',to);
        const data=await api('GET',{query:'?'+query});if(token!==loadToken)return;
        rows=data.rows;master=data.master;
        status.textContent=`${from||to?`${from||'처음'} ~ ${to||'끝'}`:'전체 기간'} · ${rows.length}행${master?' · 마스터: 전체 기관 표시, 삭제는 마스터가 저장한 행만':''}${data.truncated?' · 5,000행까지만 표시했습니다. 기간을 좁혀 주세요.':''}`;
      }catch(error){if(token!==loadToken)return;rows=[];status.textContent=error.message;}
      finally{if(token===loadToken){busy=false;render();}}
    }
    function setRange(kind){const [from,to]=range(kind);byId('resultDbFrom').value=from;byId('resultDbTo').value=to;load();}
    dialog.querySelectorAll('[data-range]').forEach(button=>button.onclick=()=>setRange(button.dataset.range));
    byId('btnResultDbLoad').onclick=load;
    byId('btnResultDb').onclick=()=>{dialog.showModal();if(!byId('resultDbFrom').value&&!byId('resultDbTo').value)setRange('week');else load();};
    byId('btnCloseResultDb').onclick=()=>dialog.close();
    tbody.addEventListener('change',controls);
    byId('resultDbAll').onchange=event=>{tbody.querySelectorAll('input[data-id]').forEach(input=>input.checked=event.target.checked);controls();};
    byId('btnResultDbDelete').onclick=async()=>{
      const ids=selectedMine();if(!ids.length||busy)return;const others=selected().length-ids.length;
      if(!confirm(`선택한 ${ids.length}행을 DB에서 삭제합니다.${others?` (다른 기관이 저장한 ${others}행은 삭제하지 않습니다)`:''} 되돌릴 수 없습니다. 계속할까요?`))return;
      busy=true;controls();
      try{const data=await api('DELETE',{body:{ids}});status.textContent=`${data.deleted.length}행을 삭제했습니다.`;}
      catch(error){status.textContent='삭제하지 못했습니다. '+error.message;}
      finally{busy=false;}
      const message=status.textContent;await load();status.textContent=message+' '+status.textContent;
    };
    byId('btnResultDbExport').onclick=()=>{
      const list=targetRows();if(!list.length)return;
      const bytes=XLSX.write(MamoResultSheet.workbook(XLSX,list.map(r=>r.row)),{bookType:'xlsx',type:'array'});
      const from=byId('resultDbFrom').value.replace(/-/g,''),to=byId('resultDbTo').value.replace(/-/g,'');
      download(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),`MAMO_양식1_이동차_${from||to?`${from||'처음'}-${to||'끝'}`:'전체'}${list.length<rows.length?`_선택${list.length}행`:''}.xlsx`);
      status.textContent=`${list.length}행을 양식1_이동차(SIFT-MS) 엑셀로 저장했습니다. 7행부터 복사해 실적 파일에 붙여넣으면 N열 수식도 맞춰집니다.`;
    };
    byId('btnResultDbCopy').onclick=async()=>{
      const list=targetRows();if(!list.length)return;
      try{await navigator.clipboard.writeText(list.map(r=>MamoResultSheet.tsv(r.row)).join('\r\n'));status.textContent=`${list.length}행을 복사했습니다. 실적 파일 ‘양식1_이동차(SIFT-MS)’의 빈 행 A열에 붙여넣고, N열(중복 계산)은 윗행 수식을 채우기로 복사하세요.`;}
      catch{status.textContent='클립보드에 복사하지 못했습니다. 엑셀(.xlsx)로 저장해 복사하세요.';}
    };
    return {
      /** Save one result-row model. Returns a user-facing message. */
      async save(model,source){
        const data=await api('POST',{body:{formVersion:MamoResultSheet.FORM_VERSION,row:{info:model.info,means:model.means,sds:model.sds},source:source?{sha256:source.sha256,name:source.filename}:null}});
        return data.id;
      },
      /** Show the DB features only for institutions the server enabled at login. */
      setEnabled(on){byId('resultDbCard').hidden=!on;document.getElementById('btnSaveResultDb')?.toggleAttribute('hidden',!on);if(!on&&dialog.open)dialog.close();},
      reset(){rows=[];master=false;tbody.innerHTML='';status.textContent='';if(dialog.open)dialog.close();controls();}
    };
  }
  globalThis.MamoResultDb={mount,range};
})();
