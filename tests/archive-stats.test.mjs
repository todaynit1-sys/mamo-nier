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
  assert.ok(row.startsWith('"""A,B""",1,1,1.3,,1.3,1.3,1.3,2026-12-01,2026-12-01,Toluene,1.3'));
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
  assert.ok(stats.componentsCsv(c).split(/\r?\n/)[1].startsWith('Toluene,43.3,100.0,3,75.0,2'));
});
