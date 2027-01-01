import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),stats=require('../src/archive-stats.js');

const pts=(rows)=>rows.map(([toluene,benzene],i)=>({id:i+1,lat:37.3,lon:126.7,chem:{Toluene:toluene,Benzene:benzene}}));
const index=[{sido:'경기도',sigungu:'시흥시',lat:37.3,lon:126.7},{sido:'경기도',sigungu:'김포시',lat:37.6,lon:126.7}];
const file=(filename,rows)=>stats.summarizeFile({filename,points:pts(rows),chemicals:['Toluene','Benzene'],index});

test('file summary reads date·산단·지역 from the name and ignores zero/negative/blank values',()=>{
  const s=file('261202_시흥 국가 시화.txt',[[10,2],[0,4],[-1,''],[30,null]]);
  assert.equal(s.date,'2026-12-02');assert.equal(s.month,'2026-12');assert.equal(s.complex,'시화');assert.equal(s.category,'국가');
  assert.equal(s.sido,'경기도');assert.equal(s.sigungu,'시흥시');assert.equal(s.pointCount,4);
  assert.deepEqual({n:s.chem.Toluene.n,sum:s.chem.Toluene.sum,max:s.chem.Toluene.max},{n:2,sum:40,max:30});
  assert.equal(s.chem.Benzene.n,2);
});
test('groups use point-weighted means, sort by mean and keep 미기록 last',()=>{
  const list=[
    file('261201_시흥 국가 시화.txt',[[10,0],[20,0]]),          // total 10, 20
    file('261202_시흥 국가 시화.txt',[[60,0]]),                 // total 60
    file('261203_김포 일반 상마.txt',[[100,20],[100,20]]),      // total 120, 120
    file('noname.txt',[[1,1]])
  ];
  const byComplex=stats.group(list,'complex');
  assert.deepEqual(byComplex.map(r=>r.label),['상마','시화','noname']);
  const sihwa=byComplex[1];assert.equal(sihwa.files,2);assert.equal(sihwa.points,3);assert.equal(sihwa.mean,30);assert.equal(sihwa.max,60);
  assert.equal(sihwa.from,'2026-12-01');assert.equal(sihwa.to,'2026-12-02');
  assert.deepEqual(byComplex[0].top.map(c=>c.name),['Toluene','Benzene']);
  const bySigungu=stats.group(list,'sigungu');
  assert.deepEqual(bySigungu.map(r=>r.label).slice(0,2),['경기도 김포시','경기도 시흥시']);
  const byMonth=stats.group(list,'month');assert.deepEqual(byMonth.map(r=>r.label),['2026-12',stats.NONE]);
  assert.equal(stats.group(list,'file').length,4);
});
test('csv quotes labels and rounds to one decimal',()=>{
  const text=stats.csv(stats.group([file('261201_시흥 국가 "A,B".txt',[[1.25,0]])],'complex'),'산단');
  const [head,row]=text.split('\r\n');assert.ok(head.startsWith('산단,파일 수'));
  assert.ok(row.startsWith('"""A,B""",1,1,1,1.3,,1.3,1.3,1.3,2026-12-01,2026-12-01,Toluene,1.3'));
});
test('files with only a TVOC column use the parsed TVOC value as 합산농도',()=>{
  const s=stats.summarizeFile({filename:'261204_시흥 국가 시화.csv',points:[{lat:37.3,lon:126.7,chem:{},tvoc:10},{lat:37.3,lon:126.7,chem:{},tvoc:30}],chemicals:[],index});
  assert.equal(s.total.n,2);assert.equal(s.total.sum,40);assert.equal(s.total.max,30);
});
test('describe: sample sd, median and 90th percentile by linear interpolation',()=>{
  const d=stats.describe([40,10,30,20]);
  assert.equal(d.mean,25);assert.equal(d.median,25);assert.equal(d.max,40);
  assert.ok(Math.abs(d.sd-12.909944)<1e-5);assert.ok(Math.abs(d.p90-37)<1e-9);
  assert.deepEqual(stats.describe([]),{n:0,mean:null,sd:null,median:null,p90:null,max:null});
  assert.equal(stats.describe([5]).sd,null);
});
test('group rows carry sd·median·p90 and 일별 is chronological',()=>{
  const list=[file('261203_시흥 국가 시화.txt',[[10,0],[20,0]]),file('261201_시흥 국가 시화.txt',[[60,0]])];
  const row=stats.group(list,'complex')[0];
  assert.equal(row.median,20);assert.equal(row.max,60);assert.ok(row.sd>0);assert.ok(row.p90>20&&row.p90<60);
  assert.deepEqual(stats.group(list,'date').map(r=>r.label),['2026-12-01','2026-12-03']);
});
test('overall figures and per-component table',()=>{
  const list=[file('261201_시흥 국가 시화.txt',[[10,0],[20,5]]),file('261203_김포 일반 상마.txt',[[100,0],[0,0]])];
  const o=stats.overall(list);
  assert.equal(o.files,2);assert.equal(o.points,4);assert.equal(o.n,3);assert.equal(o.max,100);assert.equal(o.maxFile,'261203_김포 일반 상마.txt');
  assert.equal(o.from,'2026-12-01');assert.equal(o.to,'2026-12-03');
  const c=stats.components(list);
  assert.deepEqual(c.map(x=>x.name),['Toluene','Benzene']);
  assert.deepEqual({detected:c[0].detected,rate:c[0].rate,max:c[0].max,files:c[0].files},{detected:3,rate:0.75,max:100,files:2});
  assert.equal(c[1].detected,1);assert.equal(c[1].mean,5);
  const [head,row]=stats.componentsCsv(c).split('\r\n').map(line=>line.split(','));
  const value=name=>row[head.findIndex(h=>h.startsWith(name))];
  assert.equal(value('성분'),'Toluene');assert.equal(value('평균(ppb)'),'43.3');assert.equal(value('최고(ppb)'),'100.0');assert.equal(value('검출 지점 수'),'3');assert.equal(value('검출률'),'75.0');assert.equal(value('법정 분류'),'휘발성유기화합물 지정 고시 / 지정악취물질');
});
test('물질별 우선순위: 농도와 오존·초미세먼지 비중이 다르게 나오고 계수 없는 물질은 빈칸이다',()=>{
  const s=stats.summarizeFile({filename:'261201_시흥 국가 시화.txt',points:[{lat:37.3,lon:126.7,chem:{Toluene:10,Styrene:10,Chloroform:100}}],chemicals:['Toluene','Styrene','Chloroform'],index});
  const rows=stats.components([s],'ofp'),of=name=>rows.find(r=>r.name===name);
  assert.equal(rows[0].name,'Toluene');assert.ok(of('Chloroform').concShare>.8);assert.equal(of('Chloroform').soaShare,null);
  const mass=n=>n==='Toluene'?92.141:104.152;
  assert.ok(Math.abs(of('Styrene').soaShare-212.3*mass('Styrene')/(212.3*mass('Styrene')+100*mass('Toluene')))<1e-4);
  assert.equal(of('Styrene').facShare,null);assert.equal(of('Toluene').facShare,1); // FAC 표에는 스티렌 값이 없다
  assert.ok(Math.abs(of('Chloroform').relRatio-100*119.37/22.4/150)<1e-3);assert.deepEqual(of('Styrene').law.map(l=>l.id),['hap','voc','odor']);
  const lead=stats.leaders(rows,'soaShare',1);assert.equal(lead.list[0].name,'Styrene');assert.ok(lead.share>.6&&lead.share<.8);
});
test('빈값은 농도 통계에서 빼고, 생성잠재량은 그 지점을 뺀다',()=>{
  const points=[{lat:37.3,lon:126.7,chem:{Toluene:10,Benzene:0}},{lat:37.3,lon:126.7,chem:{Toluene:10,Benzene:1}}];
  const s=stats.summarizeFile({filename:'a.txt',points,chemicals:['Toluene','Benzene'],rawRows:[{Toluene:'10',Benzene:''},{Toluene:'10',Benzene:'1'}],index:null});
  assert.equal(s.metrics.conc.valid,2);assert.equal(s.metrics.ofp.valid,1);
});

