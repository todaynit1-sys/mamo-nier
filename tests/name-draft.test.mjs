import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
const require=createRequire(import.meta.url),draft=require('../src/name-draft.js');
const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');
const facData=JSON.parse(html.match(/<script id="facData" type="application\/json">([\s\S]*?)<\/script>/)[1]);
const index=draft.buildIndex(facData);

test('file name "날짜_지역 구분 산단명" is split into its parts',()=>{
  assert.deepEqual(draft.parseFilename('261202_김포 일반 상마.txt'),{date:'2026-12-02',region:'김포',category:'일반',complex:'상마'});
  assert.deepEqual(draft.parseFilename('20261130_시흥 국가 시화.txt'),{date:'2026-11-30',region:'시흥',category:'국가',complex:'시화'});
  assert.deepEqual(draft.parseFilename('261202_시화 국가산단.txt'),{date:'2026-12-02',region:'',category:'국가',complex:'시화'});
  assert.deepEqual(draft.parseFilename('측정자료.txt'),{date:null,region:'',category:'',complex:'측정자료'});
  assert.equal(draft.parseFilename('261399_김포 일반 상마.txt').date,null,'invalid month is not a date');
});
test('region word resolves to 시도·시군구 from the embedded facility addresses',()=>{
  assert.deepEqual(pick(draft.locate(index,'김포',null)),['경기도','김포시']);
  assert.deepEqual(pick(draft.locate(index,'시흥',null)),['경기도','시흥시']);
  assert.deepEqual(pick(draft.locate(index,'울주',null)),['울산광역시','울주군']);
  assert.deepEqual(pick(draft.locate(index,'광산',null)),['광주광역시','광산구']);
  assert.deepEqual(pick(draft.locate(index,'여수',null)),['전라남도','여수시']);
});
test('ambiguous names (중구) and missing names use the measurement coordinates',()=>{
  assert.deepEqual(pick(draft.locate(index,'중구',{lat:35.556,lon:129.33})),['울산광역시','중구']);
  assert.equal(draft.locate(index,'중구',{lat:37.47,lon:126.62}),null,'no 중구 in the embedded data near Incheon → no far-away guess');
  assert.equal(draft.locate(index,'중구',null),null,'no guess without coordinates');
  const real=draft.draft({filename:'261202_김포 일반 상마.txt',points:[{lat:37.69,lon:126.546}],index});
  assert.deepEqual([real.date,real.category,real.complex,real.sido,real.sigungu],['2026-12-02','일반','상마','경기도','김포시']);
  const gps=draft.draft({filename:'261202_상마.txt',points:[{lat:37.69,lon:126.546}],index});
  assert.deepEqual([gps.sido,gps.sigungu,gps.placeSource],['경기도','김포시','coordinates']);
  assert.equal(draft.draft({filename:'x.txt',points:[{lat:0,lon:0}],index}).sido,'','zero coordinates are ignored');
});
function pick(place){return place?[place.sido,place.sigungu]:null;}
