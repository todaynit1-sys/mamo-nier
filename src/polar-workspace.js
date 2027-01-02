/* 바람과 농도 그림 화면: 폴라플롯·오염장미·바람장미·사업장 중심. 지금 연 파일 하나, 또는 보관함에서 고른 여러 파일로 그린다.
   바람은 측정 파일의 바람 열을 먼저 쓰고, 없으면 기상청 AWS 10분 평균을 측정 시각에 붙인다. 지도 분석에 쓰는 바람 설정은 바꾸지 않는다.
   계산과 그림은 모두 src/polar.js가 하고, 여기서는 고르기·바람 조회·표·저장을 맡는다. */
(() => {
  'use strict';
  const polar=MamoPolar;
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const LEAD={
    polar:'풍향과 풍속마다의 값을 색으로 보여 줍니다. 어느 쪽에서, 얼마나 센 바람이 불 때 높았는지 찾을 때 씁니다.',
    rose:'풍향마다의 값을 막대 길이로 비교합니다. 어느 쪽에서 바람이 불 때 평소보다 높았는지 봅니다.',
    wind:'측정하는 동안 어느 쪽에서 얼마나 센 바람이 불었는지 보여 줍니다.',
    around:'고른 사업장(지점)에서 본 방향과 거리마다의 값을 보여 줍니다. 바람이 불어가는 쪽이 높은지 확인할 때 씁니다.'};
  const FILE={polar:'polar_plot',rose:'pollution_rose',wind:'wind_rose',around:'around_site'};
  // 그 파일에만 해당하는 오류. 그 밖의 오류(인증·한도·연결)는 다른 파일도 마찬가지이므로 조회를 멈춘다.
  const FILE_ERRORS=['no-data','invalid-time','future-time','range-too-long'];
  const WIDTH=640,FEW_DIRECTIONS=8,FAR_KM=5,REACH_KM=polar.RADII.at(-1)/1000;
  const sourceList=()=>polar.SOURCES.map(s=>`<li><a href="${s.url}" target="_blank" rel="noopener">${esc(s.label)}</a>: ${esc(s.name)}. ${esc(s.status)}.</li>`).join('');

  /** 보고서에 넣는 그림과 읽은 값. 넣은 그림이 없으면 빈 글자. first: 첫 그림의 번호. */
  function report(figures,heading,first){
    if(!figures.length)return '';
    return `<h2 class="pageBreak">${esc(heading)}</h2>${figures.map((f,i)=>`<figure class="windFigure">${f.svg}<figcaption>그림 ${first+i}. ${esc(f.title)}. ${esc(f.lines.join(' · '))}</figcaption></figure><table class="conditions"><tbody>${f.facts.map(([label,value,sub])=>`<tr><th scope="row">${esc(label)}</th><td>${esc([value,sub].filter(Boolean).join(' / '))}</td></tr>`).join('')}</tbody></table>`).join('')}<p class="note">${esc(polar.LIMITATION)}</p><ul>${sourceList()}</ul>`;
  }
  /** 조건 JSON에 남기는 기록. */
  const record=figures=>figures.map(f=>({title:f.title,...f.record}));
  const summaryText=figures=>figures.length?figures.map(f=>f.title).join(', '):'보고서에 넣은 그림 없음';

  /** getContext(): 지금 연 파일 {points,chemicals,units,rawRows,filename,sample,key,station,candidates()} 또는 null.
      facilities(many): [{name,lat,lon,addr}](many면 전국), stationsNear(lat,lon): 가까운 순 관측소, loadWind(station,range,signal): /api/kma 응답, png(svg,배율): Blob. */
  function mount({host,quickAnchor,getContext,facilities,stationsNear,loadWind,png,download,csv,stem}){
    const byId=id=>document.getElementById(id);
    quickAnchor.insertAdjacentHTML('afterend','<button id="btnWindQuick" class="btn" type="button" title="풍향·풍속별 농도 그림 그리기">폴라플롯</button>');
    host.insertAdjacentHTML('beforeend',`<section class="card" id="windCard" aria-labelledby="windCardTitle" hidden><h3 id="windCardTitle">바람과 농도 그림</h3><p class="hint">측정 시각마다 바람을 붙여, 어느 바람이 불 때 농도가 높았는지 그립니다.</p><div class="windChoices">${polar.KINDS.map(([id,label])=>`<button class="btn" type="button" data-kind="${id}">${label}</button>`).join('')}</div></section>`);
    document.body.insertAdjacentHTML('beforeend',`<dialog id="windDialog" aria-labelledby="windTitle"><div class="dialogHeader"><div><h2 id="windTitle">바람과 농도 그림</h2><p class="hint" id="windWhat"></p></div><button class="btn" type="button" id="btnCloseWind">닫기</button></div>
      <div class="workspaceTabs fileStatsTabs" role="tablist" aria-label="그림 종류" id="windTabs">${polar.KINDS.map(([id,label])=>`<button type="button" role="tab" id="windTab-${id}" data-kind="${id}" aria-controls="windPanel">${label}</button>`).join('')}</div>
      <div id="windPanel" role="tabpanel"><p class="hint" id="windLead"></p>
      <div class="resultDbFilter" id="windFilter"><label data-for="polar rose around">성분<select id="windItem"></select></label>
        <label data-for="polar rose around">보여 줄 값<select id="windStat">${polar.STATS.map(s=>`<option value="${s.id}">${s.label}</option>`).join('')}</select></label>
        <label id="windSourceBox">바람<select id="windSource"><option value="file">측정 파일의 바람</option><option value="kma">기상청 AWS 10분 평균</option></select></label>
        <label id="windDateBox">측정일<input type="date" id="windDate"></label>
        <label data-for="around" class="windWide">중심<select id="windCenter"></select></label>
        <label data-for="around">범위<select id="windRadius"><option value="0">자동</option>${polar.RADII.map(r=>`<option value="${r}">${polar.far(r)}</option>`).join('')}</select></label>
        <label data-for="around" class="windWide">사업장 찾기<span class="windFind"><input type="search" id="windFind" placeholder="이름 또는 주소" autocomplete="off"><button class="btn" type="button" id="btnWindFind">찾기</button></span></label></div>
      <p class="hint" id="windStatus" role="status" aria-live="polite"></p><button class="btn" type="button" id="btnWindRetry">바람 다시 조회</button>
      <div id="windBody"><div class="windGrid"><div class="windPlot" id="windPlot"></div><div><div class="fileStatsCards" id="windCards"></div><div class="hint" id="windNotice"></div></div></div>
        <details class="fileStatsDaily" id="windTableBox"><summary>표로 보기</summary><div class="resultDbTableWrap"><table class="resultDbTable windTable"><thead><tr id="windHead"></tr></thead><tbody id="windRows"></tbody></table></div></details></div>
      <details class="fileStatsDaily"><summary>계산 방법과 근거</summary><div class="hint" id="windHelp"><p>풍향은 바람이 불어오는 방향입니다. 측정 파일에 바람 열이 있으면 그 값을 쓰고, 없으면 가까운 기상청 자동기상관측소(AWS)의 10분 평균을 측정 시각에 맞춰 붙입니다. 풍속 ${polar.CALM} m/s 이하는 기상청 기준의 정온이라 방향을 따지지 않고 따로 셉니다.</p>
        <p><b>폴라플롯</b>의 색은 풍향·풍속이 가까운 자료를 더 크게 본 평균입니다. 가까운 자료(풍향 ±11.25°, 풍속 ±0.5 m/s)가 ${polar.MIN}개보다 적은 곳은 비우고 ${polar.FEW}개보다 적은 곳은 빗금을 칩니다. ‘가장 높은’ 자리는 ${polar.FEW}개 이상인 곳에서 먼저 찾습니다. R의 openair는 다른 평활식(GAM)을 쓰므로 색 경계가 똑같지는 않습니다. <b>상위 25%·10%에 든 비율</b>은 전체 값 가운데 높은 쪽 25%·10%가 그 바람일 때 얼마나 자주 나왔는지로, 한두 번의 아주 높은 값에 덜 끌려갑니다.</p>
        <p><b>사업장 중심</b>은 기상 자료와 상관없이 측정 위치의 방향과 거리로 그립니다. 풍하·풍상은 그때그때의 바람으로 나눈 ±45° 안의 평균입니다. 가운데에 둔 사업장이 배출원이라는 뜻은 아닙니다.</p><p>${esc(polar.LIMITATION)}</p><ul>${sourceList()}</ul></div></details></div>
      <div class="dialogFooter"><button class="btn" type="button" id="btnWindReport" aria-pressed="false">보고서에 넣기</button><button class="btn" type="button" id="btnWindData">측정값 CSV (바람 포함)</button><button class="btn" type="button" id="btnWindCsv">표 CSV</button><button class="btn" type="button" id="btnWindSvg">그림 SVG</button><button class="btn primary" type="button" id="btnWindPng">그림 PNG</button></div></dialog>`);
    const dialog=byId('windDialog'),plot=byId('windPlot'),tabs=[...byId('windTabs').children];
    const fresh=()=>({many:false,sample:false,runs:[],unread:[],notes:new Map(),candidates:[],station:null,kind:'polar',key:'',stat:'mean',source:'file',center:'',radius:0,words:[],matches:[],found:'',busy:'',error:''});
    // own: 지금 연 파일을 간추린 것(바람을 한 번 붙이면 창을 다시 열어도 그대로 쓴다). kept: 보고서에 넣기로 한 그림.
    let state=fresh(),session=0,controller=null,own=null,kept=[],shown=null,drawnWidth=0;

    /* ---------- 자료와 바람 ---------- */
    const stop=()=>{session++;controller?.abort();controller=new AbortController();return session;};
    function begin(values){const id=stop();state={...fresh(),...values};byId('windFind').value='';if(!dialog.open)dialog.showModal();byId('windPanel').scrollTop=0;return id;}
    const replace=(run,next)=>{state.runs=state.runs.map(r=>r===run?next:r);if(own?.run===run)own.run=next;return next;};
    const dateOf=filename=>MamoNameDraft.parseFilename(filename).date;
    /** 지금 연 측정 파일로 연다. */
    function openCurrent(kind='polar'){
      const context=getContext();if(!context)return;
      if(own?.points!==context.points)own={points:context.points,run:polar.run({...context,date:dateOf(context.filename)})};
      begin({kind,key:context.key,sample:context.sample,station:context.station,candidates:context.candidates(),runs:[own.run],source:own.run.file?'file':'kma'});
      attachWind();
    }
    /** 여러 파일을 세 개씩 나란히 처리한다. 창을 닫거나 다른 작업을 시작하면 멈춘다. */
    async function each(list,work,text){
      const id=session;let next=0,done=0;const say=()=>{state.busy=list.length>1?`${text} (${done}/${list.length})`:text;render();};
      const worker=async()=>{while(next<list.length&&!state.error){await work(list[next++],id);if(id!==session)return;done++;say();}};
      say();await Promise.all([worker(),worker(),worker()]);return id===session;
    }
    /** 보관함에서 고른 파일로 연다. files: [{id,filename}], read(id): {filename,points,chemicals,units,rawRows}. */
    async function openFiles(files,read){
      begin({many:true});const found=new Map();
      const done=await each(files,async file=>{try{const data=await read(file.id);found.set(file.id,polar.run({...data,id:file.id,date:dateOf(data.filename)}));}catch{state.unread.push(file.filename);}},'측정 파일을 읽는 중…');
      if(!done)return;
      state.runs=files.flatMap(file=>found.get(file.id)||[]);
      await attachWind();
    }
    const middle=values=>values.slice().sort((a,b)=>a-b)[values.length>>1];
    /** 지도 분석에서 이미 쓴 관측소를 먼저, 그다음 가까운 다섯 곳. */
    function stationsFor(run){const near=stationsNear(middle(run.lat),middle(run.lon)),first=near.find(s=>s.stn===state.station);return [...(first?[first]:[]),...near.filter(s=>s!==first).slice(0,5)];}
    async function attachWind(){
      state.error='';state.notes.clear();
      const todo=state.sample?[]:state.runs.filter(run=>!polar.windsOf(run,state.source));
      const done=!todo.length||await each(todo,async(run,id)=>{
        try{
          const range=polar.rangeOf(run);if(!range)throw MamoWeather.fail('invalid-time','측정일이나 시각을 알 수 없습니다.');
          const signal=controller.signal,found=await MamoWeather.firstMinutes(stationsFor(run),station=>loadWind(station,range,signal));
          if(id===session)replace(run,polar.attach(run,found));
        }catch(error){
          if(id!==session||error.name==='AbortError')return;
          const message=error.name==='WeatherError'?error.message:'기상청 바람을 붙이지 못했습니다. 다시 조회하세요.';
          if(FILE_ERRORS.includes(error.code))state.notes.set(run,message);else state.error=message;
        }
      },'기상청 바람을 붙이는 중…');
      if(done){state.busy='';render();}
    }

    /* ---------- 중심 고르기 ---------- */
    const placeId=place=>[place.lat,place.lon,place.name].join('|');
    let nearby={key:'',list:[]};
    /** 사업장을 가까운 순으로. 지도에서 고른 지역이 측정 지역과 달라 그릴 수 있는 거리에 한 곳도 없으면 전국에서 찾는다. */
    function nearest(peak){
      const sorted=all=>facilities(all).map(f=>({...f,distance:MamoAir.distanceKm(peak,f)})).sort((a,b)=>a.distance-b.distance),list=sorted(state.many);
      return state.many||list[0]?.distance<=REACH_KM?list:sorted(true);
    }
    function centerGroups(list){
      const peak=list.reduce((a,b)=>b.value>a.value?b:a),key=[state.many,peak.lat,peak.lon].join('|');
      if(nearby.key!==key){nearby={key,list:nearest(peak)};search();}
      const place=({name,lat,lon,distance},note)=>({id:placeId({name,lat,lon}),name,lat,lon,text:name+(note??(distance===undefined?'':` · ${polar.far(distance*1000)}`))});
      return [[`찾은 사업장 (최고 농도 지점에서의 거리)`,state.matches.map(f=>place(f))],['지도 분석의 배출원 후보',state.candidates.map(f=>place(f))],['최고 농도 지점에서 가까운 사업장',nearby.list.slice(0,12).filter(f=>f.distance<=REACH_KM).map(f=>place(f))],
        ['측정 자료',[{id:'peak',name:'최고 농도 지점',lat:peak.lat,lon:peak.lon,text:'최고 농도 지점'},{id:'middle',name:'측정 구역 가운데',lat:middle(list.map(p=>p.lat)),lon:middle(list.map(p=>p.lon)),text:'측정 구역 가운데'}]]].filter(([,places])=>places.length);
    }
    /** 이름·주소에 찾는 말이 모두 든 사업장을 가까운 순으로. */
    function search(){state.matches=state.words.length?nearby.list.filter(f=>state.words.every(word=>`${f.name} ${f.addr||''}`.toLowerCase().includes(word))).slice(0,30):[];}
    function find(){
      state.words=byId('windFind').value.trim().toLowerCase().split(/\s+/).filter(Boolean);search();
      state.found=!state.words.length?'':state.matches.length?`사업장 ${state.matches.length===30?'30곳 이상':state.matches.length+'곳'}을 찾아 가장 가까운 곳을 중심에 놓았습니다. 다른 곳은 ‘중심’에서 고르세요.`:'이름이나 주소가 맞는 사업장이 없습니다.';
      if(state.matches.length)state.center=placeId(state.matches[0]);
      render();
    }

    /* ---------- 그리기 ---------- */
    /** 지금 고른 조건의 그림 재료. 그릴 수 없으면 list가 비어 있다. */
    function material(){
      const {kind,source}=state,around=kind==='around',columns=polar.columnsOf(state.runs);
      if(!columns.some(c=>c.key===state.key))state.key=columns[0]?.key||'';
      if(state.busy)return {kind,columns};
      const column=columns.find(c=>c.key===state.key),has=run=>kind==='wind'||run.columns.some(c=>c.key===state.key);
      const without=state.runs.filter(run=>!has(run)),windless=state.runs.filter(run=>has(run)&&!polar.windsOf(run,source)),used=state.runs.filter(run=>has(run)&&(around||polar.windsOf(run,source)));
      const list=polar.samples(used,kind==='wind'?null:state.key,source),groups=around&&list.length?centerGroups(list):[],places=groups.flatMap(([,group])=>group),center=places.find(p=>p.id===state.center)||places[0];
      if(center)state.center=center.id;
      return {kind,columns,column,without,windless,used,list,groups,center,options:{label:column?.label,unit:column?.unit,stat:polar.STATS.find(s=>s.id===state.stat),lines:used.length?polar.sourceLines(used,source):[],sample:state.sample,center:center&&{name:center.name,lat:center.lat,lon:center.lon},radius:state.radius||null}};
    }
    /** 측정일을 직접 고르면 기상청 바람을 붙일 수 있는 파일인지. */
    const needsDate=run=>run.source!=='time'&&polar.redate(run,'2000-01-01').source==='date';
    function whyEmpty(m,figure){
      const run=state.runs[0];
      if(!state.runs.length)return '그릴 수 있는 측정 파일이 없습니다.';
      if(!m.used.length&&!m.windless.length)return '이 성분의 값이 있는 파일이 없습니다.';
      if(figure?.empty)return `‘${m.center.name}’에서 ${polar.far(figure.radius)} 안에 자료가 ${polar.MIN}개 이상 모인 칸이 없습니다. 가장 가까운 측정 지점은 ${polar.far(figure.nearest)} 떨어져 있습니다. 범위를 넓히거나 다른 중심을 고르세요.`;
      if(m.used.length)return `같은 바람의 자료가 ${polar.MIN}개보다 적어 그릴 수 없습니다.`;
      const other=' ‘사업장 중심’은 바람 없이도 그릴 수 있습니다.';
      if(state.error)return state.error+other;
      if(!state.many&&!run.source)return (needsDate(run)?'파일에서 측정일을 찾지 못했습니다. 위에서 측정일을 고르면 기상청 바람을 붙여 그립니다.':'측정 시각을 읽을 수 없어 기상청 바람을 붙일 수 없습니다.')+other;
      return (state.many?'바람을 붙인 파일이 없습니다. ':'')+([...state.notes.values()][0]||'바람 자료가 없습니다.')+other;
    }
    const some=(names,n=3)=>names.slice(0,n).join(', ')+(names.length>n?` 외 ${names.length-n}개`:'');
    /** 그림을 읽을 때 조심할 점. */
    function cautions(m,figure){
      const list=[],stations=m.used.filter(run=>!(state.source==='file'&&run.file)&&run.station),far=stations.reduce((max,run)=>Math.max(max,run.station.dist||0),0);
      if(['polar','rose'].includes(m.kind)&&figure.coverage<FEW_DIRECTIONS)list.push(`16방위 가운데 ${figure.coverage}방위의 바람만 들어 있습니다. 빈 방향은 농도가 낮은 것이 아니라 자료가 없는 것입니다.${state.many?'':' 보관함에서 같은 구역의 다른 날 파일을 여러 개 골라 함께 그리면 더 많은 방향을 볼 수 있습니다.'}`);
      if(m.used.length>1&&figure.peakFiles===1)list.push(`${m.kind==='around'?'가장 높은 곳':'가장 높은 바람'}의 자료가 파일 1개에서만 나왔습니다. 그날만의 일일 수 있으니 다른 날에도 되풀이되는지 확인하세요.`);
      if(far>FAR_KM)list.push(`기상청 관측소가 측정 구역에서 ${stations.length>1?'멀게는 ':''}${far.toFixed(1)} km 떨어져 있어 현장의 바람과 다를 수 있습니다.`);
      if(!state.sample&&stations.length<m.used.length&&m.used.some(run=>run.file))list.push('파일의 바람이 차에 단 풍향풍속계의 값이면, 달리는 동안의 값은 실제 바람과 다를 수 있습니다.');
      const why=run=>state.notes.get(run)||state.error;
      if(m.windless.length&&!state.many)list.push('바람을 붙이지 못해 풍하·풍상 평균은 계산하지 않았습니다.'+(why(m.windless[0])?' '+why(m.windless[0]):''));
      else if(m.windless.length)list.push((state.error?state.error+' ':'')+`바람을 붙이지 못한 파일 ${m.windless.length}개${m.kind==='around'?'는 풍하·풍상 계산에서 뺐습니다':'는 뺐습니다'}: ${some(m.windless.map(run=>run.filename+(state.notes.has(run)?` (${state.notes.get(run)})`:'')))}`);
      if(m.without.length)list.push(`이 성분이 없는 파일 ${m.without.length}개는 뺐습니다: ${some(m.without.map(run=>run.filename))}`);
      if(state.unread.length)list.push(`읽지 못한 파일 ${state.unread.length}개는 뺐습니다: ${some(state.unread)}`);
      return list;
    }
    const filled={},fill=(id,html)=>{if(filled[id]!==html)byId(id).innerHTML=filled[id]=html;}; // 같은 목록을 다시 쓰면 열어 둔 선택 상자가 닫힌다
    function render(){
      if(!dialog.open)return;
      const m=material(),{kind,column}=m,run=state.runs[0],single=!state.many&&run;
      tabs.forEach(tab=>{const on=tab.dataset.kind===kind;tab.setAttribute('aria-selected',String(on));tab.tabIndex=on?0:-1;});byId('windPanel').setAttribute('aria-labelledby','windTab-'+kind);
      byId('windLead').textContent=LEAD[kind];byId('windWhat').textContent=state.runs.length?polar.sourceLines(state.runs,state.source)[0]:'';
      dialog.querySelectorAll('[data-for]').forEach(element=>element.hidden=!element.dataset.for.split(' ').includes(kind));
      fill('windItem',m.columns.map(c=>`<option value="${esc(c.key)}">${esc(c.label)} (${esc(c.unit)})</option>`).join(''));byId('windItem').value=state.key;byId('windStat').value=state.stat;
      byId('windSourceBox').hidden=state.sample||!state.runs.some(r=>r.file);byId('windSource').value=state.source;
      byId('windDateBox').hidden=!single||state.sample||(state.source==='file'&&Boolean(run.file))||!needsDate(run);byId('windDate').value=single&&run.date||'';byId('windDate').max=MamoAir.today(Date.now());
      byId('windFilter').hidden=!state.runs.length;for(const element of byId('windFilter').querySelectorAll('select,input,button'))element.disabled=Boolean(state.busy);
      if(state.busy){byId('windStatus').textContent=state.busy;byId('windBody').hidden=byId('btnWindRetry').hidden=true;shown=null;buttons();return;}
      fill('windCenter',m.groups.map(([label,places])=>`<optgroup label="${esc(label)}">${places.map(p=>`<option value="${esc(p.id)}">${esc(p.text)}</option>`).join('')}</optgroup>`).join(''));byId('windCenter').value=state.center;byId('windRadius').value=String(state.radius);
      byId('windBody').hidden=false; // 너비를 재려면 먼저 보여야 한다
      const width=plot.clientWidth||WIDTH,figure=m.list.length&&(kind==='wind'||column)?polar.figure(kind,m.list,{...m.options,width}):null,ready=Boolean(figure?.svg);
      byId('windBody').hidden=!ready;byId('btnWindRetry').hidden=!state.error&&![...state.notes.keys()].some(r=>r.source);
      byId('windStatus').textContent=ready?kind==='around'?state.found:'':whyEmpty(m,figure);
      shown=ready?{...m,figure}:null;drawnWidth=width;
      if(ready){
        plot.innerHTML=figure.svg+'<div class="fileStatsTip" hidden></div>';
        byId('windCards').innerHTML=figure.facts.map(([label,value,sub])=>`<div class="stat"><div class="k">${esc(label)}</div><div class="v">${esc(value)}</div>${sub?`<div class="fileStatsSub">${esc(sub)}</div>`:''}</div>`).join('');
        byId('windNotice').innerHTML=cautions(m,figure).map(text=>`<p>${esc(text)}</p>`).join('');
        byId('windHead').innerHTML=figure.table.head.map((text,i)=>`<th scope="col"${i?' class="num"':''}>${esc(text)}</th>`).join('');
        byId('windRows').innerHTML=figure.table.rows.map(row=>`<tr${row.total?' class="windTotal"':row.weak?' class="windWeak"':''}>${row.cells.map((text,i)=>i?`<td class="num">${esc(text)}</td>`:`<th scope="row">${esc(text)}</th>`).join('')}</tr>`).join('');
      }else plot.innerHTML='';
      buttons();
    }
    /** 같은 그림인지 가리는 글자: 그 그림에 영향을 주는 조건만 넣는다. */
    const signature=()=>JSON.stringify([state.kind,...(state.kind==='wind'?[]:[state.key,state.stat]),...(state.kind==='around'?[state.center,state.radius]:[]),shown.options.lines]);
    function buttons(){
      const ready=Boolean(shown),on=ready&&kept.some(f=>f.signature===signature()),button=byId('btnWindReport');
      button.hidden=!getContext();button.disabled=!ready;button.setAttribute('aria-pressed',String(on));button.textContent=(on?'보고서에서 빼기':'보고서에 넣기')+(kept.length?` (${kept.length}개 넣음)`:'');
      for(const id of ['btnWindCsv','btnWindSvg','btnWindPng'])byId(id).disabled=!ready;byId('btnWindData').disabled=Boolean(state.busy)||!state.runs.length;
    }
    const exported=()=>polar.figure(shown.kind,shown.list,{...shown.options,width:WIDTH});
    /** 보고서·JSON·ZIP에 들어갈 한 장. 나중에 조건을 바꿔도 넣을 때의 모습이 남는다. */
    function snapshot(){
      const figure=exported(),{kind,column,used,list,options}=shown,stations=new Map(used.filter(run=>run.station&&!(state.source==='file'&&run.file)).map(run=>[run.station.stn,run.station]));
      return {signature:signature(),kind,title:figure.title+(kind==='wind'?'':` (${options.stat.label})`),lines:options.lines,svg:figure.svg,facts:figure.facts,csv:csv(figure.table.raw),
        record:{type:kind,component:kind==='wind'?null:{label:column.label,unit:column.unit},statistic:kind==='wind'?'빈도':options.stat.label,...figure.record,source:options.lines,files:used.map(run=>run.filename),weatherStations:[...stations.values()].map(s=>({stn:s.stn,name:s.name||null,distanceKm:s.dist??null,retrievedISO:s.retrievedISO})),sampleCount:list.length,calmThresholdMs:polar.CALM,minimumPerCell:polar.MIN}};
    }

    /* ---------- 누르기 ---------- */
    const change=values=>{Object.assign(state,values);render();};
    tabs.forEach((tab,i)=>{
      tab.onclick=()=>change({kind:tab.dataset.kind});
      tab.onkeydown=event=>{const next={ArrowRight:(i+1)%tabs.length,ArrowLeft:(i+tabs.length-1)%tabs.length,Home:0,End:tabs.length-1}[event.key];if(next===undefined)return;event.preventDefault();tabs[next].focus();tabs[next].click();};
    });
    byId('windItem').onchange=event=>change({key:event.target.value});
    byId('windStat').onchange=event=>change({stat:event.target.value});
    byId('windCenter').onchange=event=>change({center:event.target.value,found:''});
    byId('windRadius').onchange=event=>change({radius:Number(event.target.value)});
    byId('windSource').onchange=event=>{state.source=event.target.value;stop();attachWind();};
    byId('windDate').onchange=event=>{const run=state.runs[0];if(state.many||!run||!event.target.value)return;stop();replace(run,polar.redate(run,event.target.value));attachWind();};
    byId('btnWindRetry').onclick=()=>{stop();attachWind();};
    byId('btnWindFind').onclick=find;byId('windFind').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();find();}};
    byId('btnWindQuick').onclick=()=>openCurrent();
    byId('windCard').querySelector('.windChoices').onclick=event=>{const button=event.target.closest('button[data-kind]');if(button)openCurrent(button.dataset.kind);};
    byId('btnCloseWind').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>{if(dialog.open)return;stop();state=fresh();shown=null;plot.innerHTML='';});
    const point=event=>{
      const svg=plot.querySelector('svg'),tip=plot.querySelector('.fileStatsTip');if(!svg||!shown)return;
      const box=svg.getBoundingClientRect(),scale=shown.figure.W/box.width,text=shown.figure.hit((event.clientX-box.left)*scale,(event.clientY-box.top)*scale);tip.hidden=!text;if(!text)return;
      tip.innerHTML=text.split(' · ').map(esc).join('<br>');
      const x=event.clientX-box.left,y=event.clientY-box.top;tip.style.left=Math.max(0,Math.min(plot.clientWidth-tip.offsetWidth,x-tip.offsetWidth/2))+'px';tip.style.top=(y>tip.offsetHeight+14?y-tip.offsetHeight-12:y+18)+'px';
    };
    plot.addEventListener('pointermove',point);plot.addEventListener('pointerdown',point);// 손가락은 떼는 순간 '나감'이 오므로 그대로 두고, 그림 밖을 누르면 지운다.
    const hideTip=()=>{const tip=plot.querySelector('.fileStatsTip');if(tip)tip.hidden=true;};
    plot.addEventListener('pointerleave',event=>{if(event.pointerType!=='touch')hideTip();});dialog.addEventListener('pointerdown',event=>{if(!plot.contains(event.target))hideTip();});
    new ResizeObserver(()=>{if(shown&&Math.abs(plot.clientWidth-drawnWidth)>4)render();}).observe(plot);
    const name=()=>`${stem()}_${FILE[shown.kind]}`;
    byId('btnWindReport').onclick=()=>{if(!shown)return;const key=signature(),at=kept.findIndex(f=>f.signature===key);if(at>=0)kept.splice(at,1);else kept.push(snapshot());buttons();};
    byId('btnWindCsv').onclick=()=>{if(shown)download(new Blob([csv(shown.figure.table.raw)],{type:'text/csv;charset=utf-8'}),name()+'.csv');};
    byId('btnWindSvg').onclick=()=>{if(shown)download(new Blob([exported().svg],{type:'image/svg+xml;charset=utf-8'}),name()+'.svg');};
    byId('btnWindPng').onclick=async()=>{if(!shown)return;const file=name()+'.png';try{download(await png(exported().svg,3),file);}catch(error){byId('windStatus').textContent=error.message;}};
    byId('btnWindData').onclick=()=>download(new Blob([csv(polar.samplesCsv(state.runs,state.source))],{type:'text/csv;charset=utf-8'}),stem()+'_wind_measurements.csv');
    return {
      openCurrent,openFiles,
      /** 측정 파일이 열려 있을 때만 단추를 보인다. */
      update(hasData){byId('windCard').hidden=byId('btnWindQuick').hidden=!hasData;},
      figures:()=>kept.slice(),
      /** 다른 파일을 열거나 로그아웃하면 그리던 자료와 보고서에 넣은 그림을 모두 비운다. */
      reset(){stop();own=null;kept=[];state=fresh();shown=null;nearby={key:'',list:[]};if(dialog.open)dialog.close();}
    };
  }
  globalThis.MamoPolarWorkspace={mount,report,record,summaryText};
})();
