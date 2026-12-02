// Runs against a real Postgres only when MAMO_TEST_DATABASE_URL is set (skipped otherwise).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import pg from 'pg';
const require=createRequire(import.meta.url),sheet=require('../src/result-sheet.js');
const url=process.env.MAMO_TEST_DATABASE_URL;
process.env.MAMO_INSTITUTION_CODES=JSON.stringify({'capital-x':'capital','hangang-x':'hangang','master-x':'master'});
const {default:results,usePool}=await import('../api/results.js');
const {default:login}=await import('../api/institution.js');
const {read}=await import('../server/session.js');

function call(handler,{method='GET',url='/api/results',body,cookie,type='application/json'}={}){
  return new Promise(resolve=>{
    const headers={};const res={statusCode:200,setHeader(k,v){headers[k.toLowerCase()]=v;},end(text){resolve({status:this.statusCode,headers,json:text?JSON.parse(text):null});}};
    handler({method,url,body:body===undefined?undefined:JSON.stringify(body),headers:{cookie:cookie||'','content-type':type}},res);
  });
}
async function session(code){const r=await call(login,{method:'POST',url:'/api/institution',body:{code}});assert.equal(r.status,200);return r.headers['set-cookie'].split(';')[0];}
const row=(date,vehicle,mean=1)=>{const n=sheet.VALUE_COLUMNS;return {info:[99,1,date,'가짜청','담당',null,null,null,'산단',null,null,3,vehicle,null],means:Array(n).fill(mean),sds:Array(n).fill(null)};};

test('session cookie is signed, HttpOnly and rejected when tampered',async()=>{
  const cookie=await session('capital-x');
  assert.equal(read({headers:{cookie}}).id,'capital');
  assert.equal(read({headers:{cookie:cookie.replace('capital','master')}}),null);
  assert.equal((await call(results,{})).status,401);
});
test('by default only 수도권대기환경청 and master may use the DB; others get 403 and resultDb:false at login',async()=>{
  delete process.env.MAMO_RESULT_DB_INSTITUTIONS;
  for(const code of ['capital-x','master-x']){const r=await call(login,{method:'POST',url:'/api/institution',body:{code}});assert.equal(r.json.profile.resultDb,true);}
  for(const code of ['hangang-x']){
    const r=await call(login,{method:'POST',url:'/api/institution',body:{code}});assert.equal(r.json.profile.resultDb,false);
    const cookie=r.headers['set-cookie'].split(';')[0];
    assert.equal((await call(results,{cookie})).status,403);
    assert.equal((await call(results,{method:'POST',cookie,body:{formVersion:sheet.FORM_VERSION,row:row('2026-11-17','x')}})).status,403);
  }
});
test('results API: per-institution isolation, master read-all, own-only delete, duplicates, date filter',{skip:!url},async()=>{
  process.env.MAMO_RESULT_DB_INSTITUTIONS='capital,hangang,master';
  const pool=new pg.Pool({connectionString:url});await pool.query('DROP TABLE IF EXISTS mamo_result_rows');usePool(pool);
  const capital=await session('capital-x'),hangang=await session('hangang-x'),master=await session('master-x');
  const sha='a'.repeat(64);
  let r=await call(results,{method:'POST',cookie:capital,body:{formVersion:sheet.FORM_VERSION,row:row('2026-11-17','수도권1'),source:{sha256:sha,name:'a.txt'}}});
  assert.equal(r.status,201);const capitalId=r.json.id;
  r=await call(results,{method:'POST',cookie:capital,body:{formVersion:sheet.FORM_VERSION,row:row('2026-11-17','수도권1'),source:{sha256:sha,name:'a.txt'}}});
  assert.equal(r.status,409,'same file twice is refused');
  r=await call(results,{method:'POST',cookie:capital,body:{formVersion:sheet.FORM_VERSION,row:row('2026-11-20','수도권2'),source:{sha256:'b'.repeat(64)}}});assert.equal(r.status,201);
  r=await call(results,{method:'POST',cookie:hangang,body:{formVersion:sheet.FORM_VERSION,row:row('2026-11-18','한강1'),source:{sha256:sha}}});
  assert.equal(r.status,201,'another institution may store the same file');const hangangId=r.json.id;
  assert.equal((await call(results,{method:'POST',cookie:capital,body:{formVersion:'old',row:row('2026-11-17','x')}})).status,400);
  assert.equal((await call(results,{method:'POST',cookie:capital,body:{formVersion:sheet.FORM_VERSION,row:row('2026-11-17','')}})).status,400);
  assert.equal((await call(results,{method:'POST',cookie:capital,type:'text/plain',body:{formVersion:sheet.FORM_VERSION,row:row('2026-11-17','x')}})).status,415);

  r=await call(results,{cookie:capital});assert.equal(r.json.rows.length,2);assert.ok(r.json.rows.every(x=>x.mine));
  assert.deepEqual(r.json.rows[0].row.info.slice(0,4),[2,1,'2026-11-17','수도권청'],'office fields come from the session');
  r=await call(results,{cookie:capital,url:'/api/results?from=2026-11-18&to=2026-11-30'});assert.deepEqual(r.json.rows.map(x=>x.measuredOn),['2026-11-20']);
  r=await call(results,{cookie:hangang});assert.equal(r.json.rows.length,1);assert.equal(r.json.rows[0].row.info[3],'한강청');
  r=await call(results,{cookie:master});assert.equal(r.json.rows.length,3);assert.ok(r.json.master);

  r=await call(results,{method:'DELETE',cookie:capital,body:{ids:[hangangId]}});assert.deepEqual(r.json.deleted,[],'cannot delete another institution');
  r=await call(results,{method:'DELETE',cookie:master,body:{ids:[capitalId]}});assert.deepEqual(r.json.deleted,[],'master cannot delete others');
  r=await call(results,{method:'DELETE',cookie:capital,body:{ids:[capitalId]}});assert.deepEqual(r.json.deleted,[capitalId]);
  r=await call(results,{cookie:master});assert.equal(r.json.rows.length,2);
  await pool.end();delete process.env.MAMO_RESULT_DB_INSTITUTIONS;
});
