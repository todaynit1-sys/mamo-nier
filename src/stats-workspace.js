/* 통계 분석 화면. 측정 파일 여러 개를 네 가지로 본다: 묶어 보기 · 물질별 우선순위 · 반복 고농도 구간 · 기준일 전·후 비교.
   파일 하나(지금 연 파일)만 볼 때는 물질별 우선순위만 쓴다. 계산은 모두 src/archive-stats.js가 하고, 여기서는 고르기·표·지도·그래프·CSV를 맡는다. */
(() => {
  'use strict';
  const stats=MamoArchiveStats,{headCells,sortBy}=MamoFileArchive;
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const none=v=>v===null||v===undefined;
  const num=v=>none(v)?'-':v!==0&&Math.abs(v)<.1?String(+v.toPrecision(2)):Number(stats.fixed(v)).toLocaleString('ko-KR',{minimumFractionDigits:1,maximumFractionDigits:1});
  const pct=v=>none(v)?'-':v>0&&v<.001?'0.1% 미만':stats.fixed(v*100)+'%';
  const signed=v=>none(v)?'-':(v>0?'+':'')+stats.fixed(v*100)+'%';
  const species=name=>MamoCoefficients.lookup(name)?.name||name;
  const VIEWS=[['group','묶어 보기'],['species','물질별 우선순위'],['hotspot','반복 고농도 구간'],['compare','기준일 전·후 비교']];
  // 이동측정은 4–8일 이상 되풀이해야 값이 안정된다(Messier 외 2018). 그보다 적으면 참고용으로 표시한다.
  const ENOUGH_DAYS=4;
  const LEVELS=[['뚜렷','#7f1416'],['보통','#d3302f'],['약함','#f2807f']],OTHER='#94a3b8',BEFORE='#257de0',AFTER='#f47230';
  const NO_VALUE='<span class="fileStatsNone">계수 없음</span>';
  /** facilities(): [이름,위도,경도,…] 배열을 차례로 내는 목록(가까운 사업장을 찾는 데 쓴다). */
  function mount({download,facilities}){
    const byId=id=>document.getElementById(id);
    document.body.insertAdjacentHTML('beforeend',`<dialog id="fileStatsDialog" aria-labelledby="fileStatsTitle"><div class="dialogHeader"><div><h2 id="fileStatsTitle">통계 분석</h2><p class="hint" id="fileStatsSource"></p></div><button class="btn" type="button" id="btnCloseFileStats">닫기</button></div>
      <div class="workspaceTabs fileStatsTabs" role="tablist" aria-label="분석 종류" id="fileStatsTabs">${VIEWS.map(([id,label])=>`<button type="button" role="tab" id="fileStatsTab-${id}" data-view="${id}" aria-controls="fileStatsPanel">${label}</button>`).join('')}</div>
      <div id="fileStatsPanel" role="tabpanel">
      <div class="resultDbFilter"><label>분석 지표<select id="fileStatsMetric">${Object.entries(stats.METRICS).map(([id,m])=>`<option value="${id}">${esc(m.label)}</option>`).join('')}</select></label>
        <div class="resultDbQuick" role="group" aria-label="묶는 기준" id="fileStatsKeys" data-for="group">${stats.KEYS.map(([key,label])=>`<button class="btn" type="button" data-key="${key}">${esc(label)}</button>`).join('')}</div>
        <label data-for="hotspot compare">산단<select id="fileStatsComplex"></select></label>
        <label data-for="hotspot">구간 크기<select id="fileStatsSize">${[100,200,500].map(size=>`<option value="${size}">${size} m</option>`).join('')}</select></label>
        <label data-for="compare">기준일 (이날부터 ‘후’)<input type="date" id="fileStatsDate"></label></div>
      <div class="fileStatsCards" id="fileStatsCards"></div>
      <div id="fileStatsVisual"></div>
      <p class="hint" id="fileStatsStatus" role="status" aria-live="polite"></p>
      <div class="resultDbTableWrap" id="fileStatsTableWrap"><table class="resultDbTable fileStatsTable"><thead><tr id="fileStatsHead"></tr></thead><tbody id="fileStatsRows"></tbody></table></div>
      <div class="hint" id="fileStatsHelp"></div></div>
      <div class="dialogFooter"><button class="btn" type="button" id="btnFileStatsCsv" disabled>CSV 저장</button></div></dialog>`);
    const dialog=byId('fileStatsDialog'),status=byId('fileStatsStatus'),visual=byId('fileStatsVisual'),tabs=[...byId('fileStatsTabs').children];
    const fresh=()=>({list:[],note:'',single:false,view:'group',metric:'conc',key:'complex',size:200,complex:'',date:'',sort:null});
    let state=fresh(),table=null,map=null,cells=new Map(),session=0;
    const unit=()=>stats.METRICS[state.metric].unit,label=()=>stats.METRICS[state.metric].label;
    const card=(k,v,sub='')=>`<div class="stat"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div>${sub?`<div class="fileStatsSub" title="${esc(sub)}">${esc(sub)}</div>`:''}</div>`;
    const bar=(value,peak,text)=>`<span class="fileStatsBar" style="--share:${peak&&value?Math.max(.02,value/peak).toFixed(3):0}"></span><b>${text}</b>`;
    const withBar=(key,title,get,text)=>({key,label:title,get,cls:'fileStatsMean',cell:(r,peak)=>none(get(r))?NO_VALUE:bar(get(r),peak,text(get(r)))});
    const plain=(key,title,get,text=num)=>({key,label:title,get,cls:'num',cell:r=>text(get(r))});

    /* ---------- 묶어 보기 ---------- */
    function viewGroup(){
      const title=stats.KEYS.find(([key])=>key===state.key)[1].replace(/별$/,''),o=stats.overall(state.list,state.metric),few=!['date','file'].includes(state.key);
      byId('fileStatsKeys').querySelectorAll('button').forEach(button=>{const on=button.dataset.key===state.key;button.classList.toggle('primary',on);button.setAttribute('aria-pressed',String(on));});
      return {
        cards:[card('파일 · 측정 지점',`${o.files}개 · ${o.points.toLocaleString('ko-KR')}개`,o.from?`${o.days}일 · ${o.from===o.to?o.from:`${o.from} ~ ${o.to}`}`:'측정일 미기록'),
          card(`평균 (${unit()})`,num(o.mean),'표준편차 '+num(o.sd)),card(`중앙값 (${unit()})`,num(o.median)),card(`상위 10% 기준 (${unit()})`,num(o.p90),'90백분위'),card(`최고 (${unit()})`,num(o.max),o.maxFile||'')],
        rows:stats.group(state.list,state.key,state.metric),
        columns:[{key:'label',label:title,get:r=>r.label,cell:r=>esc(r.label),cls:'fileArchiveName'},
          {key:'days',label:'측정일 수',get:r=>r.days,cls:'num',cell:r=>r.days+(few&&r.days<ENOUGH_DAYS?' <span class="fileStatsNone">참고용</span>':'')},
          plain('files','파일',r=>r.files,String),plain('points','지점',r=>r.points,v=>v.toLocaleString('ko-KR')),
          withBar('mean',`평균 (${unit()})`,r=>r.mean,num),plain('sd','표준편차',r=>r.sd),plain('median','중앙값',r=>r.median),plain('p90','상위 10% 기준',r=>r.p90),plain('max','최고',r=>r.max),
          {key:'from',label:'측정 기간',get:r=>r.from,cell:r=>r.from?esc(r.from===r.to?r.from:r.from+' ~ '+r.to):'미기록'},
          {label:state.metric==='conc'?'주요 성분 (평균 ppb)':'주요 성분 (비중)',cell:r=>r.top.map(c=>esc(species(c.name))+' '+(state.metric==='conc'?num(c.mean):pct(c.share))).join(' · ')||'-'}],
        status:rows=>`${title} ${rows.length}묶음${state.sort?'':['month','date'].includes(state.key)?' · 날짜순':' · 평균 높은 순'}`,
        help:`묶음 안 모든 측정 지점을 한데 모아 ${esc(label())} 기준으로 계산합니다${state.metric==='conc'?'(0·음수·빈값 제외)':'(빈값이 있는 지점 제외)'}. ${few?`측정일이 ${ENOUGH_DAYS}일보다 적은 묶음은 그날의 바람과 배경농도에 크게 좌우되므로 참고용으로 보세요. `:''}산단·지역·측정일은 파일명과 측정 좌표로 추정한 값입니다.`,
        csv:rows=>stats.csv(rows,title,state.metric),file:title+'별'};
    }

    /* ---------- 물질별 우선순위 ---------- */
    function viewSpecies(){
      const all=stats.components(state.list,state.metric),names=lead=>lead.list.map(r=>r.label).join(' · ')||'없음';
      const conc=stats.leaders(all,'concShare'),ofp=stats.leaders(all,'ofpShare'),soa=stats.leaders(all,'soaShare'),fac=stats.leaders(all,'facShare');
      const worst=all.filter(r=>!none(r.relRatio)).sort((a,b)=>b.relRatio-a.relRatio)[0],cut=lead=>`${pct(lead.share)} 차지 · 절반 줄이면 ${pct(lead.share/2)} 감소`,top=(what,lead)=>`${what} 상위 ${lead.list.length||3}종`;
      const same=soa.list.length&&soa.list.every(r=>fac.list.includes(r));
      const share=(key,title)=>withBar(key,title,r=>r[key],pct);
      const missing=field=>all.filter(r=>!r[field]).length;
      return {
        cards:[card(top('농도',conc),names(conc),conc.list.length?pct(conc.share)+' 차지':''),card(top('오존 생성',ofp),names(ofp),ofp.list.length?cut(ofp):''),card(top('초미세먼지 생성',soa),names(soa),soa.list.length?cut(soa):''),
          card('급성 참고농도 대비 최고',worst?`${worst.label} ${pct(worst.relRatio)}`:'비교할 물질 없음',worst?`최고 ${num(worst.maxMass)} ÷ 참고 ${worst.rel.toLocaleString('ko-KR')} µg/m³`:'')],
        rows:all,
        columns:[{key:'label',label:'물질',get:r=>r.label,cls:'fileArchiveName',cell:r=>esc(r.label)+(r.label===r.name?'':`<small>${esc(r.name)}</small>`)},
          plain('mean','평균 (ppb)',r=>r.mean),plain('max','최고 (ppb)',r=>r.max),share('concShare','농도 비중'),share('ofpShare','오존 비중'),share('soaShare','초미세먼지 비중'),
          {key:'relRatio',label:'급성 참고농도 대비',get:r=>r.relRatio,cls:'num',cell:r=>none(r.rel)?'<span class="fileStatsNone">값 없음</span>':(r.relRatio>=1?`<strong>${pct(r.relRatio)} (초과)</strong>`:pct(r.relRatio))},
          {key:'law',label:'법정 분류',get:r=>r.law.length||null,cell:r=>r.law.map(l=>`<span class="lawTag" title="${esc(l.label)}">${esc(l.short)}</span>`).join('')||'-'},
          plain('rate','검출률',r=>r.rate,pct)],
        status:rows=>!rows.length?'성분별 농도(ppb) 열이 있는 파일이 없어 물질을 비교할 수 없습니다.':`물질 ${rows.length}종${state.sort?'':` · ${state.metric==='conc'?'평균 농도':state.metric==='ofp'?'오존 비중':'초미세먼지 비중'} 높은 순`}`,
        help:`${soa.list.length?(same?'초미세먼지 상위 물질은 다른 계수(FAC)로 계산해도 같습니다. ':`초미세먼지 상위 물질은 다른 계수(FAC)로 계산하면 ${esc(names(fac))}입니다. 두 계수에서 모두 상위인 물질부터 살펴보세요. `):''}급성 참고농도는 미국 캘리포니아의 1시간 건강 참고값이라, 순간 최고농도와의 비교는 확인할 물질을 고르는 데만 쓰세요. 법정 기준 초과를 뜻하지 않습니다.<details class="fileStatsDaily"><summary>계수 출처와 법정 분류 설명</summary>계수 없음은 출처 표에 값이 없는 물질이며 합계에서 빠집니다(오존 ${missing('mir')}종, 초미세먼지 ${missing('soap')}종).<br>법정 분류: ${MamoCoefficients.LAWS.map(l=>`${l.short}=${l.label}`).join(', ')}.<br>계수 출처: ${['mir','soap','fac','rel'].map(id=>{const s=MamoCoefficients.SOURCES[id];return `<a href="${s.url}" target="_blank" rel="noopener" title="${esc(s.name+' · '+s.status)}">${esc(s.label)}</a>`;}).join(' · ')}</details>`,
        csv:rows=>stats.componentsCsv(rows),file:'물질별'};
    }

    /** 산단 고르기 칸을 채우고 고른 산단의 파일만 돌려준다. 처음에는 측정일이 가장 많은 산단이다. all: '전체'도 고를 수 있는지. */
    function complexFiles(all){
      const list=stats.group(state.list,'complex').filter(g=>g.label!==stats.NONE).sort((a,b)=>b.days-a.days),select=byId('fileStatsComplex');
      if(!(all&&state.complex==='*')&&!list.some(g=>g.label===state.complex))state.complex=list[0]?.label||'*';
      select.innerHTML=(all||!list.length?`<option value="*">${list.length?'전체':'산단 미기록'}</option>`:'')+list.map(g=>`<option value="${esc(g.label)}">${esc(g.label)} (${g.days}일)</option>`).join('');select.value=state.complex;
      return state.complex==='*'?state.list:state.list.filter(s=>s.complex===state.complex);
    }

    /* ---------- 반복 고농도 구간 ---------- */
    function viewHotspot(){
      const result=stats.hotspots(complexFiles(true),{metric:state.metric,size:state.size}),places=facilities();
      for(const r of result.rows){r.near=stats.nearest(places,r.lat,r.lon);r.topLabel=r.top?species(r.top):'';}
      const strong=result.rows.filter(r=>r.level==='뚜렷').length;
      return {
        cards:[card('측정일',result.days+'일',`${state.size} m 구간 ${result.cells.toLocaleString('ko-KR')}칸 측정`),card('2일 이상 측정한 구간',result.repeatedCells.toLocaleString('ko-KR')+'칸','반복 여부를 볼 수 있는 구간'),card('반복 고농도 구간',result.rows.length+'칸',`뚜렷 ${strong}칸`)],
        draw:()=>drawMap(result),
        rows:result.rows,
        columns:[{key:'chance',label:'반복성',get:r=>r.chance,cell:r=>`<button type="button" class="sortButton" data-cell="${esc(r.id)}" title="지도에서 보기"><span class="fileStatsKey" style="background:${LEVELS.find(([name])=>name===r.level)[1]}"></span>${esc(r.level)}</button>`},
          {key:'ratio',label:'고농도일',get:r=>r.ratio,cls:'num',cell:r=>`${r.days}일 중 ${r.hotDays}일`},withBar('mean',`평균 (${unit()})`,r=>r.mean,num),plain('max','최고',r=>r.max),
          {key:'topLabel',label:'주요 성분',get:r=>r.topLabel,cell:r=>esc(r.topLabel||'-')},
          {key:'near',label:'가까운 사업장 (300 m 안)',get:r=>r.near?.distance,cls:'fileArchiveName',cell:r=>r.near?`${esc(r.near.name)} · ${Math.round(r.near.distance)} m`:'없음'},
          {label:'고농도 날짜',cell:r=>`<span title="${esc(r.dates.join(', '))}">${esc(r.dates.slice(-3).reverse().join(', '))}${r.dates.length>3?` 외 ${r.dates.length-3}일`:''}</span>`}],
        status:rows=>`${result.days<2?'서로 다른 날 측정한 파일이 2개 이상 있어야 반복 여부를 볼 수 있습니다.':rows.length?`반복 고농도 구간 ${rows.length}칸${state.sort?'':' · 반복이 뚜렷한 순'}`:result.repeatedCells?'2일 이상 되풀이해 높게 나온 구간이 없습니다.':'같은 구간을 2일 이상 측정한 곳이 없습니다. 구간 크기를 키우거나 같은 산단의 파일을 더 고르세요.'}${result.skipped.length?` · 구간이 ${stats.MIN_CELLS}칸보다 적어 뺀 파일 ${result.skipped.length}개`:''}`,
        help:`날마다 구간별 평균을 내어 그날 상위 10%에 든 구간을 고농도일로 셉니다. 서로 다른 날 2번 이상 고농도였던 구간만 보여 줍니다. 반복성은 우연히 그만큼 겹칠 확률로 나눕니다(뚜렷 1% 미만, 보통 5% 미만, 약함 그 이상). 구간이 많으면 우연히 뚜렷으로 나오는 칸도 있으니 이웃한 구간이 함께 높은지 보세요. 가까운 사업장은 위치를 알아보기 위한 정보이며 배출원이라는 뜻이 아닙니다.`,
        csv:rows=>stats.hotspotsCsv({...result,rows},state.metric),file:'반복고농도구간'};
    }
    function drawMap(result){
      const all=[...result.others,...result.rows];cells.clear();if(!all.length)return;
      visual.innerHTML=`<div class="fileStatsMap" id="fileStatsMap" role="region" aria-label="반복 고농도 구간 지도"></div><p class="fileStatsLegend">${LEVELS.map(([name,color])=>`<span><i class="fileStatsKey" style="background:${color}"></i>${name}</span>`).join('')}<span><i class="fileStatsKey" style="background:${OTHER}"></i>2일 이상 측정, 반복 없음</span></p>`;
      map=L.map('fileStatsMap',{preferCanvas:true});
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);L.control.scale({imperial:false}).addTo(map);
      const box=r=>stats.cellBounds(r,result.size*.96); // 칸 사이를 조금 띄워 축소해도 색이 테두리에 묻히지 않는다
      map.fitBounds(all.flatMap(box),{padding:[16,16],maxZoom:16,animate:false});
      for(const r of result.others)L.rectangle(box(r),{stroke:false,fillColor:OTHER,fillOpacity:.35}).bindTooltip(`측정 ${r.days}일 중 고농도 ${r.hotDays}일`).addTo(map);
      // 약한 것부터 그려 뚜렷한 구간이 위에 오게 한다.
      for(const r of result.rows.slice().reverse()){
        const color=LEVELS.find(([name])=>name===r.level)[1];
        cells.set(r.id,L.rectangle(box(r),{stroke:false,fillColor:color,fillOpacity:.78}).bindTooltip(`<b>${esc(r.level)}</b> · 측정 ${r.days}일 중 고농도 ${r.hotDays}일<br>평균 ${num(r.mean)} ${esc(unit())}${r.topLabel?' · '+esc(r.topLabel):''}`).addTo(map));
      }
    }

    /* ---------- 기준일 전·후 비교 ---------- */
    function viewCompare(){
      const list=complexFiles(false),dates=[...new Set(list.map(s=>s.date).filter(Boolean))].sort();
      const date=state.date||dates[Math.floor(dates.length/2)]||'';byId('fileStatsDate').value=date; // 직접 고른 날짜가 없으면 가운데 측정일
      const result=stats.compare(list,{metric:state.metric,date}),enough=result.beforeDays&&result.afterDays;
      const change=(title,row)=>card(title,enough?`${num(row.before)} → ${num(row.after)} (${signed(row.change)})`:'-',row.verdict);
      return {
        cards:[card('측정일',`전 ${result.beforeDays}일 · 후 ${result.afterDays}일`,date?'기준일 '+date:'측정일 미기록'),change(`일 중앙값 (${unit()})`,result.median),change(`일 상위 10% 기준 (${unit()})`,result.p90)],
        draw:()=>drawDaily(result),
        rows:result.species,
        columns:[{key:'label',label:'물질',get:r=>r.label,cell:r=>esc(r.label),cls:'fileArchiveName'},plain('before','전 평균 (ppb)',r=>r.before),plain('after','후 평균 (ppb)',r=>r.after),plain('change','변화',r=>r.change,signed)],
        status:()=>dates.length<2?'서로 다른 날 측정한 파일이 2개 이상 있어야 비교할 수 있습니다.':!enough?`기준일 ${result.beforeDays?'후':'전'}에 측정한 날이 없습니다. ${dates[1]}부터 ${dates.at(-1)} 사이에서 고르세요.`:`${state.complex==='*'?'산단 미기록':state.complex} · 물질별 농도 변화${state.sort?'':' · 농도 높은 순'}${result.undated?` · 측정일이 없어 뺀 파일 ${result.undated}개`:''}`,
        help:'하루를 자료 1개로 보고 전과 후를 비교합니다(같은 날 지점끼리는 서로 비슷해 지점 수로 비교하면 차이가 부풀려집니다). 판정은 우연히 이만큼 차이 날 확률이 5%보다 작을 때만 뚜렷하다고 적고, 측정일이 적으면 보류합니다. 계절·풍향·측정 경로가 달라도 농도는 바뀌므로, 뚜렷한 차이도 조치 효과라고 단정하지 마세요.',
        csv:()=>stats.compareCsv(result),file:'기준일비교'};
    }
    /** 날짜별 중앙값(점)과 상위 10% 기준(선 끝). 가로 굵은 선은 전·후 기간의 가운데 값이다. */
    function drawDaily(result){
      const days=result.daily;if(!days.length)return;
      const W=Math.max(280,visual.clientWidth||900),H=230,left=52,right=16,top=26,bottom=30,time=day=>Date.parse(day+'T00:00:00Z');
      const first=Math.min(time(days[0].date),time(result.date)),last=Math.max(time(days.at(-1).date),time(result.date)),span=Math.max(last-first,864e5);
      const x=t=>left+12+(t-first)/span*(W-left-right-24),high=Math.max(...days.map(d=>d.p90),1e-9),raw=high/4,power=10**Math.floor(Math.log10(raw)),step=[1,2,2.5,5,10].map(k=>k*power).find(k=>k>=raw),peak=step*Math.ceil(high/step),y=v=>H-bottom-v/peak*(H-top-bottom);
      const ticks=Array.from({length:Math.round(peak/step)+1},(_,i)=>i*step),color=d=>d.after?AFTER:BEFORE,cut=x(time(result.date)),near=cut>W/2;
      const level=(value,from,to,paint)=>none(value)?'':`<line x1="${from}" x2="${to}" y1="${y(value)}" y2="${y(value)}" stroke="${paint}" stroke-width="2" stroke-opacity=".55"/>`;
      visual.innerHTML=`<div class="fileStatsChart"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="날짜별 ${esc(label())} 중앙값과 상위 10% 기준">${ticks.map(v=>`<line x1="${left}" x2="${W-right}" y1="${y(v)}" y2="${y(v)}" stroke="#e2e8f0"/><text x="${left-8}" y="${y(v)+4}" text-anchor="end">${v.toLocaleString('ko-KR',{maximumFractionDigits:2})}</text>`).join('')}
        <line x1="${cut}" x2="${cut}" y1="${top-8}" y2="${H-bottom}" stroke="#475569" stroke-width="1.5" stroke-dasharray="4 3"/><text x="${cut+(near?-6:6)}" y="${top-10}" text-anchor="${near?'end':'start'}">기준일 ${esc(result.date)}</text>
        ${level(result.median.before,left+4,cut-6,BEFORE)}${level(result.median.after,cut+6,W-right-4,AFTER)}
        ${days.map(d=>`<line x1="${x(time(d.date))}" x2="${x(time(d.date))}" y1="${y(d.median)}" y2="${y(d.p90)}" stroke="${color(d)}" stroke-width="2"/><circle cx="${x(time(d.date))}" cy="${y(d.median)}" r="5" fill="${color(d)}" stroke="#fff" stroke-width="2"/>`).join('')}
        <text x="${x(time(days[0].date))}" y="${H-8}" text-anchor="${days.length>1?'start':'middle'}">${esc(days[0].date)}</text>${days.length>1?`<text x="${x(time(days.at(-1).date))}" y="${H-8}" text-anchor="end">${esc(days.at(-1).date)}</text>`:''}<text x="${left}" y="12">${esc(unit())}</text>
        ${days.map((d,i)=>`<rect data-day="${i}" x="${x(time(d.date))-12}" y="${top}" width="24" height="${H-top-bottom}" fill="transparent" tabindex="0" role="img" aria-label="${esc(d.date)} 중앙값 ${num(d.median)}, 상위 10% 기준 ${num(d.p90)} ${esc(unit())}"/>`).join('')}</svg><div class="fileStatsTip" hidden></div></div>
        <p class="fileStatsLegend"><span><i class="fileStatsKey round" style="background:${BEFORE}"></i>기준일 전</span><span><i class="fileStatsKey round" style="background:${AFTER}"></i>기준일 후</span><span>점: 그날 중앙값 · 세로선 끝: 그날 상위 10% 기준 · 가로선: 기간의 가운데 값</span></p>
        <details class="fileStatsDaily"><summary>날짜별 값 보기</summary><div class="resultDbTableWrap"><table class="resultDbTable"><thead><tr><th scope="col">측정일</th><th scope="col">구분</th><th scope="col" class="num">지점</th><th scope="col" class="num">중앙값</th><th scope="col" class="num">상위 10% 기준</th></tr></thead><tbody>${days.map(d=>`<tr><td>${esc(d.date)}</td><td>${d.after?'후':'전'}</td><td class="num">${d.n.toLocaleString('ko-KR')}</td><td class="num">${num(d.median)}</td><td class="num">${num(d.p90)}</td></tr>`).join('')}</tbody></table></div></details>`;
      const tip=visual.querySelector('.fileStatsTip'),show=event=>{
        const d=days[event.target.dataset?.day];if(!d){tip.hidden=true;return;}
        tip.textContent=`${d.date} · 중앙값 ${num(d.median)} · 상위 10% 기준 ${num(d.p90)} ${unit()} · 지점 ${d.n.toLocaleString('ko-KR')}개`;tip.hidden=false;
        tip.style.left=Math.max(0,Math.min(W-tip.offsetWidth,x(time(d.date))-tip.offsetWidth/2))+'px';tip.style.top=Math.max(0,y(d.p90)-tip.offsetHeight-8)+'px';
      };
      const svg=visual.querySelector('svg');svg.addEventListener('pointerover',show);svg.addEventListener('focusin',show);svg.addEventListener('pointerleave',()=>tip.hidden=true);svg.addEventListener('focusout',()=>tip.hidden=true);
    }

    /* ---------- 그리기 ---------- */
    const RENDER={group:viewGroup,species:viewSpecies,hotspot:viewHotspot,compare:viewCompare};
    function clear(){map?.remove();map=null;cells.clear();visual.innerHTML='';for(const id of ['fileStatsCards','fileStatsHead','fileStatsRows','fileStatsHelp'])byId(id).innerHTML='';byId('btnFileStatsCsv').disabled=true;table=null;}
    function controls(){
      byId('fileStatsTabs').hidden=state.single;byId('fileStatsMetric').value=state.metric;byId('fileStatsSize').value=String(state.size);
      dialog.querySelectorAll('[data-for]').forEach(item=>item.hidden=!item.dataset.for.split(' ').includes(state.view));
    }
    function render(){
      clear();if(!state.list.length){status.textContent='분석할 자료가 없습니다.'+state.note;return;}
      controls();
      for(const tab of tabs){const on=tab.dataset.view===state.view;tab.setAttribute('aria-selected',String(on));tab.tabIndex=on?0:-1;if(on){byId('fileStatsPanel').setAttribute('aria-labelledby',tab.id);tab.scrollIntoView({block:'nearest',inline:'nearest'});}}
      table=RENDER[state.view]();
      byId('fileStatsCards').innerHTML=table.cards.join('');byId('fileStatsHelp').innerHTML=table.help;table.draw?.();renderTable();
    }
    function renderTable(){
      const {columns}=table,column=state.sort&&columns.find(c=>c.key===state.sort.key);
      const rows=column?sortBy(table.rows,column.get,state.sort.direction):table.rows,peaks=columns.map(c=>c.cls==='fileStatsMean'?rows.reduce((m,r)=>Math.max(m,c.get(r)??0),0):0);
      byId('fileStatsHead').innerHTML=headCells(columns,state.sort||{});
      byId('fileStatsRows').innerHTML=rows.map(r=>`<tr>${columns.map((c,i)=>`<td${c.cls?` class="${c.cls}"`:''}${c.cls==='fileArchiveName'&&typeof c.get(r)==='string'?` title="${esc(c.get(r))}"`:''}>${c.cell(r,peaks[i])}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${columns.length}" class="resultDbEmpty">보여 줄 자료가 없습니다.</td></tr>`;
      status.textContent=table.status(rows)+state.note;byId('btnFileStatsCsv').disabled=!rows.length;byId('fileStatsTableWrap').classList.toggle('long',rows.length>6);table.shown=rows;
    }
    function change(values){Object.assign(state,{sort:null},values);render();}
    tabs.forEach((tab,i)=>{
      tab.onclick=()=>change({view:tab.dataset.view});
      tab.onkeydown=event=>{const next={ArrowRight:(i+1)%tabs.length,ArrowLeft:(i+tabs.length-1)%tabs.length,Home:0,End:tabs.length-1}[event.key];if(next===undefined)return;event.preventDefault();tabs[next].focus();tabs[next].click();};
    });
    byId('fileStatsMetric').onchange=event=>change({metric:event.target.value});
    byId('fileStatsSize').onchange=event=>change({size:Number(event.target.value)});
    byId('fileStatsComplex').onchange=event=>change({complex:event.target.value});
    byId('fileStatsDate').onchange=event=>change({date:event.target.value});
    byId('fileStatsKeys').addEventListener('click',event=>{const button=event.target.closest('button[data-key]');if(button)change({key:button.dataset.key});});
    byId('fileStatsHead').addEventListener('click',event=>{
      const button=event.target.closest('button[data-sort]');if(!button)return;const key=button.dataset.sort;
      // First click: numbers high→low, text A→Z, 확률·날짜·거리 낮은 순; clicking again reverses.
      state.sort=state.sort?.key===key?{key,direction:-state.sort.direction}:{key,direction:['label','from','chance','topLabel','near'].includes(key)?1:-1};renderTable();
    });
    byId('fileStatsRows').addEventListener('click',event=>{
      const cell=cells.get(event.target.closest('button[data-cell]')?.dataset.cell);if(!cell)return;
      map.fitBounds(cell.getBounds(),{maxZoom:16,animate:false});cell.openTooltip();byId('fileStatsMap').scrollIntoView({block:'nearest'});
    });
    byId('btnFileStatsCsv').onclick=()=>download(new Blob(['﻿'+table.csv(table.shown)],{type:'text/csv;charset=utf-8'}),`대기오염분석_통계_${table.file}_${new Date(Date.now()+9*3600e3).toISOString().slice(0,10).replace(/-/g,'')}.csv`);
    byId('btnCloseFileStats').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>{if(dialog.open)return;session++;clear();state=fresh();});
    return {
      /** 창을 열고 읽는 중 표시를 시작한다. 돌려주는 번호는 progress·show에 넘긴다(그사이 창을 닫으면 무시된다). */
      open(source,{single=false,metric='conc'}={}){
        state={...fresh(),single,metric,view:single?'species':'group'};clear();status.textContent='';byId('fileStatsSource').textContent=source;
        controls();
        if(!dialog.open)dialog.showModal();return ++session;
      },
      progress(id,text){if(id!==session)return false;status.textContent=text;return true;},
      show(id,list,note=''){if(id!==session)return;state.list=list;state.note=note;render();},
      close(){if(dialog.open)dialog.close();}
    };
  }
  globalThis.MamoStatsWorkspace={mount};
})();
