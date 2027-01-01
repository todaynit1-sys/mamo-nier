import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),coefficients=require('../src/coefficients.js'),impact=require('../src/impact.js');
const near=(actual,expected,digits=6)=>assert.ok(Math.abs(actual-expected)<10**-digits,`${actual} ≠ ${expected}`);

test('계수표는 출처 원문의 값을 그대로 쓴다',()=>{
  // 17 CCR §94700 (2010년 개정값)에서 뽑은 대표 성분: [값, 표의 행 번호].
  for(const [key,value,row] of [['benzene',.72,422],['toluene',4,423],['ethylbenzene',3.04,424],['xylene',7.76,428],['styrene',1.73,430],['1,3-butadiene',12.61,262],['formaldehyde',9.46,653],['propene',11.66,253],['C8H10',6.57,429]])
    assert.deepEqual(coefficients.MIR[key].slice(0,2),[value,row],key);
  for(const [key,value] of [['toluene',100],['benzene',92.9],['styrene',212.3],['ethylbenzene',111.6],['1,2,4-trimethylbenzene',20.6]])assert.equal(coefficients.SOAP[key],value,key);
  assert.equal(coefficients.FAC.toluene,5.4);assert.equal(coefficients.MOLAR_VOLUME,22.4);
  // 원 표에 값이 없는 성분은 0이 아니라 비워 둔다.
  for(const key of ['chloroform','dichloromethane','phenol','naphthalene','vinyl acetate','trichloroethylene'])assert.equal(key in coefficients.SOAP,false,key);
  for(const source of Object.values(coefficients.SOURCES))assert.match(source.url,/^https:\/\//);
});
test('계수표와 법정 분류의 이름은 모두 성분 목록에 있다',()=>{
  const known=new Set([...coefficients.SPECIES.map(s=>s[0]),...Object.keys(coefficients.FAMILIES)]);
  for(const table of ['MIR','SOAP','FAC','REL'])for(const key of Object.keys(coefficients[table]))assert.ok(known.has(key),`${table}: ${key}`);
  for(const law of coefficients.LAWS)for(const key of law.keys)assert.ok(known.has(key),`${law.id}: ${key}`);
});
test('생성잠재량 = ppb × 분자량 ÷ 22.4 × 계수, 합계 열과 모르는 성분은 더하지 않는다',()=>{
  const d=impact.analyze([{}],['Benzene','Toluene','TVOC','Unknown'],{},[{Benzene:10,Toluene:20,TVOC:999,Unknown:100}]);
  const benzene=10*78.114/22.4,toluene=20*92.141/22.4;
  near(d.metrics.ofp.values[0],benzene*.72+toluene*4,2);
  near(d.metrics.soa.values[0],(benzene*92.9+toluene*100)/100*.054,3);
  assert.equal(d.metrics.ofp.includedCount,2);assert.deepEqual(d.mapping.map(r=>r.status),['사용','사용','합산 열','성분 목록에 없음']);
  assert.equal(d.metrics.ofp.strongest[0],'Toluene');near(d.metrics.ofp.summary.reduce((sum,r)=>sum+r.sharePercent,0),100);
});
test('빈값·글자가 있는 지점은 합계에서 빼고 음수는 0으로 센다',()=>{
  const raw=[{Benzene:''},{Benzene:'1x'},{Benzene:-2},{Benzene:'0'},{Benzene:'1e1'}],d=impact.analyze(raw.map(()=>({})),['Benzene'],{},raw);
  assert.deepEqual(d.metrics.ofp.values.map(v=>v===null?null:v>0),[null,null,false,false,true]);
  assert.equal(d.metrics.ofp.excludedPointCount,2);assert.equal(d.belowDetection,1);assert.deepEqual(impact.missing(d,'ofp',0),['Benzene']);
  // 원본 행의 순서를 확인하지 못하면 어느 지점도 계산하지 않는다.
  assert.equal(impact.analyze([{}],['Benzene'],{},[]).metrics.ofp.validCount,0);
});
test('계수가 한쪽에만 있는 성분은 다른 지표의 지점을 빼지 않는다',()=>{
  const d=impact.analyze([{}],['Toluene','Chloroform'],{},[{Toluene:5,Chloroform:''}]);
  assert.equal(d.metrics.ofp.values[0],null);assert.ok(d.metrics.soa.values[0]>0);
});
test('이름 맞추기: 표기 차이, 합쳐진 열, 단위, 중복 열',()=>{
  assert.equal(coefficients.lookup('  Ethylbenzene + Xylene ').mir.value,6.57);assert.equal(coefficients.lookup('1.3-butadiene').key,'1,3-butadiene');
  assert.equal(coefficients.lookup('벤젠(Benzene)').key,'benzene');assert.equal(coefficients.lookup('무엇인지 모를 물질'),null);
  near(coefficients.lookup('m,p-xylene').soap.value,75.8);assert.equal(coefficients.lookup('m,p-xylene').soap.basis,'mean');
  const mixed=coefficients.lookup('chloroform+dichloromethane');assert.equal(mixed.mir.basis,'equal');assert.deepEqual([mixed.mir.low,mixed.mir.high],[.02,.04]);assert.equal(mixed.soap,null);
  assert.equal(impact.match(['Benzene'],{Benzene:'ppm'})[0].status,'ppb 단위 아님');
  assert.deepEqual(impact.match(['Benzene','benzene']).map(r=>r.status),['중복 열','중복 열']);
  assert.deepEqual(impact.match(['Xylene','o-Xylene','m,p-Xylene']).map(r=>r.status),['중복 열','사용','사용']);
});
test('모두 0인 지점은 0, 쓸 성분이 없으면 값 없음',()=>{
  const zero=impact.analyze([{}],['Benzene'],{},[{Benzene:0}]);assert.equal(zero.metrics.ofp.values[0],0);assert.equal(zero.metrics.ofp.summary[0].sharePercent,null);
  assert.equal(impact.analyze([{}],['TVOC'],{},[{TVOC:5}]).metrics.ofp.values[0],null);
});
test('계산 내역 CSV는 뺀 지점의 합계를 비우고 까닭을 적는다',()=>{
  const points=[{id:1,time:'10:00',lat:37,lon:127},{id:2,time:'10:01',lat:37,lon:127}],d=impact.analyze(points,['Benzene','Toluene'],{},[{Benzene:10,Toluene:20},{Benzene:'',Toluene:20}]);
  const [head,...rows]=impact.csvRows(d,points),column=name=>head.findIndex(h=>h.startsWith(name));
  assert.equal(rows.length,4);assert.ok(rows.every(r=>r.length===head.length));
  assert.equal(rows[0][column('MIR')],.72);near(rows[0][column('지점 합계 OFP')],d.metrics.ofp.values[0],3);
  assert.equal(rows[2][column('농도 (ppb)')],'');assert.equal(rows[3][column('지점 합계 OFP')],'');assert.equal(rows[3][column('합계에서')],'빈값·비수치: Benzene');
});
test('지도 값을 고르는 엔진 코드가 두 지표를 모두 읽는다',async()=>{
  const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');
  const hook=html.match(/S\.analysisMetric==='ofp'\|\|S\.analysisMetric==='soa'\?(\w+)\.impact\[S\.analysisMetric\]:/);assert.ok(hook);
  const pick=vm.runInNewContext(`(${hook[1]},S)=>${hook[0]}null`);
  assert.equal(pick({impact:{ofp:3,soa:.2}},{analysisMetric:'soa'}),.2);assert.equal(pick({impact:{ofp:3,soa:.2}},{analysisMetric:'ofp'}),3);
});
test('빌드 목록과 index.html의 스크립트 순서가 같다',async()=>{
  const [html,build]=await Promise.all(['../index.html','../scripts/build.mjs'].map(p=>fs.readFile(new URL(p,import.meta.url),'utf8')));
  const tags=[...html.matchAll(/<script src="\.\/src\/([\w-]+)\.js" data-research-source>/g)].map(m=>m[1]),list=[...build.match(/const modules = \[([\s\S]*?)\]/)[1].matchAll(/'([\w-]+)'/g)].map(m=>m[1]);
  assert.deepEqual(tags,list);
});