const track=(filename,values)=>stats.summarizeFile({filename,points:values.map((v,i)=>({lat:37.3+i*.0018,lon:126.7,chem:{Toluene:v}})),chemicals:['Toluene'],index});
const day=(d,hot)=>track(`2612${String(d).padStart(2,'0')}_시흥 국가 시화.txt`,Array.from({length:20},(_,i)=>i===hot?100:5+(i*7+d*3)%20*.1)); // 두 번째로 높은 칸은 날마다 다르다
test('반복 고농도 구간: 서로 다른 날 되풀이해 높은 구간만 고른다',()=>{
  const r=stats.hotspots([day(1,7),day(2,7),day(3,7),day(4,12)],{size:200});
  assert.equal(r.days,4);assert.equal(r.rows[0].hotDays,3);assert.equal(r.rows[0].days,4);assert.equal(r.rows[0].level,'뚜렷');assert.deepEqual(r.rows[0].dates,['2026-12-01','2026-12-02','2026-12-03']);
  assert.ok(Math.abs(r.rows[0].chance-.0037)<1e-9); // 4일 중 3일 이상, p=0.1
  assert.ok(r.others.length>0&&r.others.every(c=>c.hotDays<2));assert.equal(r.rows.length+r.others.length,r.repeatedCells);
  // 아주 작은 확률은 CSV에 0.0000이 아니라 지수로 적는다.
  assert.match(stats.hotspotsCsv(stats.hotspots(Array.from({length:10},(_,i)=>day(i+1,7)),{size:200})),/,1\.0e-10,뚜렷,/);assert.match(stats.hotspotsCsv(r),/,0\.0037,뚜렷,/);
  // 같은 날 파일 두 개는 하루로 센다.
  assert.equal(stats.hotspots([day(1,7),day(1,7)]).rows.length,0);
  assert.equal(stats.hotspots([track('261201_시흥 국가 시화.txt',[1,2,3])]).skipped.length,1);
});
test('칸 경계는 가로세로 size(m)이고 가장 가까운 사업장은 제한 거리 안에서만 찾는다',()=>{
  const cell=stats.cellOf(37.3,126.7,200),[[s,w],[n,e]]=stats.cellBounds(cell,200);
  assert.ok(s<=37.3&&37.3<=n&&w<=126.7&&126.7<=e);assert.ok(Math.abs((n-s)*111320-200)<1e-6);
  const list=[['먼 곳',37.31,126.7],['가까운 곳',37.301,126.7]];
  assert.equal(stats.nearest(list,37.3,126.7).name,'가까운 곳');assert.ok(Math.abs(stats.nearest(list,37.3,126.7).distance-111.32)<.01);assert.equal(stats.nearest(list,37.3,126.7,50),null);
});
test('기준일 비교: 하루를 자료 1개로 보고 정확 확률을 계산한다',()=>{
  // 완전히 갈린 4일 대 4일: 양측 p = 2/70.
  assert.ok(Math.abs(stats.rankSumTest([1,2,3,4],[5,6,7,8]).p-2/70)<1e-12);assert.equal(stats.rankSumTest([1,1],[1,1]).p,1);
  // 날이 많을 때 쓰는 정규 근사는 정확 계산과 이어진다(50일 정확, 51일 근사).
  assert.ok(Math.abs(stats.normalTail(1.959964)-.025)<1e-6);
  const shifted=(n,by)=>Array.from({length:n},(_,i)=>i+by),exact=stats.rankSumTest(shifted(25,0),shifted(25,5.5)).p,approx=stats.rankSumTest(shifted(25,0),shifted(26,5.5)).p;
  assert.ok(exact>.001&&exact<.05&&approx>.001&&approx<.05&&Math.abs(exact-approx)<.01,`${exact} ${approx}`);
  assert.equal(stats.rankSumTest(Array(30).fill(1),Array(30).fill(1)).p,1);
  const level=(d,v)=>track(`2612${String(d).padStart(2,'0')}_시흥 국가 시화.txt`,Array.from({length:12},(_,i)=>v+i*.01));
  const list=[1,2,3,4].map(d=>level(d,50+d)).concat([11,12,13,14].map(d=>level(d,20+d)));
  const c=stats.compare(list,{date:'2026-12-10'});
  assert.equal(c.beforeDays,4);assert.equal(c.afterDays,4);assert.equal(c.median.verdict,'뚜렷한 감소');assert.ok(c.median.change<0);assert.equal(c.species[0].key,'toluene');
  assert.equal(stats.compare(list.slice(2,6),{date:'2026-12-10'}).median.verdict,'측정일이 적어 판단 보류');
  assert.match(stats.compareCsv(c),/,0\.0286,뚜렷한 감소/);
  const none=stats.compare(list,{date:'2026-12-01'});assert.equal(none.median.verdict,'비교 자료 없음');assert.doesNotMatch(stats.compareCsv(none),/null|NaN|undefined/);
});
test('오존·초미세먼지 지표로 묶으면 주요 성분은 비중으로 나온다',()=>{
  const rows=stats.group([file('261201_시흥 국가 시화.txt',[[10,10]])],'complex','ofp');
  assert.deepEqual(rows[0].top.map(c=>c.name),['Toluene','Benzene']);assert.ok(Math.abs(rows[0].top.reduce((sum,c)=>sum+c.share,0)-1)<1e-9);
  assert.ok(stats.csv(rows,'산단','ofp').startsWith('산단,파일 수,측정일 수,측정 지점 수,오존 생성잠재량(OFP) 평균(µg O₃/m³)'));
});
