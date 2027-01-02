// 바람과 농도 그림: 바람 붙이기, 폴라플롯 계산식, 방위·정온·계급, 사업장 중심, 표와 보고서. 기상청은 부르지 않는다.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),polar=require('../src/polar.js'),air=require('../src/air.js');
const near=(actual,expected,gap=1e-9)=>assert.ok(Math.abs(actual-expected)<=gap,`${actual} ≠ ${expected}`);
const at=text=>Date.parse(text+'+09:00'),MEAN=polar.STATS[0],HIGH25=polar.STATS[1];
/** 늘 같은 순서로 나오는 0–1 난수. */
function dice(seed=7){let x=seed;return ()=>{x=(x*16807)%2147483647;return x/2147483647;};}
const wind=(wd,ws,value,n=1,place={lat:37.3,lon:126.7})=>Array.from({length:n},()=>({value,wd,ws,...place}));
const point=(time,chem,extra={})=>({time,lat:37.3,lon:126.7,wd:null,ws:0,tvoc:0,chem,...extra});
const pick=(run,key)=>run.columns.find(c=>c.key===key);

test('빈칸은 빼고, 음수는 0으로 보고, 모든 성분이 빈 행의 합산값 0은 쓰지 않는다',()=>{
  const points=[point('10:00:00',{Toluene:5,Benzene:0},{tvoc:5}),point('10:00:10',{Toluene:0,Benzene:0},{tvoc:0}),point('10:00:20',{Toluene:0,Benzene:0},{tvoc:0}),point('10:00:30',{Toluene:-1,Benzene:2},{tvoc:1})];
  const rawRows=[{Toluene:'5',Benzene:''},{Toluene:'',Benzene:' '},{Toluene:'0',Benzene:'0'},{Toluene:'-1',Benzene:'2'}];
  const run=polar.run({points,chemicals:['Toluene','Benzene'],units:{Toluene:'ppb',Benzene:'ppb'},rawRows});
  assert.deepEqual(pick(run,'toluene|ppb').values,[5,null,0,0]);assert.deepEqual(pick(run,'benzene|ppb').values,[null,null,0,2]);
  assert.deepEqual(pick(run,'tvoc').values,[5,null,0,1]);assert.equal(pick(run,'toluene|ppb').label,'톨루엔');
  assert.ok(pick(run,'ofp'));assert.ok(pick(run,'soa'));assert.equal(run.file,null);
});
test('먼지 파일은 단위의 괄호를 벗기고, 원본 열 이름이 달라도 값을 읽는다',()=>{
  const points=[point('10:00:00',{'PM2.5':20,NO2:12}),point('10:00:10',{'PM2.5':30,NO2:0})];
  const run=polar.run({points,chemicals:['PM2.5','NO2'],units:{'PM2.5':'(µg/m³)',NO2:'(ppb)'},rawRows:[{'PM2.5 (µg/m³)':'20',NO2:'12'},{'PM2.5 (µg/m³)':'30',NO2:''}]});
  assert.deepEqual(run.columns.map(c=>[c.key,c.label,c.unit,c.values]),[['PM2.5|µg/m³','PM2.5','µg/m³',[20,30]],['NO2|ppb','NO2','ppb',[12,null]]]);
});
test('같은 물질은 이름이 달라도 한 항목으로 모으고, 단위가 다르면 나눈다',()=>{
  const make=(name,unit,value)=>polar.run({points:[point('10:00:00',{[name]:value})],chemicals:[name],units:{[name]:unit}});
  const runs=[make('Toluene','ppb',1),make('톨루엔','(ppb)',2),make('Toluene','ppm',3)];
  assert.deepEqual(polar.columnsOf(runs).filter(c=>!['ofp','soa'].includes(c.key)).map(c=>c.key),['toluene|ppb','Toluene|ppm']);
  assert.deepEqual(polar.samples(runs,'toluene|ppb','kma').map(p=>p.value),[1,2]);
});
test('파일의 바람 열: 풍향이 빈 지점은 바람 없음, 풍속이 모두 0이면 센서가 없던 파일로 본다',()=>{
  const run=(...winds)=>polar.run({points:winds.map(([wd,ws])=>point('10:00:00',{A:1},{wd,ws})),chemicals:['A'],units:{A:'ppb'}});
  assert.deepEqual(run([360,1.24],[null,2],[90,0]).file,[{wd:0,ws:1.2},null,{wd:90,ws:0}]);
  assert.equal(run([0,0],[0,0]).file,null);assert.equal(run([null,0],[400,3]).file,null);
});
test('측정일이 없으면 시각을 지어내지 않고, 날짜를 주면 밤샘 측정도 이어 붙인다',()=>{
  const run=polar.run({filename:'a.txt',points:['23:59:30','00:00:10'].map(t=>point(t,{A:1})),chemicals:['A']});
  assert.equal(run.source,null);assert.equal(polar.rangeOf(run),null);
  const dated=polar.redate({...run,kma:[1],station:{}},'2026-12-02');
  assert.deepEqual([dated.source,dated.kma,dated.station],['date',null,null]);assert.deepEqual(dated.at,[at('2026-12-02T23:59:00'),at('2026-12-03T00:00:00')]);
  assert.deepEqual(polar.rangeOf(dated,at('2026-12-31T00:00:00')),{tm1:'202612022359',tm2:'202612030001'});
  // 방금 끝난 측정은 아직 오지 않은 1분 뒤를 묻지 않는다.
  assert.equal(polar.rangeOf(dated,at('2026-12-03T00:00:00')).tm2,'202612030000');
  const long=polar.run({points:['2026-12-01 10:00:00','2026-12-02 10:01:00'].map(t=>point(t,{A:1})),chemicals:['A']});
  assert.throws(()=>polar.rangeOf(long,at('2026-12-31T00:00:00')),{code:'range-too-long'});
});
test('기상청 10분 평균은 그 측정이 든 1분의 끝 시각 값을 쓰고, 비면 5분 안에서 가까운 값을 쓴다',()=>{
  const run=polar.run({filename:'x.txt',points:['10:34:20','10:36:00','10:41:59','10:50:00'].map(t=>point(t,{A:1})),chemicals:['A'],date:'2026-12-02'}),minute=(hm,wd)=>({time:'20261202'+hm,wd,ws:2.04});
  const done=polar.attach(run,{minutes:[minute('1034',34),minute('1035',35),minute('1036',36),minute('1044',44)],station:{stn:565,name:'시흥',dist:7.72},retrievedISO:'2026-12-02T03:00:00Z'});
  // 10:34대 → 10:35 값, 10:36 → 10:37이 없어 10:36, 10:41 → 10:42가 없고 10:44가 가장 가깝다, 10:50 → 5분 안에 없음
  assert.deepEqual(done.kma,[{wd:35,ws:2},{wd:36,ws:2},{wd:44,ws:2},null]);
  assert.equal(done.station.name,'시흥');assert.equal(polar.windsOf(done,'file'),done.kma);assert.equal(run.kma,null);
  assert.deepEqual(polar.sourceLines([done],'kma'),['x.txt · 2026-12-02 10:34~10:50','바람: 기상청 AWS 시흥(565) 10분 평균 · 측정 구역에서 7.7 km']);
});
test('바람의 출처를 파일 바람과 기상청 관측소별 파일 수로 적는다',()=>{
  const run=(filename,date,extra)=>({...polar.run({filename,points:[point('10:00:00',{A:1})],chemicals:['A'],date}),...extra});
  const list=[run('a','2026-12-02',{file:[{wd:1,ws:1}]}),run('b','2026-11-01',{kma:[{wd:1,ws:1}],station:{stn:565,name:'시흥',dist:2}}),run('c','2026-12-05',{kma:[{wd:1,ws:1}],station:{stn:565,name:'시흥',dist:8}}),run('d','2026-12-04',{kma:[{wd:1,ws:1}],station:{stn:119}})];
  assert.deepEqual(polar.sourceLines(list,'file'),['측정 파일 4개 · 2026-11-01 ~ 2026-12-05','바람: 측정 파일의 풍향·풍속 열 (1개 파일) / 기상청 AWS 10분 평균 · 시흥(565) 2개 파일, 지점(119) 1개 파일']);
  assert.match(polar.sourceLines(list.slice(1,3),'kma')[1],/시흥\(565\) 10분 평균 · 측정 구역에서 8\.0 km$/);
  assert.equal(polar.sourceLines([run('e',null)],'kma')[1],'바람: 자료 없음');
});

