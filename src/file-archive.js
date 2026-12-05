/* 측정 파일 보관함: an uploaded measurement file is saved automatically (original bytes) so it can be reopened or deleted later.
   Shown only to institutions the server enabled at login (same rule as the result DB). */
(() => {
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const MAX_BYTES=3*1024*1024;
  function size(bytes){return bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':bytes>=1024?Math.round(bytes/1024)+' KB':bytes+' B';}
  function toBase64(bytes){let text='';for(let i=0;i<bytes.length;i+=0x8000)text+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000));return btoa(text);}
  function fromBase64(encoded){const text=atob(encoded),bytes=new Uint8Array(text.length);for(let i=0;i<text.length;i++)bytes[i]=text.charCodeAt(i);return bytes;}
  async function api(method,{query='',body}={}){
    const response=await fetch('/api/files'+query,{method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(30000)});
    let data=null;try{data=await response.json();}catch{}
    if(!response.ok||!data?.ok){const error=new Error(data?.error?.message||'측정 파일 보관함에 연결하지 못했습니다.');error.status=response.status;throw error;}
    return data;
  }
  /** startHost: start screen (before any file), exportHost: 결과 저장 panel, open(file): reopen a stored file in the app, notify(text, persistent). */
  function mount({startHost,exportHost,open,notify,parse,download}){
    const byId=id=>document.getElementById(id);
    startHost.insertAdjacentHTML('beforeend','<button class="btn" id="btnFileArchiveStart" type="button" hidden>📁 저장된 측정 파일 불러오기</button>');
    exportHost.insertAdjacentHTML('afterbegin','<section class="card" id="fileArchiveCard" hidden><h3>측정 파일 보관함</h3><p class="hint">올린 측정 파일은 자동으로 보관됩니다. 보관함에서 다시 불러오거나 삭제할 수 있습니다. 우리 기관 파일만 표시합니다(마스터는 전체).</p><button id="btnFileArchive" class="btn primary fullButton" type="button">보관함 열기</button></section>');
    document.body.insertAdjacentHTML('beforeend',`<dialog id="fileArchiveDialog" aria-labelledby="fileArchiveTitle"><div class="dialogHeader"><h2 id="fileArchiveTitle">측정 파일 보관함</h2><button class="btn" type="button" id="btnCloseFileArchive">닫기</button></div>
      <div class="resultDbFilter"><label>파일명 검색<input type="search" id="fileArchiveSearch" placeholder="예: 시화, 20261202" autocomplete="off"></label><button class="btn" type="button" id="btnFileArchiveReload">새로고침</button></div>
      <p class="hint" id="fileArchiveStatus" role="status" aria-live="polite"></p>
      <div class="resultDbTableWrap"><table class="resultDbTable"><thead><tr><th scope="col"><input type="checkbox" id="fileArchiveAll" aria-label="표시된 파일 모두 선택"></th><th scope="col">파일명</th><th scope="col" class="resultDbInst">기관</th><th scope="col">크기</th><th scope="col">저장 시각</th><th scope="col" aria-label="불러오기"></th></tr></thead><tbody id="fileArchiveRows"></tbody></table></div>
      <p class="hint">같은 내용의 파일은 한 번만 보관됩니다. 삭제한 파일은 되돌릴 수 없습니다(누적 결과 DB에 저장한 결과 행은 따로 남습니다).</p><div class="dialogFooter"><button class="btn" type="button" id="btnFileArchiveDelete" disabled>선택 삭제</button><button class="btn primary" type="button" id="btnFileArchiveStats" disabled>선택 파일 통계 분석</button></div></dialog>
      <dialog id="fileStatsDialog" aria-labelledby="fileStatsTitle"><div class="dialogHeader"><h2 id="fileStatsTitle">보관 파일 통계 분석</h2><button class="btn" type="button" id="btnCloseFileStats">닫기</button></div>
      <div class="resultDbFilter"><div class="resultDbQuick" role="group" aria-label="묶는 기준" id="fileStatsKeys"></div></div>
      <p class="hint" id="fileStatsStatus" role="status" aria-live="polite"></p>
      <div class="resultDbTableWrap"><table class="resultDbTable fileStatsTable"><thead><tr><th scope="col" id="fileStatsKeyHead">산단</th><th scope="col">파일</th><th scope="col">지점</th><th scope="col">합산농도 평균 (ppb)</th><th scope="col">최고 (ppb)</th><th scope="col">측정일</th><th scope="col">주요 성분 (평균 ppb)</th></tr></thead><tbody id="fileStatsRows"></tbody></table></div>
      <p class="hint">평균은 묶음 안 모든 측정 지점의 합산농도 평균입니다(0·음수·빈값 제외). 산단·지역·측정일은 파일명(예: 261202_김포 일반 상마)과 측정 좌표로 추정한 값이며, 스크리닝용 참고 통계입니다.</p>
      <div class="dialogFooter"><button class="btn" type="button" id="btnFileStatsCsv" disabled>CSV 저장</button></div></dialog>`);
    const dialog=byId('fileArchiveDialog'),status=byId('fileArchiveStatus'),tbody=byId('fileArchiveRows'),search=byId('fileArchiveSearch');
    let files=[],master=false,busy=false,enabled=false,loadToken=0;
    const statsDialog=byId('fileStatsDialog'),statsStatus=byId('fileStatsStatus'),summaryCache=new Map();
    let statsList=[],statsKey='complex',statsRows=[],statsNote='',placeIndex=null,statsToken=0;
    function index(){
      if(placeIndex)return placeIndex;
      try{placeIndex=MamoNameDraft.buildIndex(JSON.parse(document.getElementById('facData')?.textContent||'{}'));}catch{placeIndex=[];}
      return placeIndex;
    }
    byId('fileStatsKeys').innerHTML=MamoArchiveStats.KEYS.map(([key,label])=>`<button class="btn" type="button" data-key="${key}">${esc(label)}</button>`).join('');
    function renderStats(){
      const label=MamoArchiveStats.KEYS.find(([key])=>key===statsKey)[1].replace(/별$/,'');
      byId('fileStatsKeys').querySelectorAll('button').forEach(button=>{const on=button.dataset.key===statsKey;button.classList.toggle('primary',on);button.setAttribute('aria-pressed',String(on));});
      byId('fileStatsKeyHead').textContent=label;statsRows=MamoArchiveStats.group(statsList,statsKey);
      const peak=statsRows.reduce((m,r)=>Math.max(m,r.mean??0),0),f=MamoArchiveStats.fixed;
      byId('fileStatsRows').innerHTML=statsRows.map(r=>`<tr><td class="fileArchiveName" title="${esc(r.label)}">${esc(r.label)}</td><td class="num">${r.files}</td><td class="num">${r.points}</td><td class="fileStatsMean"><span class="fileStatsBar" style="width:${peak&&r.mean?Math.max(2,Math.round(r.mean/peak*100)):0}%"></span><b>${r.mean===null?'-':f(r.mean)}</b></td><td class="num">${r.max===null?'-':f(r.max)}</td><td>${r.from?esc(r.from===r.to?r.from:r.from+' ~ '+r.to):'미기록'}</td><td>${r.top.map(c=>esc(c.name)+' '+f(c.mean)).join(' · ')||'-'}</td></tr>`).join('')||'<tr><td colspan="7" class="resultDbEmpty">분석할 파일이 없습니다.</td></tr>';
      const points=statsList.reduce((sum,s)=>sum+s.pointCount,0);
      statsStatus.textContent=`파일 ${statsList.length}개 · 측정 지점 ${points}개 · ${label} ${statsRows.length}묶음${statsNote}`;
      byId('btnFileStatsCsv').disabled=!statsRows.length;
    }
    async function analyze(ids){
      const token=++statsToken,failed=[];statsList=[];statsNote='';byId('fileStatsRows').innerHTML='';byId('btnFileStatsCsv').disabled=true;statsDialog.showModal();
      for(let i=0;i<ids.length;i++){
        if(token!==statsToken||!statsDialog.open)return;
        statsStatus.textContent=`파일을 읽는 중… (${i+1}/${ids.length})`;
        let summary=summaryCache.get(ids[i]);
        if(!summary){
          const name=files.find(f=>f.id===ids[i])?.filename||ids[i];
          try{
            const {file}=await api('GET',{query:'?id='+encodeURIComponent(ids[i])});
            const parsed=await parse(new File([fromBase64(file.contentBase64)],file.filename,{type:'text/plain'}));
            summary=MamoArchiveStats.summarizeFile({id:ids[i],filename:file.filename,points:parsed.points,chemicals:parsed.chemicals,index:index()});
            summaryCache.set(ids[i],summary);
          }catch(error){failed.push(name);continue;}
        }
        statsList.push(summary);
      }
      if(token!==statsToken)return;
      statsNote=failed.length?` · 읽지 못해 제외한 파일 ${failed.length}개: ${failed.slice(0,3).join(', ')}${failed.length>3?' 등':''}`:'';
      renderStats();
    }
    byId('fileStatsKeys').addEventListener('click',event=>{const button=event.target.closest('button[data-key]');if(!button)return;statsKey=button.dataset.key;renderStats();});
    byId('btnCloseFileStats').onclick=()=>statsDialog.close();
    byId('btnFileStatsCsv').onclick=()=>{
      const label=MamoArchiveStats.KEYS.find(([key])=>key===statsKey)[1];
      download(new Blob(['\ufeff'+MamoArchiveStats.csv(statsRows,label.replace(/별$/,''))],{type:'text/csv;charset=utf-8'}),`MAMO_보관파일_통계_${label}_${new Date(Date.now()+9*3600e3).toISOString().slice(0,10).replace(/-/g,'')}.csv`);
    };
    const visible=()=>{const q=search.value.trim().toLowerCase();return q?files.filter(f=>f.filename.toLowerCase().includes(q)):files;};
    const selectedMine=()=>[...tbody.querySelectorAll('input[data-id][data-mine]:checked')].map(input=>input.dataset.id);
    function controls(){
      const mine=selectedMine().length,picked=tbody.querySelectorAll('input[data-id]:checked').length;byId('btnFileArchiveDelete').disabled=busy||!mine;
      byId('btnFileArchiveStats').disabled=busy||!picked;byId('btnFileArchiveStats').textContent=picked?`선택 파일 통계 분석 (${picked})`:'선택 파일 통계 분석';
      byId('btnFileArchiveDelete').textContent=mine?`선택 삭제 (${mine})`:'선택 삭제';
      tbody.querySelectorAll('button[data-open]').forEach(button=>button.disabled=busy);
    }
    function render(){
      dialog.classList.toggle('resultDbMaster',master);const list=visible();
      tbody.innerHTML=list.map(f=>`<tr><td><input type="checkbox" data-id="${esc(f.id)}"${f.mine?' data-mine':''} aria-label="${esc(f.filename)} 선택"></td><td class="fileArchiveName" title="${esc(f.filename)}">${esc(f.filename)}</td><td class="resultDbInst">${esc(f.institution)}</td><td>${esc(size(f.sizeBytes))}</td><td>${esc(new Date(f.createdAt).toLocaleString('ko-KR'))}</td><td><button class="btn" type="button" data-open="${esc(f.id)}">불러오기</button></td></tr>`).join('')
        ||`<tr><td colspan="6" class="resultDbEmpty">${files.length?'검색과 일치하는 파일이 없습니다.':'보관된 측정 파일이 없습니다. 측정 파일을 올리면 자동으로 보관됩니다.'}</td></tr>`;
      byId('fileArchiveAll').checked=false;controls();
    }
    async function load(){
      const token=++loadToken;busy=true;controls();status.textContent='불러오는 중…';
      try{
        const data=await api('GET');if(token!==loadToken)return;files=data.files;master=data.master;
        status.textContent=`보관된 파일 ${files.length}개${master?' · 마스터: 전체 기관 표시, 삭제는 마스터가 올린 파일만':''}${data.truncated?' · 최근 1,000개만 표시했습니다.':''}`;
      }catch(error){if(token!==loadToken)return;files=[];status.textContent=error.message;}
      finally{if(token===loadToken){busy=false;render();}}
    }
    function show(){dialog.showModal();load();}
    byId('btnFileArchive').onclick=show;byId('btnFileArchiveStart').onclick=show;
    byId('btnCloseFileArchive').onclick=()=>dialog.close();
    byId('btnFileArchiveReload').onclick=load;
    search.addEventListener('input',render);
    tbody.addEventListener('change',controls);
    byId('fileArchiveAll').onchange=event=>{tbody.querySelectorAll('input[data-id]').forEach(input=>input.checked=event.target.checked);controls();};
    tbody.addEventListener('click',async event=>{
      const button=event.target.closest('button[data-open]');if(!button||busy)return;
      busy=true;controls();status.textContent='파일을 내려받는 중…';
      try{
        const {file}=await api('GET',{query:'?id='+encodeURIComponent(button.dataset.open)});
        const restored=new File([fromBase64(file.contentBase64)],file.filename,{type:'text/plain'});
        dialog.close();await open(restored,{archived:true});
      }catch(error){status.textContent='불러오지 못했습니다. '+error.message;}
      finally{busy=false;controls();}
    });
    byId('btnFileArchiveStats').onclick=()=>{
      const ids=[...tbody.querySelectorAll('input[data-id]:checked')].map(input=>input.dataset.id);if(!ids.length||busy)return;
      if(ids.length>300){status.textContent='한 번에 300개까지 분석할 수 있습니다. 검색으로 범위를 좁혀 주세요.';return;}
      analyze(ids);
    };
    byId('btnFileArchiveDelete').onclick=async()=>{
      const ids=selectedMine();if(!ids.length||busy)return;const others=tbody.querySelectorAll('input[data-id]:checked').length-ids.length;
      if(!confirm(`선택한 측정 파일 ${ids.length}개를 보관함에서 삭제합니다.${others?` (다른 기관 파일 ${others}개는 삭제하지 않습니다)`:''} 되돌릴 수 없습니다. 계속할까요?`))return;
      busy=true;controls();let message;
      try{const data=await api('DELETE',{body:{ids}});data.deleted.forEach(id=>summaryCache.delete(id));message=`${data.deleted.length}개 파일을 삭제했습니다.`;}
      catch(error){message='삭제하지 못했습니다. '+error.message;}
      finally{busy=false;}
      await load();status.textContent=message+' '+status.textContent;
    };
    function setEnabled(on){
      enabled=Boolean(on);byId('fileArchiveCard').hidden=!enabled;byId('btnFileArchiveStart').hidden=!enabled;
      if(!enabled){files=[];tbody.innerHTML='';status.textContent='';summaryCache.clear();++statsToken;if(statsDialog.open)statsDialog.close();if(dialog.open)dialog.close();}
    }
    return {
      setEnabled,
      /** Save the original file right after it opened successfully. Never throws; reports through notify(). */
      async autoSave(file){
        if(!enabled)return null;
        if(file.size>MAX_BYTES){notify(`${file.name}: 3MB보다 커서 보관함에 자동 저장하지 않았습니다.`,true);return null;}
        try{
          const bytes=new Uint8Array(await file.arrayBuffer());
          const data=await api('POST',{body:{filename:file.name,contentBase64:toBase64(bytes)}});
          notify(data.duplicate?'이미 보관함에 있는 측정 파일입니다.':'측정 파일을 보관함에 자동 저장했습니다.');
          return data.file;
        }catch(error){notify('측정 파일을 보관함에 저장하지 못했습니다. '+error.message,true);return null;}
      },
      open:show
    };
  }
  globalThis.MamoFileArchive={mount,toBase64,fromBase64};
})();
