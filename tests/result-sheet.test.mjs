import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),sheet=require('../src/result-sheet.js');

const FORM_ROW6=['기관 번호','주차','측정일자','점검기관','담당자','시도','시군구','측정지점(대분류)','측정지점(소분류)','측정지점(사업장)','주요업종','사업장 수','비고','중복 계산','1.3-butadiene','aniline','styrene','trichloroethylene','acetaldehyde','carbon tetrachloride','hexane','methanol','butanone','tetrachloroethylene','vinyl acetate','methyl tert-butyl ether','formaldehyde','acrylonitrile','benzene','toluene','xylenes + ethylbenzene','1.2-dichloroethane + vinyl chloride','2-propanol','acrolein','chloroform + dichloromethane','dimethyl disulfide + phenol','naphthalene','ethylene oxide','합산농도 (ppb)','1.3-butadiene','aniline','styrene','trichloroethylene','acetaldehyde','carbon tetrachloride','hexane','methanol','butanone','tetrachloroethylene','vinyl acetate','methyl tert-butyl ether','formaldehyde','acrylonitrile','benzene','toluene','xylenes + ethylbenzene','1.2-dichloroethane + vinyl chloride','2-propanol','acrolein','chloroform + dichloromethane','dimethyl disulfide + phenol','naphthalene','ethylene oxide','합산농도'];
test('header row matches 양식1_이동차(SIFT-MS) A6:BL6 exactly (24종 + 합산농도)',()=>{
  assert.deepEqual(sheet.HEADERS,FORM_ROW6);assert.equal(sheet.SPECIES.length,24);assert.equal(sheet.VALUE_COLUMNS,25);
});
const TXT_HEADERS=['1.3-butadiene','aniline','styrene','trichloroethylene','acetaldehyde','carbon tetrachloride','hexane','methanol','butanone','tetrachloroethylene','vinyl acetate','methyl tert-butyl ether','formaldehyde','acetone','acrylonitrile','benzene','toluene','xylenes + ethylbenzene','1.2-dichloroethane + vinyl chloride','2-propanol','acetonitrile','acrolein','butanal','chloroform + dichloromethane','dimethyl disulfide','naphthalene','ethylene oxide'];
test('the real TXT fills all 24 form columns; acetone·acetonitrile·butanal only feed 합산농도',()=>{
  const m=sheet.mapChemicals([...TXT_HEADERS,'TVOC']);
  assert.deepEqual(m.unmatched,['acetone','acetonitrile','butanal']);
  const expected=TXT_HEADERS.filter(h=>!['acetone','acetonitrile','butanal'].includes(h));
  m.columns.forEach((c,i)=>{assert.ok(c.complete,c.header);assert.deepEqual(c.sources.map(x=>x.chemical),[expected[i]]);});
});
test('합산농도 equals the TXT total of every ppb column (two real rows), and drops non-positive totals',()=>{
  const v1=[1.558,1.052,1.278,5.407,29.590,10.302,63.800,7.647,11.324,12.760,5.714,9.455,51.806,8.180,0.680,3.121,6.527,8.826,2.541,3.847,2.792,26.128,10.651,9.599,4.846,2.136,12.114];
  const v2=[0.709,0.847,2.194,5.549,27.820,6.284,38.202,6.853,11.658,4.328,6.145,11.187,54.361,7.572,0.657,3.408,5.953,7.212,1.928,3.692,2.460,21.978,10.556,10.595,4.491,1.699,12.108];
  const pts=[v1,v2,v1.map(()=>-1)].map(v=>({chem:Object.fromEntries(TXT_HEADERS.map((h,i)=>[h,v[i]]))}));
  const row=sheet.buildRow({points:pts,chemicals:TXT_HEADERS,fields:{staff:[]}});
  assert.equal(row.means[24],292.1,'(313.681+270.446)/2 = 292.0635 → 292.1');
  assert.equal(row.stats[24].n,2);
  assert.equal(row.means[23],12.1,'ethylene oxide 12.111');assert.equal(row.means[21],4.7,'dimethyl disulfide → dimethyl disulfide + phenol');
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
  const cells=sheet.tsv(row).split('\t');assert.equal(cells.length,64);assert.equal(cells[13],'');assert.equal(cells[14+14],'2');assert.equal(cells[39+14],'');assert.equal(cells[38],'2','합산농도');
});
test('date parsing accepts report text and compact forms',()=>{
  assert.equal(sheet.parseDate('2026. 6. 1.'),'2026-06-01');assert.equal(sheet.parseDate('2026. 6. 1. ~ 2026. 6. 2.'),'2026-06-01');
  assert.equal(sheet.parseDate('20260601'),'2026-06-01');assert.equal(sheet.parseDate('미기록'),null);
});
test('담당자 text typed in the result section overrides the report staff names',()=>{
  const row=sheet.buildRow({points:[],chemicals:[],fields:{department:'한강유역환경청',manager:'  홍길동, 김철수 ',staff:[{name:'신현준'}],complex:'반월산단',facilityCount:'12',week:'3'}});
  assert.deepEqual([row.info[0],row.info[1],row.info[3],row.info[4],row.info[8],row.info[11]],[3,3,'한강청','홍길동, 김철수','반월산단',12]);
});
test('output values are rounded half-up to 1 decimal; statistics use full precision',()=>{
  const row=sheet.buildRow({points:[{chem:{Benzene:0.680}},{chem:{Benzene:0.657}}],chemicals:['Benzene'],fields:{staff:[]}});
  assert.equal(row.means[14],0.7,'0.6685');assert.equal(row.sds[14],0,'0.0163');assert.equal(row.stats[14].mean,0.6685000000000001);
  for(const [v,e] of [[1.45,1.5],[2.25,2.3],[0.05,0.1],[0.04999,0],[226.8929,226.9],[13.939,13.9],[0.0616,0.1],[1.25,1.3]])assert.equal(sheet.round(v),e,String(v));
});
test('the 24종 TXT (261202) maps every column to the same form position with no leftovers',()=>{
  const names=FORM_ROW6.slice(14,38);
  const m=sheet.mapChemicals(names.map(n=>n+' (ppb)'));
  assert.deepEqual(m.unmatched,[]);
  m.columns.forEach((c,i)=>{assert.ok(c.complete,c.header);assert.deepEqual(c.sources.map(x=>x.chemical),[names[i]+' (ppb)']);});
});
