import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),sheet=require('../src/result-sheet.js');

test('header order matches the 수정 양식 (A6:BP6, TXT column order)',()=>{
  assert.equal(sheet.HEADERS.length,68);
  assert.equal(sheet.HEADERS[14],'1.3-butadiene');assert.equal(sheet.HEADERS[40],'ethylene oxide');
  assert.equal(sheet.HEADERS[41],'1.3-butadiene');assert.equal(sheet.HEADERS[67],'ethylene oxide');
  assert.ok(!sheet.HEADERS.includes('propylene oxide'));
});
const TXT_HEADERS=['1.3-butadiene','aniline','styrene','trichloroethylene','acetaldehyde','carbon tetrachloride','hexane','methanol','butanone','tetrachloroethylene','vinyl acetate','methyl tert-butyl ether','formaldehyde','acetone','acrylonitrile','benzene','toluene','xylenes + ethylbenzene','1.2-dichloroethane + vinyl chloride','2-propanol','acetonitrile','acrolein','butanal','chloroform + dichloromethane','dimethyl disulfide','naphthalene','ethylene oxide'];
test('all 27 columns of the real mobile-measurement TXT map one-to-one in order',()=>{
  const m=sheet.mapChemicals([...TXT_HEADERS,'TVOC']);
  assert.deepEqual(m.unmatched,[]);
  m.columns.forEach((c,i)=>{assert.ok(c.complete,c.header);assert.deepEqual(c.sources.map(x=>x.chemical),[TXT_HEADERS[i]]);});
});
test('chemical names match with case, (ppb), punctuation and combined headers',()=>{
  const m=sheet.mapChemicals(['Benzene','Toluene(ppb)','1,3-Butadiene','Chloroform','Dichloromethane','Ethylbenzene+Xylene','MEK','TVOC','Isoprene']);
  const by=Object.fromEntries(m.columns.map(c=>[c.header,c]));
  assert.ok(by.benzene.complete);assert.ok(by.toluene.complete);assert.ok(by['1.3-butadiene'].complete);
  assert.ok(by['chloroform + dichloromethane'].complete);assert.equal(by['chloroform + dichloromethane'].sources.length,2);
  assert.ok(by['xylenes + ethylbenzene'].complete);assert.ok(by.butanone.complete);
  assert.deepEqual(m.unmatched,['Isoprene']);
});
test('zero, negative, blank and non-numeric values are removed before mean and sample SD',()=>{
  const points=[{chem:{Benzene:0,Toluene:2}},{chem:{Benzene:-1,Toluene:4}},{chem:{Benzene:3,Toluene:''}},{chem:{Benzene:5,Toluene:'x'}}];
  const row=sheet.buildRow({points,chemicals:['Benzene','Toluene'],fields:{department:'수도권대기환경청',staff:[{name:'신현준'},{name:'서현정'}],date:'2026. 12. 1.',complex:'시화국가산업단지',vehicle:'수도권1',week:'1'}});
  const b=row.stats.find(s=>s.header==='benzene'),t=row.stats.find(s=>s.header==='toluene');
  assert.equal(b.n,2);assert.equal(b.mean,4);assert.ok(Math.abs(b.sd-Math.SQRT2)<1e-12);
  assert.equal(t.n,2);assert.equal(t.mean,3);
  assert.deepEqual(row.info.slice(0,5),[2,1,'2026-12-01','수도권청','신현준, 서현정']);
  assert.equal(row.info[8],'시화국가산업단지');assert.equal(row.info[12],'수도권1');
  assert.equal(row.stats.find(s=>s.header==='aniline').mean,null);
});
test('combined columns sum the positive parts of each point',()=>{
  const points=[{chem:{Chloroform:1,Dichloromethane:2}},{chem:{Chloroform:0,Dichloromethane:3}},{chem:{Chloroform:-1,Dichloromethane:0}}];
  const row=sheet.buildRow({points,chemicals:['Chloroform','Dichloromethane'],fields:{staff:[]}});
  const c=row.stats.find(s=>s.header==='chloroform + dichloromethane');assert.equal(c.n,2);assert.equal(c.mean,3);
});
test('a single valid value gives a mean and an empty SD; TSV has 64 cells with empty N',()=>{
  const row=sheet.buildRow({points:[{chem:{Benzene:2}},{chem:{Benzene:0}}],chemicals:['Benzene'],fields:{staff:[],vehicle:'수도권1'}});
  const b=row.stats.find(s=>s.header==='benzene');assert.equal(b.mean,2);assert.equal(b.sd,null);
  const cells=sheet.tsv(row).split('\t');assert.equal(cells.length,68);assert.equal(cells[13],'');assert.equal(cells[14+15],'2');assert.equal(cells[41+15],'');
});
test('date parsing accepts report text and compact forms',()=>{
  assert.equal(sheet.parseDate('2026. 6. 1.'),'2026-06-01');assert.equal(sheet.parseDate('2026. 6. 1. ~ 2026. 6. 2.'),'2026-06-01');
  assert.equal(sheet.parseDate('20260601'),'2026-06-01');assert.equal(sheet.parseDate('미기록'),null);
});
test('담당자 text typed in the result section overrides the report staff names',()=>{
  const row=sheet.buildRow({points:[],chemicals:[],fields:{department:'한강유역환경청',manager:'  홍길동, 김철수 ',staff:[{name:'신현준'}],complex:'반월산단',facilityCount:'12',week:'3'}});
  assert.deepEqual([row.info[0],row.info[1],row.info[3],row.info[4],row.info[8],row.info[11]],[3,3,'한강청','홍길동, 김철수','반월산단',12]);
});
test('output values are rounded to 4 decimals without changing the statistics basis',()=>{
  const row=sheet.buildRow({points:[{chem:{Benzene:0.680}},{chem:{Benzene:0.657}}],chemicals:['Benzene'],fields:{staff:[]}});
  assert.equal(row.means[15],0.6685);assert.equal(row.sds[15],0.0163);
});