test('16방위는 22.5°씩이고 북쪽은 348.75°부터 11.25°까지, 정온은 방향 없이 따로 센다',()=>{
  assert.deepEqual([0,11.2,11.3,90,191.2,348.7,348.8,360,-5].map(polar.nameOf),['북','북','북북동','동','남','북북서','북','북','북']);
  const list=[...wind(350,2,10),...wind(5,2,20),...wind(90,.4,99),...wind(90,.5,40)],{rows,calm,all}=polar.sectors(list,null);
  assert.deepEqual([rows[0].n,rows[0].mean,rows[4].n,rows[4].mean,calm.n,calm.mean,all.n],[2,15,1,40,1,99,4]);
});
test('고농도 비율은 그 풍향의 자료 가운데 전체 상위에 든 자료의 몫이다(조건부확률함수)',()=>{
  // 서풍 20개 중 15개, 동풍 60개 중 5개가 상위 25%(20개)에 든다.
  const list=[...wind(270,2,100,15),...wind(270,2,1,5),...wind(90,2,100,5),...wind(90,2,1,55)],figure=polar.figure('rose',list,{label:'A',unit:'ppb',stat:HIGH25,lines:[]}),rows=figure.record.sectors.rows;
  near(rows[12].high,.75);near(rows[4].high,5/60);near(figure.record.sectors.all.high,.25);
  // 기준값과 같은 값은 넘은 것이 아니다: 값이 모두 같으면 고농도도 없다.
  assert.equal(polar.figure('rose',wind(270,2,7,20),{label:'A',unit:'ppb',stat:HIGH25}).record.sectors.all.high,0);
  assert.match(figure.svg,/가장 높은 풍향: 서 \(75%\)/);assert.equal(figure.table.rows.at(-1).total,true);
});
test('폴라플롯의 모든 칸이 논문 식(풍향 가우스 10°, 풍속 에파네치니코프 1 m/s)을 그대로 푼 값과 같다',()=>{
  const random=dice(),list=Array.from({length:240},()=>({value:random()*50,wd:Math.floor(random()*360),ws:Math.round(random()*50)/10,lat:37,lon:127})),s=polar.surface(list,MEAN,null),windy=list.filter(p=>p.ws>polar.CALM);
  let cells=0,empty=0;
  s.values.forEach((row,k)=>row.forEach((value,d)=>{
    const u=(k+.5)*s.limit/s.values.length,gap=wd=>Math.abs(((wd-d*2)%360+540)%360-180);let w=0,total=0,n=0;
    for(const p of windy){const g=gap(p.wd),x=Math.abs(p.ws-u);if(g<=11.25&&x<=.5)n++;if(g>30||x>=1)continue;const weight=Math.exp(-.5*(g/10)**2)*(1-x*x);w+=weight;total+=weight*p.value;}
    if(u<=polar.CALM||n<polar.MIN){assert.equal(value,null);empty++;return;}
    near(value,total/w);assert.equal(s.counts[k][d],n);cells++;
  }));
  assert.ok(cells>1000&&empty>1000,`${cells}/${empty}`);
});
test('심어 둔 배출원의 바람을 찾고, 북쪽을 걸친 자료도 이어서 본다',()=>{
  const random=dice(3),field=(wd0,ws0)=>Array.from({length:4000},()=>{const wd=random()*360,ws=.5+random()*5,gap=Math.abs(((wd-wd0)%360+540)%360-180);return {value:5+60*Math.exp(-.5*(gap/20)**2-.5*((ws-ws0)/.8)**2),wd,ws:Math.round(ws*10)/10,lat:37,lon:127};});
  for(const [wd0,ws0] of [[315,2.6],[0,3.2],[184,1.4]]){const {peak,limit}=polar.surface(field(wd0,ws0),MEAN,null);assert.ok(Math.abs(((peak.wd-wd0)%360+540)%360-180)<=8,`${peak.wd}° ≠ ${wd0}°`);near(peak.ws,ws0,.5);assert.ok(limit>=5);}
  const flat=polar.surface(field(0,3).map(p=>({...p,value:7})),MEAN,null);near(flat.min,7);near(flat.max,7);
});
test('자료가 3개보다 적은 바람은 비우고, 최고 자리는 자료가 10개 이상인 곳에서 먼저 고른다',()=>{
  assert.equal(polar.figure('polar',wind(90,2,10,2),{label:'A',unit:'ppb'}),null);assert.equal(polar.figure('rose',wind(90,2,10,2),{label:'A',unit:'ppb'}),null);
  const list=[...wind(90,2,500,4),...wind(270,2,50,30)],options={label:'A',unit:'ppb',lines:['파일','바람']};
  const plot=polar.figure('polar',list,options),rose=polar.figure('rose',list,options);
  assert.equal(polar.nameOf(plot.record.peak.windFromDeg),'서');near(plot.record.peak.value,50);assert.match(plot.facts[0][2],/빗금 제외$/);assert.match(plot.svg,/url\(#windFew\)/);
  assert.deepEqual([rose.record.peak.windFrom,rose.record.peak.count],['서',30]);assert.match(rose.svg,/50\.0 ppb, 빗금 제외/);
  // 충분한 곳이 하나도 없으면 적은 곳에서 고르되 참고용이라고 적는다.
  assert.match(polar.figure('polar',wind(90,2,10,4),options).facts[0][2],/자료가 적어 참고용/);
  assert.doesNotMatch(polar.figure('polar',wind(90,2,10,40),options).svg,/빗금/);
});
test('여러 파일이면 방향마다 몇 개 파일에서 온 자료인지 세고, 파일 하나면 그 열을 두지 않는다',()=>{
  const day=(run,list)=>list.map(p=>({...p,run})),options={label:'A',unit:'ppb',lines:[],center:{name:'가운데',lat:37.3005,lon:126.7}};
  const list=[...day(0,wind(270,2,90,20)),...day(0,wind(90,2,10,10)),...day(1,wind(90,2,12,10)),...day(2,wind(92,2.3,11,10))];
  const plot=polar.figure('polar',list,options),rose=polar.figure('rose',list,options),place=polar.figure('around',list,options);
  // 서풍은 파일 하나(하루), 동풍은 세 파일
  assert.deepEqual([plot.peakFiles,rose.peakFiles,place.peakFiles],[1,1,3]);assert.match(plot.facts[0][2],/가까운 자료 20개\(파일 1개\)/);assert.match(rose.facts[0][2],/자료 20개\(파일 1개\)/);
  for(const figure of [plot,rose]){const at=figure.table.head.indexOf('파일');assert.equal(at,2);assert.deepEqual([4,12].map(i=>figure.table.rows[i].cells[at]),['3개','1개']);assert.equal(figure.table.raw[0][3],'파일 수');assert.equal(figure.table.raw[5][3],3);assert.ok(figure.table.raw.every(row=>row.length===figure.table.raw[0].length));assert.ok(figure.table.rows.every(row=>row.cells.length===figure.table.head.length));}
  assert.equal(place.table.raw[0][4],'파일 수');assert.ok(place.table.raw.every(row=>row.length===place.table.raw[0].length));
  const single=polar.figure('rose',wind(270,2,90,20),options);assert.equal(single.table.head.includes('파일'),false);assert.doesNotMatch(single.facts[0][2],/파일/);
  const runs=['a','b'].map(filename=>polar.run({filename,points:[point('10:00:00',{A:1},{wd:90,ws:2})],chemicals:['A']}));assert.deepEqual(polar.samples(runs,'A|ppb','file').map(p=>p.run),[0,1]);
});
test('모두 정온이면 바람장미만 그리고, 정온 평균은 가운데에 따로 둔다',()=>{
  const calm=wind(0,.2,30,5);assert.equal(polar.figure('polar',calm,{label:'A',unit:'ppb'}),null);assert.equal(polar.figure('rose',calm,{label:'A',unit:'ppb'}),null);
  const rose=polar.figure('wind',calm,{lines:[]});assert.equal(rose.record.calmShare,1);assert.match(rose.svg,/없음\(모두 정온\)/);
  const s=polar.surface([...calm,...wind(90,2,10,5)],MEAN,null);assert.equal(s.center,30);assert.equal(s.max,30);
  const plot=polar.figure('polar',[...calm,...wind(90,2,10,5)],{label:'A',unit:'ppb'});assert.match(plot.hit(plot.cx,plot.cy),/^정온\(0\.4 m\/s 이하\) · 평균 30\.0 ppb · 최고 30\.0 · 자료 5개$/);
});
test('바람장미: 계급 경계와 빈도의 합',()=>{
  const speeds=[.4,.5,1.5,1.6,3.3,3.4,7.9,8,13.8,13.9,25],list=speeds.flatMap(ws=>wind(200,ws,1)),{rows,calm,n,speed}=polar.windRose(list);
  assert.equal(calm,1);assert.equal(n,11);assert.deepEqual(rows[9].counts,[2,2,2,2,2]);near(speed,speeds.reduce((a,b)=>a+b)/11);
  const random=dice(5),many=Array.from({length:500},()=>({value:0,wd:random()*360,ws:Math.round(random()*90)/10,lat:0,lon:0})),figure=polar.figure('wind',many,{lines:[]});
  near(figure.record.calmShare+figure.record.sectors.reduce((sum,r)=>sum+r.counts.reduce((a,b)=>a+b),0)/500,1);
  near(figure.table.raw.slice(1).reduce((sum,row)=>sum+row.at(-2),0),100,1e-6);assert.equal(figure.coverage,16);
});
test('사업장 중심: 방위·거리 칸, 범위, 풍하와 풍상',()=>{
  const center={name:'가상공장',lat:37.3,lon:126.7},east=m=>({lat:37.3,lon:126.7+m/(111320*Math.cos(37.3*Math.PI/180))}),north=m=>({lat:37.3+m/111320,lon:126.7});
  // 서풍(270°)이면 동쪽이 풍하다. 북쪽은 어느 쪽도 아니다.
  const list=[...wind(270,2,80,12,east(150)),...wind(270,2,20,12,east(-150)),...wind(270,2,50,12,north(150)),...wind(90,.3,1,6,east(450)),...wind(270,2,9,1,east(2900))],a=polar.around(list,center);
  assert.equal(a.radius,500);assert.equal(a.outside,1);assert.deepEqual([a.down.n,a.down.mean,a.up.n,a.up.mean],[12,80,12,20]);
  assert.equal(a.cells[1][4].n,12);assert.equal(a.cells[1][12].mean,20);assert.equal(a.cells[1][0].mean,50);assert.equal(a.cells[4][4].n,6);near(a.wind.wd,270);near(a.wind.steady,1);near(a.nearest,150,1);
  const figure=polar.figure('around',list,{label:'톨루엔',unit:'ppb',lines:[],center});
  assert.equal(figure.title,'가상공장 중심 톨루엔');assert.deepEqual(figure.record.peak,{bearing:'동',distanceM:[100,200],value:80,count:12,files:1});assert.match(figure.facts[0][2],/풍상의 4\.0배/);assert.match(figure.svg,/배출원이라는 뜻은 아닙니다/);
  assert.match(figure.hit(figure.cx+figure.R*.3,figure.cy),/^동쪽 100–200 m · 평균 80\.0 ppb/);
  // 바람이 없어도 그리고, 범위 안에 자료가 없으면 가장 가까운 거리를 알려 준다.
  const still=polar.figure('around',list.map(p=>({...p,wd:null,ws:null})),{label:'A',unit:'ppb',lines:[],center});assert.deepEqual([still.facts[0][1],still.facts[1][1]],['–','–']);
  const empty=polar.figure('around',wind(270,2,1,9,east(900)),{label:'A',unit:'ppb',lines:[],center,radius:200});assert.equal(empty.empty,true);assert.equal(empty.radius,200);near(empty.nearest,900,2);
});
test('색 단계와 축은 값의 범위를 모두 덮고 깔끔한 경계를 쓴다',()=>{
  for(const [min,max,zero] of [[0,1,true],[3,97,false],[62.1,71.6,false],[.0012,.0049,false],[100,104321,false],[5,5,false],[0,.25,true]]){
    const s=polar.shades(min,max,zero);assert.ok(s.colors.length>=1&&s.colors.length<=7);if(max===min){assert.equal(s.of(min),0);continue;}
    assert.ok(s.edges[0]<=min&&s.edges.at(-1)>=max*(1-1e-9),JSON.stringify(s.edges));assert.equal(s.edges.length,s.colors.length+1);
    for(const v of [min,(min+max)/2,max]){const i=s.of(v);assert.ok(v>=s.edges[i]*(1-1e-9)&&v<=s.edges[i+1]*(1+1e-9),`${v} ${s.edges}`);}
  }
  for(const max of [.03,1,2.3,7.9,100,4321]){const {end,ticks}=polar.axis(max);assert.ok(end>=max&&ticks.length>=2&&ticks.length<=5,`${max} ${ticks}`);assert.equal(ticks.at(-1),+end.toPrecision(6));}
});
test('그림 네 가지: 깨진 숫자가 없고, 이름은 글자로만 넣고, 좁은 화면에서도 글자가 밖으로 나가지 않는다',()=>{
  const random=dice(11),evil='<img src=x onerror=alert(1)>&"공장"',list=Array.from({length:600},(_,i)=>({value:random()*40,wd:(200+random()*120)%360,ws:Math.round(random()*40)/10,lat:37.3+random()*.01,lon:126.7+random()*.01}));
  for(const [kind] of polar.KINDS)for(const stat of polar.STATS)for(const width of [300,640]){
    const figure=polar.figure(kind,list,{width,label:evil,unit:'ppb',stat,lines:[evil,'바람: '+'가'.repeat(80)],sample:true,center:{name:evil,lat:37.305,lon:126.705}});
    assert.doesNotMatch(figure.svg,/NaN|undefined|Infinity|null/,`${kind} ${stat.id}`);assert.doesNotMatch(figure.svg,/<img/);assert.match(figure.svg,/&lt;img/);assert.match(figure.svg,/가상 예시 · 실제 관측 아님/);
    assert.equal((figure.svg.match(/<(svg|g|text|pattern)\b/g)||[]).length,(figure.svg.match(/<\/(svg|g|text|pattern)>/g)||[]).length);assert.equal(figure.W,width);
    for(const [,x,y] of figure.svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"/g))assert.ok(x>=0&&x<=figure.W&&y>=0&&y<=figure.H);
    const columns=figure.table.head.length;assert.ok(figure.table.rows.every(row=>row.cells.length===columns),kind);assert.ok(figure.table.raw.every(row=>row.length===figure.table.raw[0].length));
    assert.equal(typeof figure.hit(figure.cx,figure.cy),'string');assert.equal(figure.hit(2,2),null);assert.ok(figure.coverage===undefined||figure.coverage<=16);
  }
});
test('바람을 붙인 측정값 CSV: openair가 읽는 열 이름, 좌표와 값은 그대로',()=>{
  const run=polar.attach(polar.run({filename:'a.txt',points:[point('10:00:05',{Toluene:.1+.2},{lat:37.123456,lon:126.718124}),point('10:00:20',{Toluene:3})],chemicals:['Toluene'],units:{Toluene:'ppb'},date:'2026-12-02'}),{minutes:[{time:'202612021001',wd:271.4,ws:2.8}],station:{stn:565,name:'시흥'}});
  const [head,first]=polar.samplesCsv([run,{...polar.run({filename:'b.txt',points:[point('x',{Benzene:1})],chemicals:['Benzene']})}],'kma'),row=Object.fromEntries(head.map((name,i)=>[name,first[i]]));
  assert.deepEqual(head.slice(0,8),['file','time_in_file','date','latitude','longitude','ws','wd','wind_source']);
  assert.deepEqual([row.date,row.latitude,row.longitude,row.ws,row.wd,row['톨루엔 (ppb)'],row['벤젠 (ppb)']],['2026-12-02 10:00',37.123456,126.718124,2.8,271.4,.3,'']);assert.match(row.wind_source,/시흥\(565\) 10분 평균/);
  assert.deepEqual(polar.samplesCsv([polar.run({filename:'b.txt',points:[point('x',{Benzene:1})],chemicals:['Benzene']})],'kma')[1].slice(0,8),['b.txt','x','',37.3,126.7,'','','']);
});
test('보고서·기록·요약은 넣은 그림만 번호를 이어 적고, 그림이 없으면 아무것도 넣지 않는다',async()=>{
  const scope=vm.createContext({MamoPolar:polar,MamoAir:air});vm.runInContext(await fs.readFile(new URL('../src/polar-workspace.js',import.meta.url),'utf8'),scope);
  const {report,record,summaryText}=scope.MamoPolarWorkspace,figure=polar.figure('rose',wind(270,2,50,30),{label:'톨루엔',unit:'ppb',lines:['a<b>.txt','바람: 시험']});
  const kept=[1,2].map(()=>({title:figure.title+' <평균>',lines:['a<b>.txt','바람: 시험'],svg:figure.svg,facts:figure.facts,record:{type:'rose'}})),html=report(kept,'6. 바람과 농도',3);
  assert.match(html,/^<h2 class="pageBreak">6\. 바람과 농도<\/h2>/);assert.match(html,/그림 3\. 톨루엔 오염장미 &lt;평균&gt;\. a&lt;b&gt;\.txt · 바람: 시험/);assert.match(html,/그림 4\./);assert.ok(html.includes(polar.LIMITATION));
  for(const source of polar.SOURCES)assert.ok(html.includes(`href="${source.url}"`));
  assert.equal(report([],'6.',3),'');assert.deepEqual(JSON.parse(JSON.stringify(record(kept)[0])),{title:'톨루엔 오염장미 <평균>',type:'rose'});assert.equal(summaryText([]),'보고서에 넣은 그림 없음');assert.equal(summaryText(kept),'톨루엔 오염장미 <평균>, 톨루엔 오염장미 <평균>');
});
