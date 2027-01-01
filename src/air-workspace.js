/* 주변 대기측정소 화면: 분석 패널의 요약, 지도 표시, 자세히 보기 창(측정소 표·시간별 그래프·CSV)과 보고서 표.
   측정 파일을 열면 자동으로 조회한다. 계산은 모두 src/air.js가 하고, 자료는 /api/air가 에어코리아에서 받아 온다. */
(() => {
  'use strict';
  const air=MamoAir,{ITEMS,STATS}=air;
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const itemOf=id=>ITEMS.find(item=>item.id===id),none=value=>value===null||value===undefined;
  const show=(value,item)=>none(value)?'–':value.toLocaleString('ko-KR',{minimumFractionDigits:item.digits,maximumFractionDigits:item.digits});
  const km=value=>value.toFixed(1)+' km';
  const kst=iso=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'}).format(new Date(iso));
  const SELECTED='#257de0',OTHER='#94a3b8',MOBILE='#f47230';
  /** 표에 쓰는 값: 측정 시각을 알면 그 시간의 평균, 모르면 하루 평균. */
  const basisOf=view=>view.hours.length?'during':'mean';
  const basisText=view=>view.hours.length?`측정 시간(${air.hourText(view.hours)}) 평균`:'하루 평균';
  const place=station=>`${km(station.distanceKm)} ${air.compass(station.bearing)}`;
  const sideText=station=>station.side&&station.side!=='옆'?station.side+' 쪽':'';
  const notes=view=>[view.kept.length?`새로 받지 못해 전에 받아 둔 값을 보여 주는 측정소: ${view.kept.join(', ')}. (${view.keptReason})`:'',view.failed.length?`응답이 없어 뺀 측정소: ${view.failed.join(', ')}.`:'',view.ambiguous.length?`이름이 겹쳐 어느 곳의 값인지 알 수 없어 뺀 측정소: ${view.ambiguous.join(', ')}.`:''].filter(Boolean).join(' ');
  const limitText=item=>Object.entries(item.limits).map(([key,limit])=>`${{max:'1시간',max8:'8시간',mean:'24시간'}[key]} ${limit} ${item.unit}`).join(' · ');
  const LIMIT_NOTE='환경기준(환경정책기본법 시행령)은 1년 자료의 백분위로 판정하므로, 하루 값이 높다고 바로 기준 위반은 아닙니다.';

  /** 보고서에 넣는 표. 조회한 값이 없으면 빈 글자. */
  function report(view,heading){
    if(view?.status!=='success'||!view.stations.length)return '';
    const near=view.stations[0],basis=basisOf(view),head=ITEMS.map(item=>`<th scope="col">${item.label} (${item.unit})</th>`).join('');
    return `<h2>${esc(heading)}</h2><p>${esc(view.date)} · ${esc(basisText(view))} · 측정 구역 가운데에서 ${view.radiusKm}km 안의 가까운 ${view.stations.length}곳${view.dateSource==='date'?' · 측정일은 파일명 또는 직접 고른 날짜':''}</p><table><thead><tr><th scope="col">측정소</th><th scope="col">거리·방향</th>${head}</tr></thead><tbody>${view.mobile?`<tr><td><strong>이동측정 평균</strong></td><td>–</td>${ITEMS.map(item=>`<td class="num">${show(view.mobile[item.id]?.value,item)}</td>`).join('')}</tr>`:''}${view.stations.map(s=>`<tr><td><strong>${esc(s.name)}</strong><br><span class="muted">${esc(s.network)}</span></td><td>${esc(place(s))}${sideText(s)?'<br>'+esc(sideText(s)):''}</td>${ITEMS.map(item=>`<td class="num">${show(s.stats[item.id][basis],item)}</td>`).join('')}</tr>`).join('')}</tbody></table>
      <h3>가장 가까운 측정소(${esc(near.name)})의 하루</h3><table><thead><tr><th scope="col">항목</th>${Object.values(STATS).map(label=>`<th scope="col">${label}</th>`).join('')}<th scope="col">환경기준</th><th scope="col">비고</th></tr></thead><tbody>${ITEMS.map(item=>{const s=near.stats[item.id];return `<tr><td>${item.label} (${item.unit})</td><td class="num">${show(s.max,item)}${s.maxHour?` (${s.maxHour}시)`:''}</td><td class="num">${show(s.max8,item)}</td><td class="num">${show(s.mean,item)}</td><td>${esc(limitText(item))}</td><td>${esc([s.over.length?'기준보다 높음: '+s.over.map(key=>STATS[key]).join(', '):'',s.flags.length?'빈값: '+s.flags.join(', '):'',`유효 ${s.dayCount}/24시간`].filter(Boolean).join(' · '))}</td></tr>`;}).join('')}</tbody></table>
      <p class="note">${esc(air.LIMITATION)} 시각은 1시간 평균이 끝난 시각입니다. ${esc(LIMIT_NOTE)} ${esc(notes(view))}<br>출처: ${esc(air.SOURCE)} (조회 ${esc(kst(near.retrievedISO))}). 평균은 이 앱이 계산했습니다.</p>`;
  }
  /** 조건 JSON에 남기는 기록. 시간별 원자료는 CSV에 따로 있다. */
  function record(view){
    if(view?.status!=='success')return view?{status:view.status,message:view.message||null}:null;
    return {status:'success',source:air.SOURCE,licence:'공공누리 제3유형 (출처표시, 변경금지)',date:view.date,dateSource:view.dateSource==='time'?'측정 파일의 시각 열':'파일명 또는 직접 고른 날짜',measuringHours:view.hours,hourLabel:'1시간 평균이 끝난 시각 (KST)',averagePolicy:'하루 평균은 유효 18시간 이상, 8시간 평균은 6시간 이상일 때만 계산',mobileMean:view.mobile,windFromDeg:view.windFrom,
      stations:view.stations.map(({hours,stats,...station})=>({...station,stats})),kept:view.kept,failed:view.failed,ambiguous:view.ambiguous,limitation:air.LIMITATION};
  }
  const summaryText=view=>view?.status==='success'?view.stations.length?`${view.stations[0].name}(${view.stations[0].network}, ${km(view.stations[0].distanceKm)}) 등 ${view.stations.length}곳 / ${view.date} ${air.hourText(view.hours)} / ${air.SOURCE}, 조회 ${kst(view.stations[0].retrievedISO)}`:`${view.radiusKm}km 안에 측정소 없음`:view?.status==='error'?'조회 실패: '+view.message:'조회 기록 없음';

  /** getContext(): {points, unitOf(성분명), filename, sample, windFrom}. map(): 지금 지도. */
  function mount({host,quickAnchor,getContext,map,download,csv,stem}){
    const byId=id=>document.getElementById(id);
    quickAnchor.insertAdjacentHTML('afterend','<button id="btnAirQuick" class="btn" type="button" title="가까운 대기측정소의 같은 시간 값 보기">주변 측정소</button>');
    host.insertAdjacentHTML('beforeend',`<section class="card" id="airCard" aria-labelledby="airCardTitle" hidden><h3 id="airCardTitle">주변 대기측정소</h3><div id="airBrief" role="status"></div><div class="pointButtons"><button class="btn" id="btnAirOpen" type="button">자세히 보기</button><button class="btn" id="btnAirReload" type="button">다시 조회</button></div></section>`);
    document.body.insertAdjacentHTML('beforeend',`<dialog id="airDialog" aria-labelledby="airTitle"><div class="dialogHeader"><div><h2 id="airTitle">주변 대기측정소</h2><p class="hint" id="airWhen"></p></div><button class="btn" type="button" id="btnCloseAir">닫기</button></div>
      <div class="resultDbFilter"><label id="airDateBox">측정일 <input type="date" id="airDate"></label><label>그래프 항목<select id="airItem">${ITEMS.map(item=>`<option value="${item.id}">${item.label} (${item.unit})</option>`).join('')}</select></label></div>
      <p class="hint" id="airStatus" role="status" aria-live="polite"></p>
      <div id="airBody" hidden><div class="resultDbTableWrap"><table class="resultDbTable airTable"><thead><tr id="airHead"></tr></thead><tbody id="airRows"></tbody></table></div>
        <h3 class="airChartTitle" id="airChartTitle"></h3><div class="fileStatsCards" id="airCards"></div><div id="airChart"></div><div class="hint" id="airHelp"></div></div>
      <div class="dialogFooter"><button class="btn" type="button" id="btnAirRefresh">다시 조회</button><button class="btn" type="button" id="btnAirCsv" disabled>시간별 CSV 저장</button></div></dialog>`);
    byId('legendBody').insertAdjacentHTML('beforeend','<div class="li" id="airLegend" hidden><i class="airKey" aria-hidden="true"></i> 대기측정소</div>');
    const dialog=byId('airDialog'),chart=byId('airChart');
    const fresh=()=>({status:'idle',message:'',date:null,when:null,result:null,station:null,item:null});
    let state=fresh(),request=0,controller=null,layer=null,shown='';

    /** 화면·보고서·JSON이 함께 쓰는 한 시점의 자료. */
    function view(){
      if(state.status!=='success')return state.status==='idle'?null:{status:state.status,message:state.message};
      const {when,result}=state,{points,unitOf,windFrom}=getContext(),date=when.dates[0];
      return {status:'success',date,dates:when.dates,dateSource:when.source,hours:when.hours,from:when.from,to:when.to,radiusKm:result.radiusKm,windFrom,mobile:air.mobileMeans(points,unitOf),kept:result.kept,keptReason:result.keptReason,failed:result.failed,ambiguous:result.ambiguous,
        stations:result.stations.map(s=>({...s,side:air.windSide(s.bearing,windFrom),stats:air.summarize(s,when.hours,date)}))};
    }
    const pick=current=>current.stations.find(s=>s.name===state.station)||current.stations.find(s=>!none(s.stats[state.item][basisOf(current)]))||current.stations[0];

    /* ---------- 조회 ---------- */
    function cancel(){request++;controller?.abort();controller=null;}
    function clearMarkers(){layer?.remove();layer=null;byId('airLegend').hidden=true;}
    function reset(){cancel();state=fresh();clearMarkers();if(dialog.open)dialog.close();render();}
    const middle=values=>values.sort((a,b)=>a-b)[values.length>>1];
    async function load({refresh=false}={}){
      cancel();const id=request,{points,filename,sample,unitOf}=getContext();
      clearMarkers();
      if(!points.length||sample){state=fresh();render();return;}
      const date=state.date||MamoNameDraft.parseFilename(filename).date;
      state={...fresh(),date,item:state.item||Object.keys(air.mobileMeans(points,unitOf)||{o3:1})[0],station:state.station,status:'loading'};
      try{
        const when=air.measuringTime(points,date);state.when=when;
        if(!when.dates.length){state.status='no-date';render();return;}
        render();controller=new AbortController();
        // 가운데 위치를 100m 단위로 줄여 보낸다. 서버는 가까운 측정소를 고르는 데만 쓴다.
        const at=key=>Number(middle(points.map(point=>point[key])).toFixed(3));
        const result=await air.request({lat:at('lat'),lon:at('lon'),dates:when.dates,refresh,signal:controller.signal});
        if(id!==request)return;
        Object.assign(state,{status:'success',result});controller=null;drawMarkers();render();
      }catch(error){
        if(id!==request||error.name==='AbortError')return;
        if(error.code==='range-too-long')state.when={source:'time',from:null,to:null,hours:[],dates:[]};
        controller=null;Object.assign(state,{status:'error',message:error.name==='AirError'?error.message:'측정소 자료를 화면에 나타내지 못했습니다. 다시 조회하세요.'});render();
      }
    }

    /* ---------- 지도 ---------- */
    const values=(station,current)=>ITEMS.map(item=>`<tr><th scope="row">${item.label}</th><td>${show(station.stats[item.id][basisOf(current)],item)} ${item.unit}</td></tr>`).join('');
    function drawMarkers(){
      const target=map(),current=view();if(!target||!current.stations.length)return;
      layer=L.layerGroup().addTo(target);byId('airLegend').hidden=false;
      for(const s of current.stations){
        const marker=L.marker([s.lat,s.lon],{icon:L.divIcon({className:'airMarker',html:`<i aria-hidden="true"></i><span>${esc(s.name)}</span>`,iconSize:null}),title:s.name+' 대기측정소',zIndexOffset:10000});
        marker.bindPopup(()=>{const now=view(),station=now.stations.find(row=>row.name===s.name),box=document.createElement('div');box.className='airPopup';
          box.innerHTML=`<strong>${esc(s.name)}</strong> ${esc(s.network)}<br><small>${esc(now.date)} ${esc(basisText(now))}</small><table>${values(station,now)}</table><button class="btn" type="button">시간별 보기</button>`;
          box.querySelector('button').onclick=()=>{state.station=s.name;open();};return box;},{minWidth:190});
        marker.airName=s.name;layer.addLayer(marker);
      }
    }
    function locate(name){
      const target=map(),station=state.result?.stations.find(s=>s.name===name);if(!target||!station)return;
      dialog.close();target.fitBounds(L.latLngBounds([...getContext().points.map(p=>[p.lat,p.lon]),[station.lat,station.lon]]),{padding:[60,60],maxZoom:15,animate:false});
      layer?.eachLayer(marker=>{if(marker.airName===name)marker.openPopup();});
    }

    /* ---------- 화면 ---------- */
    const MESSAGE={loading:'주변 측정소 값을 불러오는 중입니다…','no-date':'파일에서 측정일을 찾지 못했습니다. ‘자세히 보기’에서 측정일을 고르면 조회합니다.'};
    const problem=()=>state.status==='error'?state.message:state.status==='success'&&!state.result.stations.length?`${state.result.radiusKm}km 안에 대기측정소가 없습니다.`:MESSAGE[state.status]||'';
    function briefHtml(current){
      const text=problem();if(text||!current)return `<p class="hint">${esc(text)}</p>`;
      const s=current.stations[0],basis=basisOf(current);
      return `<p class="airNearest"><strong>${esc(s.name)}</strong> ${esc([s.network,place(s),sideText(s)].filter(Boolean).join(' · '))}</p><dl class="airValues">${ITEMS.map(item=>`<div><dt>${item.label}</dt><dd>${show(s.stats[item.id][basis],item)} <small>${item.unit}</small></dd></div>`).join('')}</dl><p class="hint">${esc(current.date)} ${esc(basisText(current))} · 출처 ${esc(air.SOURCE)}, 확정 전 자료</p>`;
    }
    /** 바람이나 지점이 바뀌면 불려 와 풍상·풍하 표시를 고친다. 내용이 같으면 건드리지 않는다. */
    function update(changed=false){
      byId('airCard').hidden=byId('btnAirQuick').hidden=state.status==='idle';
      const current=state.status==='success'?view():null,html=state.status==='idle'?'':briefHtml(current),now=html+'|'+current?.windFrom;
      if(now!==shown){shown=now;changed=true;byId('airBrief').innerHTML=html;}
      for(const id of ['btnAirReload','btnAirRefresh'])byId(id).disabled=state.status==='loading'||state.status==='no-date';
      if(changed&&dialog.open)renderDialog();
    }
    const render=()=>update(true);
    function renderDialog(){
      const current=state.status==='success'&&state.result.stations.length?view():null,when=state.when;
      byId('airDateBox').hidden=when?.source==='time';byId('airDate').value=state.date||when?.dates[0]||'';byId('airDate').max=air.today(Date.now());byId('airItem').value=state.item;
      byId('airWhen').textContent=when?.dates.length?`${when.dates.join(' ~ ')}${when.hours.length?` · 측정 시간과 겹치는 값: ${air.hourText(when.hours)}`:' · 측정 시각을 읽을 수 없어 하루 값만 보여 줍니다'}`:'';
      byId('airStatus').textContent=current?notes(current):state.status==='no-date'?'파일에서 측정일을 찾지 못했습니다. 측정일을 고르면 조회합니다.':problem();
      byId('airBody').hidden=!current;byId('btnAirCsv').disabled=!current;if(!current)return;
      const item=itemOf(state.item),selected=pick(current),basis=basisOf(current);
      byId('airHead').innerHTML=`<th scope="col">측정소</th><th scope="col">거리·방향</th>${ITEMS.map(it=>`<th scope="col" class="num${it===item?' airPicked':''}">${it.label}<small>${it.unit}</small></th>`).join('')}<th scope="col">지도</th>`;
      const cells=(get,bold)=>ITEMS.map(it=>`<td class="num${it===item?' airPicked':''}">${bold?'<b>':''}${show(get(it),it)}${bold?'</b>':''}</td>`).join('');
      byId('airRows').innerHTML=(current.mobile?`<tr class="airMobile"><td>이동측정 평균<small>이 파일</small></td><td>–</td>${cells(it=>current.mobile[it.id]?.value,true)}<td></td></tr>`:'')+current.stations.map(s=>`<tr${s===selected?' class="airSelected"':''}><td><button class="sortButton" type="button" data-station="${esc(s.name)}" aria-pressed="${s===selected}">${esc(s.name)}</button><small>${esc(s.network)}</small></td><td>${esc(place(s))}<small>${esc(sideText(s))}</small></td>${cells(it=>s.stats[it.id][basis],false)}<td><button class="btn" type="button" data-locate="${esc(s.name)}" aria-label="${esc(s.name)} 지도에서 보기">보기</button></td></tr>`).join('');
      byId('airChartTitle').textContent=`${selected.name} · ${item.label} (${item.unit})`;
      const stats=selected.stats[item.id],limit=key=>item.limits[key]?`환경기준 ${item.limits[key]}${stats.over.includes(key)?' · 기준보다 높음':''}`:'';
      const card=(title,value,sub='',over=false)=>`<div class="stat${over?' airOver':''}"><div class="k">${esc(title)}</div><div class="v">${esc(value)}</div>${sub?`<div class="fileStatsSub">${esc(sub)}</div>`:''}</div>`;
      const long=item.limits.max8?'max8':'mean',day=current.dates.length>1?current.date.slice(5)+' ':'';
      byId('airCards').innerHTML=(current.hours.length?card(`측정 시간 평균 (${air.hourText(current.hours)})`,show(stats.during,item),current.mobile?.[item.id]?`이동측정 평균 ${show(current.mobile[item.id].value,item)}`:''):'')+card(day+'하루 중 '+STATS.max,show(stats.max,item),[stats.maxHour?stats.maxHour+'시':'',limit('max')].filter(Boolean).join(' · '),stats.over.includes('max'))+card(day+(long==='max8'?'하루 중 '+STATS.max8:STATS.mean),show(stats[long],item),none(stats[long])?`유효한 시간이 적어 계산하지 않음 (${stats.dayCount}/24시간)`:limit(long),stats.over.includes(long));
      byId('airHelp').innerHTML=`<p>표의 값은 ${esc(basisText(current))}입니다. 시각은 1시간 평균이 끝난 시각입니다(예: 11시 값 = 10~11시 평균). 풍상 쪽은 지금 설정한 바람이 불어오는 쪽의 측정소로, 측정 구역으로 들어오는 공기를 짐작할 때 참고하세요.</p><p>${esc(LIMIT_NOTE)} 에어코리아는 이 6개 항목만 내주며 VOC 값은 없습니다.${current.mobile?' 이동측정 장비와 측정소는 측정 방법이 달라 같은 자리에서도 값이 다를 수 있습니다.':''}</p><p>출처: ${esc(air.SOURCE)} · 조회 ${esc(kst(selected.retrievedISO))} · ${esc(air.NOTICE)}</p>`;
      drawChart(current,item,selected);
    }
    /** 하루(밤샘이면 이틀)의 1시간 값. 고른 측정소만 색으로, 나머지는 회색 선으로 그린다. 값은 평균한 시간의 가운데에 찍는다. */
    function drawChart(current,item,selected){
      const total=24*current.dates.length,mobile=current.mobile?.[item.id]?.value,limit=item.limits.max;
      const lines=current.stations.map(station=>{const rows=new Map(station.hours.map(row=>[current.dates.indexOf(row.date)*24+row.hour,row]));return {station,rows:Array.from({length:total},(_,i)=>rows.get(i+1)||null)};}),valueAt=(line,i)=>line.rows[i]?.[item.id]??null;
      const known=lines.flatMap(line=>line.rows.map((_,i)=>valueAt(line,i))).filter(v=>v!==null);
      if(!known.length){chart.innerHTML=`<p class="hint">이 날짜에는 주변 측정소의 ${item.label} 값이 없습니다.</p>`;return;}
      const top=Math.max(...known,mobile||0),high=(limit&&top>=limit*.6?Math.max(top,limit):top)||1,raw=high/4,power=10**Math.floor(Math.log10(raw)),step=[1,2,2.5,5,10].map(k=>k*power).find(k=>k>=raw*.999),peak=step*Math.ceil(high/step-1e-9);
      const W=Math.max(300,chart.clientWidth||900),H=240,left=52,right=20,up=26,down=current.dates.length>1?44:28,x=hour=>left+hour/total*(W-left-right),y=v=>H-down-v/peak*(H-up-down);
      const path=line=>{let pen=false;return line.rows.map((_,i)=>{const v=valueAt(line,i);if(v===null){pen=false;return '';}const move=`${pen?'L':'M'}${x(i+.5).toFixed(1)} ${y(v).toFixed(1)}${!pen&&(i===total-1||valueAt(line,i+1)===null)?'h.01':''}`;pen=true;return move;}).join('');};
      const origin=air.dayStart(current.dates[0]),band=none(current.from)?null:[x((current.from-origin)/air.HOUR),x((current.to-origin)/air.HOUR)];if(band&&band[1]-band[0]<4)band[1]=band[0]+4;
      const chosen=lines.find(line=>line.station===selected),ticks=Array.from({length:Math.round(peak/step)+1},(_,i)=>i*step);
      chart.innerHTML=`<div class="fileStatsChart"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(current.dates.join(' ~ '))} 시간별 ${item.label}. 값은 아래 ‘시간별 값 보기’ 표에 있습니다.">
        ${band?`<rect x="${band[0]}" y="${up}" width="${band[1]-band[0]}" height="${H-up-down}" fill="${MOBILE}" fill-opacity=".16"/><text x="${Math.min(Math.max((band[0]+band[1])/2,left+24),W-right-24)}" y="${up-8}" text-anchor="middle">측정 시간</text>`:''}
        ${ticks.map(v=>`<line x1="${left}" x2="${W-right}" y1="${y(v)}" y2="${y(v)}" stroke="#e2e8f0"/><text x="${left-8}" y="${y(v)+4}" text-anchor="end">${v.toLocaleString('ko-KR',{maximumFractionDigits:4})}</text>`).join('')}
        ${Array.from({length:total/3+1},(_,i)=>i*3).filter(h=>total===24&&W>=420||h%6===0).map(h=>`<text x="${x(h)}" y="${H-down+16}" text-anchor="middle">${h&&h%24===0?24:h%24}시</text>`).join('')}${current.dates.length>1?current.dates.map((date,i)=>`<text x="${x(i*24+12)}" y="${H-8}" text-anchor="middle">${esc(date)}</text>`).join(''):''}
        ${limit&&high>=limit?`<line x1="${left}" x2="${W-right}" y1="${y(limit)}" y2="${y(limit)}" stroke="#475569" stroke-dasharray="5 4"/><text x="${W-right}" y="${y(limit)-5}" text-anchor="end">1시간 환경기준 ${limit}</text>`:''}
        ${lines.filter(line=>line!==chosen).map(line=>`<path d="${path(line)}" fill="none" stroke="${OTHER}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" stroke-opacity=".75"/>`).join('')}<path d="${path(chosen)}" fill="none" stroke="${SELECTED}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        ${band&&!none(mobile)?`<line x1="${band[0]}" x2="${band[1]}" y1="${y(mobile)}" y2="${y(mobile)}" stroke="${MOBILE}" stroke-width="4"/>`:''}
        <g class="airCross" visibility="hidden"><line y1="${up}" y2="${H-down}" stroke="#475569"/><circle r="5" fill="${SELECTED}" stroke="#fff" stroke-width="2"/></g><rect class="airHit" x="${left}" y="${up}" width="${W-left-right}" height="${H-up-down}" fill="transparent"/></svg><div class="fileStatsTip" hidden></div></div>
        <p class="fileStatsLegend"><span><i class="airLine" style="background:${SELECTED}"></i>${esc(selected.name)}</span>${lines.length>1?`<span><i class="airLine" style="background:${OTHER}"></i>다른 측정소 ${lines.length-1}곳 (표에서 이름을 누르면 바뀝니다)</span>`:''}${band&&!none(mobile)?`<span><i class="airLine" style="background:${MOBILE}"></i>이동측정 평균</span>`:''}</p>
        <details class="fileStatsDaily"><summary>시간별 값 보기</summary><div class="resultDbTableWrap"><table class="resultDbTable"><thead><tr><th scope="col">시각</th>${lines.map(line=>`<th scope="col" class="num">${esc(line.station.name)}</th>`).join('')}</tr></thead><tbody>${Array.from({length:total},(_,i)=>`<tr><th scope="row">${current.dates.length>1?esc(current.dates[Math.floor(i/24)].slice(5))+' ':''}${i%24+1}시</th>${lines.map(line=>`<td class="num">${cell(line.rows[i],item)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
      const tip=chart.querySelector('.fileStatsTip'),cross=chart.querySelector('.airCross'),hit=chart.querySelector('.airHit'),hide=()=>{tip.hidden=true;cross.setAttribute('visibility','hidden');};
      const point=event=>{
        const box=hit.getBoundingClientRect(),i=Math.max(0,Math.min(total-1,Math.floor((event.clientX-box.left)/box.width*total))),v=valueAt(chosen,i),at=x(i+.5);
        cross.setAttribute('visibility','visible');cross.querySelector('line').setAttribute('x1',at);cross.querySelector('line').setAttribute('x2',at);const dot=cross.querySelector('circle');dot.setAttribute('cx',at);dot.setAttribute('cy',v===null?-20:y(v));
        tip.innerHTML=`${i%24}~${i%24+1}시 평균${[chosen,...lines.filter(line=>line!==chosen)].map(line=>`<br>${line===chosen?'<b>':''}${esc(line.station.name)} ${cell(line.rows[i],item)}${line===chosen?'</b>':''}`).join('')}`;tip.hidden=false;
        tip.style.left=(at+12+tip.offsetWidth>W?at-12-tip.offsetWidth:at+12)+'px';tip.style.top=up+'px';
      };
      hit.addEventListener('pointermove',point);hit.addEventListener('pointerdown',point);hit.addEventListener('pointerleave',hide);
    }
    const cell=(row,item)=>!row?'–':none(row[item.id])?esc(row.flags?.[item.id]||'–'):show(row[item.id],item);

    function open(){if(state.status==='idle')return;if(!dialog.open)dialog.showModal();renderDialog();}
    byId('btnAirQuick').onclick=byId('btnAirOpen').onclick=open;
    byId('btnAirReload').onclick=byId('btnAirRefresh').onclick=()=>load({refresh:true});
    byId('btnCloseAir').onclick=()=>dialog.close();
    byId('airItem').onchange=()=>{state.item=byId('airItem').value;renderDialog();};
    byId('airDate').onchange=()=>{const value=byId('airDate').value;if(air.isDate(value)&&value!==state.date){state.date=value;load();}};
    byId('airRows').addEventListener('click',event=>{
      const where=event.target.closest('[data-locate]'),row=event.target.closest('[data-station]')||event.target.closest('tr')?.querySelector('[data-station]');
      if(where)locate(where.dataset.locate);
      else if(row){const name=state.station=row.dataset.station;renderDialog();byId('airRows').querySelector(`[data-station="${CSS.escape(name)}"]`)?.focus();}
    });
    byId('btnAirCsv').onclick=()=>{const current=view();if(current?.stations?.length)download(new Blob([csv(air.csvRows(current))],{type:'text/csv;charset=utf-8'}),stem()+'_air_stations.csv');};
    update();
    return {load,reset,cancel,update,view,open};
  }
  globalThis.MamoAirWorkspace={mount,report,record,summaryText};
})();
