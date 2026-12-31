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
  /** Generic sort: nulls/blank always last; text compared in Korean order. */
  function sortBy(list,get,direction){
    const blank=v=>v===null||v===undefined||v==='';
    return list.slice().sort((a,b)=>{
      const x=get(a),y=get(b);
      if(blank(x)||blank(y))return blank(x)-blank(y);
      return (typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'ko'))*direction;
    });
  }
  /** Sortable header cells: <th><button data-sort="key">label ▲</button></th> */
  function headCells(columns,sort){
    return columns.map(c=>c.key?`<th scope="col"${c.cls?` class="${c.cls}"`:''} aria-sort="${sort.key===c.key?(sort.direction>0?'ascending':'descending'):'none'}"><button type="button" class="sortButton" data-sort="${c.key}" title="${esc(c.label)} 기준 정렬">${esc(c.label)}<span aria-hidden="true">${sort.key===c.key?(sort.direction>0?' ▲':' ▼'):''}</span></button></th>`:`<th scope="col"${c.cls?` class="${c.cls}"`:''}${c.aria?` aria-label="${esc(c.aria)}"`:''}>${c.html||esc(c.label||'')}</th>`).join('');
  }
  /** startHost: start screen (before any file), exportHost: 결과 저장 panel, open(file): reopen a stored file in the app, notify(text, persistent). */
  function mount({startHost,exportHost,open,notify,parse,download}){
    const byId=id=>document.getElementById(id);
    startHost.insertAdjacentHTML('beforeend','<button class="btn" id="btnFileArchiveStart" type="button" hidden>📁 저장된 측정 파일 불러오기</button>');
    exportHost.insertAdjacentHTML('afterbegin','<section class="card" id="fileArchiveCard" hidden><h3>측정 파일 보관함</h3><p class="hint">올린 측정 파일은 자동으로 보관됩니다. 보관함에서 다시 불러오거나 삭제하고, 여러 파일을 골라 통계를 볼 수 있습니다. 우리 기관 파일만 표시합니다(마스터는 전체).</p><button id="btnFileArchive" class="btn primary fullButton" type="button">보관함 열기</button></section>');
    document.body.insertAdjacentHTML('beforeend',`<dialog id="fileArchiveDialog" aria-labelledby="fileArchiveTitle"><div class="dialogHeader"><h2 id="fileArchiveTitle">측정 파일 보관함</h2><button class="btn" type="button" id="btnCloseFileArchive">닫기</button></div>
      <div class="resultDbFilter"><label>파일명 검색<input type="search" id="fileArchiveSearch" placeholder="예: 시화, 261202" autocomplete="off"></label><button class="btn" type="button" id="btnFileArchiveReload">새로고침</button></div>
      <p class="hint" id="fileArchiveStatus" role="status" aria-live="polite"></p>
      <div class="resultDbTableWrap"><table class="resultDbTable"><thead><tr id="fileArchiveHead"></tr></thead><tbody id="fileArchiveRows"></tbody></table></div>
      <p class="hint">측정일은 파일명 앞의 날짜(예: 261202_김포 일반 상마)에서 읽습니다. 열 제목을 누르면 그 기준으로 정렬합니다. 같은 내용의 파일은 한 번만 보관되며, 삭제한 파일은 되돌릴 수 없습니다(누적 결과 DB에 저장한 결과 행은 따로 남습니다).</p><div class="dialogFooter"><button class="btn" type="button" id="btnFileArchiveDelete" disabled>선택 삭제</button><button class="btn primary" type="button" id="btnFileArchiveStats" disabled>선택 파일 통계 분석</button></div></dialog>
      <dialog id="fileStatsDialog" aria-labelledby="fileStatsTitle"><div class="dialogHeader"><h2 id="fileStatsTitle">보관 파일 통계 분석</h2><button class="btn" type="button" id="btnCloseFileStats">닫기</button></div>
      <div class="fileStatsCards" id="fileStatsCards"></div>
      <div class="resultDbFilter"><div class="resultDbQuick" role="group" aria-label="보는 기준" id="fileStatsKeys"></div></div>
      <p class="hint" id="fileStatsStatus" role="status" aria-live="polite"></p>
      <div class="resultDbTableWrap"><table class="resultDbTable fileStatsTable"><thead><tr id="fileStatsHead"></tr></thead><tbody id="fileStatsRows"></tbody></table></div>
      <p class="hint">통계는 묶음 안 모든 측정 지점의 합산농도로 계산합니다(0·음수·빈값 제외). 상위 10% 기준은 90백분위 값입니다. 산단·지역·측정일은 파일명과 측정 좌표로 추정한 값이며, 스크리닝용 참고 통계입니다. 열 제목을 누르면 정렬합니다.</p>
      <div class="dialogFooter"><button class="btn" type="button" id="btnFileStatsCsv" disabled>CSV 저장</button></div></dialog>`);
    const dialog=byId('fileArchiveDialog'),status=byId('fileArchiveStatus'),tbody=byId('fileArchiveRows'),search=byId('fileArchiveSearch');
    let files=[],master=false,busy=false,enabled=false,loadToken=0;
    const picked=new Set();
    // Default: newest measurement date first (files without a date in the name go last, newest upload first).
    const DEFAULT_SORT={key:'measured',direction:-1};
    let sort={...DEFAULT_SORT};
    const LIST_COLUMNS=[
      {html:'<input type="checkbox" id="fileArchiveAll" aria-label="표시된 파일 모두 선택">'},
      {key:'measured',label:'측정일',get:f=>f.measured},{key:'filename',label:'파일명',get:f=>f.filename},
      {key:'institution',label:'기관',cls:'resultDbInst',get:f=>f.institution},{key:'sizeBytes',label:'크기',get:f=>f.sizeBytes},
      {key:'createdAt',label:'저장 시각',get:f=>f.createdAt},{aria:'불러오기·삭제'}
    ];

    /* ---------- 통계 분석 ---------- */
    const statsDialog=byId('fileStatsDialog'),statsStatus=byId('fileStatsStatus'),summaryCache=new Map(),f1=MamoArchiveStats.fixed;
    const VIEWS=[...MamoArchiveStats.KEYS,['component','성분별']];
    let statsList=[],statsKey='complex',statsRows=[],statsSort=null,statsNote='',placeIndex=null,statsToken=0;
    function index(){
      if(placeIndex)return placeIndex;
      try{placeIndex=MamoNameDraft.buildIndex(JSON.parse(document.getElementById('facData')?.textContent||'{}'));}catch{placeIndex=[];}
      return placeIndex;
    }
    const num=v=>v===null||v===undefined?'-':f1(v);
    const bar=(value,peak)=>`<span class="fileStatsBar" style="width:${peak&&value?Math.max(2,Math.round(value/peak*100)):0}%"></span><b>${num(value)}</b>`;
    function statsColumns(label){
      if(statsKey==='component')return [
        {key:'name',label:'성분',get:r=>r.name,cell:r=>esc(r.name),cls:'fileArchiveName'},
        {key:'mean',label:'평균 (ppb)',get:r=>r.mean,cell:(r,peak)=>bar(r.mean,peak),cls:'fileStatsMean'},
        {key:'max',label:'최고 (ppb)',get:r=>r.max,cell:r=>num(r.max),cls:'num'},
        {key:'detected',label:'검출 지점',get:r=>r.detected,cell:r=>r.detected,cls:'num'},
        {key:'rate',label:'검출률',get:r=>r.rate,cell:r=>r.rate===null?'-':f1(r.rate*100)+'%',cls:'num'},
        {key:'files',label:'파일',get:r=>r.files,cell:r=>r.files,cls:'num'}];
      return [
        {key:'label',label,get:r=>r.label,cell:r=>esc(r.label),cls:'fileArchiveName'},
        {key:'files',label:'파일',get:r=>r.files,cell:r=>r.files,cls:'num'},
        {key:'points',label:'지점',get:r=>r.points,cell:r=>r.points,cls:'num'},
        {key:'mean',label:'합산농도 평균 (ppb)',get:r=>r.mean,cell:(r,peak)=>bar(r.mean,peak),cls:'fileStatsMean'},
        {key:'sd',label:'표준편차',get:r=>r.sd,cell:r=>num(r.sd),cls:'num'},
        {key:'median',label:'중앙값',get:r=>r.median,cell:r=>num(r.median),cls:'num'},
        {key:'p90',label:'상위 10% 기준',get:r=>r.p90,cell:r=>num(r.p90),cls:'num'},
        {key:'max',label:'최고 (ppb)',get:r=>r.max,cell:r=>num(r.max),cls:'num'},
        {key:'from',label:'측정일',get:r=>r.from,cell:r=>r.from?esc(r.from===r.to?r.from:r.from+' ~ '+r.to):'미기록'},
        {label:'주요 성분 (평균 ppb)',cell:r=>r.top.map(c=>esc(c.name)+' '+f1(c.mean)).join(' · ')||'-'}];
    }
    function renderCards(){
      const o=MamoArchiveStats.overall(statsList);
      const card=(k,v,sub='')=>`<div class="stat"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div>${sub?`<div class="fileStatsSub" title="${esc(sub)}">${esc(sub)}</div>`:''}</div>`;
      byId('fileStatsCards').innerHTML=statsList.length?[
        card('파일 · 측정 지점',`${o.files}개 · ${o.points.toLocaleString('ko-KR')}개`,o.from?(o.from===o.to?o.from:`${o.from} ~ ${o.to}`):'측정일 미기록'),
        card('전체 평균 (ppb)',num(o.mean),'표준편차 '+num(o.sd)),
        card('중앙값 (ppb)',num(o.median)),
        card('상위 10% 기준 (ppb)',num(o.p90),'90백분위'),
        card('최고 (ppb)',num(o.max),o.maxFile||'')].join(''):'';
    }
    function renderStats(){
      const viewLabel=VIEWS.find(([key])=>key===statsKey)[1],label=viewLabel.replace(/별$/,'');
      byId('fileStatsKeys').querySelectorAll('button').forEach(button=>{const on=button.dataset.key===statsKey;button.classList.toggle('primary',on);button.setAttribute('aria-pressed',String(on));});
      const columns=statsColumns(label);
      statsRows=statsKey==='component'?MamoArchiveStats.components(statsList):MamoArchiveStats.group(statsList,statsKey);
      if(statsSort){const column=columns.find(c=>c.key===statsSort.key);if(column)statsRows=sortBy(statsRows,column.get,statsSort.direction);}
      byId('fileStatsHead').innerHTML=headCells(columns,statsSort||{});
      const peak=statsRows.reduce((m,r)=>Math.max(m,r.mean??0),0);
      byId('fileStatsRows').innerHTML=statsRows.map(r=>`<tr>${columns.map(c=>`<td${c.cls?` class="${c.cls}"`:''}${c.cls==='fileArchiveName'?` title="${c.cell(r)}"`:''}>${c.cell(r,peak)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${columns.length}" class="resultDbEmpty">분석할 자료가 없습니다.</td></tr>`;
      statsStatus.textContent=`${label} ${statsRows.length}${statsKey==='component'?'종':'묶음'}${statsSort?'':statsKey==='month'||statsKey==='date'?' · 날짜순':' · 평균 높은 순'}${statsNote}`;
      byId('btnFileStatsCsv').disabled=!statsRows.length;
    }
    byId('fileStatsKeys').innerHTML=VIEWS.map(([key,label])=>`<button class="btn" type="button" data-key="${key}">${esc(label)}</button>`).join('');
    async function analyze(ids){
      const token=++statsToken,failed=[];statsList=[];statsNote='';statsSort=null;byId('fileStatsRows').innerHTML='';byId('fileStatsCards').innerHTML='';byId('btnFileStatsCsv').disabled=true;statsDialog.showModal();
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
      renderCards();renderStats();
    }
    byId('fileStatsKeys').addEventListener('click',event=>{const button=event.target.closest('button[data-key]');if(!button)return;statsKey=button.dataset.key;statsSort=null;renderStats();});
    byId('fileStatsHead').addEventListener('click',event=>{
      const button=event.target.closest('button[data-sort]');if(!button)return;const key=button.dataset.sort;
      // First click: numbers high→low, text A→Z; clicking again reverses.
      statsSort=statsSort?.key===key?{key,direction:-statsSort.direction}:{key,direction:key==='label'||key==='name'||key==='from'?1:-1};renderStats();
    });
    byId('btnCloseFileStats').onclick=()=>statsDialog.close();
    byId('btnFileStatsCsv').onclick=()=>{
      const label=VIEWS.find(([key])=>key===statsKey)[1];
      const text=statsKey==='component'?MamoArchiveStats.componentsCsv(statsRows):MamoArchiveStats.csv(statsRows,label.replace(/별$/,''));
      download(new Blob(['﻿'+text],{type:'text/csv;charset=utf-8'}),`대기오염분석_보관파일_통계_${label}_${new Date(Date.now()+9*3600e3).toISOString().slice(0,10).replace(/-/g,'')}.csv`);
    };

    /* ---------- 보관함 목록 ---------- */
    function visible(){
      const q=search.value.trim().toLowerCase(),list=q?files.filter(f=>f.filename.toLowerCase().includes(q)):files;
      const column=LIST_COLUMNS.find(c=>c.key===sort.key);
      // createdAt (newest first) breaks ties and orders files that have no measurement date.
      return sortBy(sortBy(list,f=>f.createdAt,-1),column.get,sort.direction);
    }
    const pickedFiles=()=>files.filter(f=>picked.has(f.id));
    function controls(){
      const all=pickedFiles(),mine=all.filter(f=>f.mine).length;
      byId('btnFileArchiveDelete').disabled=busy||!mine;byId('btnFileArchiveDelete').textContent=mine?`선택 삭제 (${mine})`:'선택 삭제';
      byId('btnFileArchiveStats').disabled=busy||!all.length;byId('btnFileArchiveStats').textContent=all.length?`선택 파일 통계 분석 (${all.length})`:'선택 파일 통계 분석';
      tbody.querySelectorAll('button').forEach(button=>button.disabled=busy);
      const boxes=[...tbody.querySelectorAll('input[data-id]')],head=byId('fileArchiveAll');
      if(head){const on=boxes.filter(b=>b.checked).length;head.checked=boxes.length>0&&on===boxes.length;head.indeterminate=on>0&&on<boxes.length;}
    }
    function render(){
      dialog.classList.toggle('resultDbMaster',master);const list=visible();
      byId('fileArchiveHead').innerHTML=headCells(LIST_COLUMNS,sort);
      tbody.innerHTML=list.map(f=>`<tr><td><input type="checkbox" data-id="${esc(f.id)}"${picked.has(f.id)?' checked':''} aria-label="${esc(f.filename)} 선택"></td><td>${f.measured?esc(f.measured):'<span class="fileArchiveNoDate">미기록</span>'}</td><td class="fileArchiveName" title="${esc(f.filename)}">${esc(f.filename)}</td><td class="resultDbInst">${esc(f.institution)}</td><td class="num">${esc(size(f.sizeBytes))}</td><td>${esc(new Date(f.createdAt).toLocaleString('ko-KR'))}</td><td class="fileArchiveActions"><button class="btn" type="button" data-open="${esc(f.id)}">불러오기</button>${f.mine?`<button class="btn dangerText" type="button" data-delete="${esc(f.id)}" aria-label="${esc(f.filename)} 삭제">삭제</button>`:''}</td></tr>`).join('')
        ||`<tr><td colspan="7" class="resultDbEmpty">${files.length?'검색과 일치하는 파일이 없습니다.':'보관된 측정 파일이 없습니다. 측정 파일을 올리면 자동으로 보관됩니다.'}</td></tr>`;
      controls();
    }
    async function load(){
      const token=++loadToken;busy=true;controls();status.textContent='불러오는 중…';
      try{
        const data=await api('GET');if(token!==loadToken)return;
        files=data.files.map(f=>({...f,measured:MamoNameDraft.parseFilename(f.filename).date}));master=data.master;
        const ids=new Set(files.map(f=>f.id));for(const id of [...picked])if(!ids.has(id))picked.delete(id);
        status.textContent=`보관된 파일 ${files.length}개${master?' · 마스터: 전체 기관 표시, 삭제는 마스터가 올린 파일만':''}${data.truncated?' · 최근 1,000개만 표시했습니다.':''}`;
      }catch(error){if(token!==loadToken)return;files=[];picked.clear();status.textContent=error.message;}
      finally{if(token===loadToken){busy=false;render();}}
    }
    async function remove(ids,others=0){
      if(!ids.length||busy)return;
      const single=ids.length===1?files.find(f=>f.id===ids[0])?.filename:null;
      if(!confirm(`${single?`‘${single}’ 파일을`:`선택한 측정 파일 ${ids.length}개를`} 보관함에서 삭제합니다.${others?` (다른 기관 파일 ${others}개는 삭제하지 않습니다)`:''} 되돌릴 수 없습니다. 계속할까요?`))return;
      busy=true;controls();let message;
      try{const data=await api('DELETE',{body:{ids}});data.deleted.forEach(id=>{summaryCache.delete(id);picked.delete(id);});message=`${data.deleted.length}개 파일을 삭제했습니다.`;}
      catch(error){message='삭제하지 못했습니다. '+error.message;}
      finally{busy=false;}
      await load();status.textContent=message+' '+status.textContent;
    }
    function show(){dialog.showModal();load();}
    byId('btnFileArchive').onclick=show;byId('btnFileArchiveStart').onclick=show;
    byId('btnCloseFileArchive').onclick=()=>dialog.close();
    byId('btnFileArchiveReload').onclick=load;
    search.addEventListener('input',render);
    byId('fileArchiveHead').addEventListener('click',event=>{
      const button=event.target.closest('button[data-sort]');if(!button)return;const key=button.dataset.sort;
      sort=sort.key===key?{key,direction:-sort.direction}:{key,direction:key==='filename'||key==='institution'?1:-1};render();
    });
    byId('fileArchiveHead').addEventListener('change',event=>{
      if(event.target.id!=='fileArchiveAll')return;
      tbody.querySelectorAll('input[data-id]').forEach(input=>{input.checked=event.target.checked;if(input.checked)picked.add(input.dataset.id);else picked.delete(input.dataset.id);});controls();
    });
    tbody.addEventListener('change',event=>{
      const input=event.target.closest('input[data-id]');if(!input)return;
      if(input.checked)picked.add(input.dataset.id);else picked.delete(input.dataset.id);controls();
    });
    tbody.addEventListener('click',async event=>{
      const del=event.target.closest('button[data-delete]');if(del){remove([del.dataset.delete]);return;}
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
      // Analyse in the order shown on screen.
      const ids=visible().filter(f=>picked.has(f.id)).map(f=>f.id),hidden=pickedFiles().length-ids.length;if(busy)return;
      if(!ids.length){status.textContent='선택한 파일이 검색 결과에 없습니다. 검색어를 지우거나 다시 선택하세요.';return;}
      if(ids.length>300){status.textContent='한 번에 300개까지 분석할 수 있습니다. 검색으로 범위를 좁혀 주세요.';return;}
      if(hidden)status.textContent=`검색 결과에 보이는 ${ids.length}개만 분석합니다(선택했지만 가려진 파일 ${hidden}개 제외).`;
      analyze(ids);
    };
    byId('btnFileArchiveDelete').onclick=()=>{const all=pickedFiles(),mine=all.filter(f=>f.mine).map(f=>f.id);remove(mine,all.length-mine.length);};
    function setEnabled(on){
      enabled=Boolean(on);byId('fileArchiveCard').hidden=!enabled;byId('btnFileArchiveStart').hidden=!enabled;
      if(!enabled){files=[];picked.clear();sort={...DEFAULT_SORT};tbody.innerHTML='';status.textContent='';summaryCache.clear();++statsToken;if(statsDialog.open)statsDialog.close();if(dialog.open)dialog.close();}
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
  globalThis.MamoFileArchive={mount,toBase64,fromBase64,sortBy};
})();
