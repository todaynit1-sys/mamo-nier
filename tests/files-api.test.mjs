// 측정 파일 보관함 API. Uses a small in-memory stand-in for the three tables' queries; a real Postgres run happens
// additionally when MAMO_TEST_DATABASE_URL is set.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import pg from 'pg';
process.env.MAMO_INSTITUTION_CODES=JSON.stringify({'capital-x':'capital','hangang-x':'hangang','master-x':'master'});
const {default:files,cleanName,resetSchema,MAX_FILE_BYTES}=await import('../api/files.js');
const {usePool}=await import('../api/results.js');
const {default:login}=await import('../api/institution.js');

function call(handler,{method='GET',url='/api/files',body,cookie,type='application/json'}={}){
  return new Promise(resolve=>{
    const headers={};const res={statusCode:200,setHeader(k,v){headers[k.toLowerCase()]=v;},end(text){resolve({status:this.statusCode,headers,json:text?JSON.parse(text):null});}};
    handler({method,url,body:body===undefined?undefined:JSON.stringify(body),headers:{cookie:cookie||'','content-type':type}},res);
  });
}
async function session(code){const r=await call(login,{method:'POST',url:'/api/institution',body:{code}});assert.equal(r.status,200);return r.headers['set-cookie'].split(';')[0];}
const b64=text=>Buffer.from(text,'utf8').toString('base64');

/** Minimal fake of pg.Pool for the statements api/files.js issues. */
function fakePool(){
  const rows=[];let next=1;
  return {rows,async query(sql,args=[]){
    if(/^CREATE/.test(sql.trim()))return {rows:[]};
    if(/^INSERT INTO mamo_source_files/.test(sql)){
      const [inst,filename,size,sha,content]=args;
      if(rows.some(r=>r.institution_id===inst&&r.sha256===sha))return {rows:[]};
      const row={id:next++,institution_id:inst,filename,size_bytes:size,sha256:sha,content,created_at:new Date().toISOString()};rows.push(row);return {rows:[row]};
    }
    if(/^SELECT .* WHERE institution_id = \$1 AND sha256 = \$2/.test(sql))return {rows:rows.filter(r=>r.institution_id===args[0]&&r.sha256===args[1])};
    if(/^SELECT .*content FROM mamo_source_files WHERE id = \$1/.test(sql))return {rows:rows.filter(r=>String(r.id)===args[0]&&(args[1]===undefined||r.institution_id===args[1]))};
    if(/^SELECT .* FROM mamo_source_files/.test(sql))return {rows:rows.filter(r=>args[0]===undefined||r.institution_id===args[0]).slice().reverse()};
    if(/^DELETE FROM mamo_source_files/.test(sql)){const gone=rows.filter(r=>r.institution_id===args[0]&&args[1].includes(String(r.id)));for(const g of gone)rows.splice(rows.indexOf(g),1);return {rows:gone};}
    throw new Error('unexpected SQL: '+sql);
  }};
}

test('cleanName keeps measurement extensions and strips paths/control characters',()=>{
  assert.equal(cleanName('C:\\data\\20261202_시화.txt'),'20261202_시화.txt');
  assert.equal(cleanName('a\u0000b.CSV'),'ab.CSV');
  assert.equal(cleanName('report.exe'),null);
  assert.equal(cleanName(''),null);
});
test('files API requires a session and an enabled institution',async()=>{
  delete process.env.MAMO_RESULT_DB_INSTITUTIONS;
  assert.equal((await call(files,{})).status,401);
  const hangang=await session('hangang-x');
  assert.equal((await call(files,{cookie:hangang})).status,403);
  const capital=await session('capital-x');
  assert.equal((await call(files,{method:'POST',cookie:capital,type:'text/plain',body:{}})).status,415);
});
async function scenario(pool){
  usePool(pool);resetSchema();delete process.env.MAMO_RESULT_DB_INSTITUTIONS;
  const capital=await session('capital-x'),master=await session('master-x');
  const text='No.,Time,Latitude,Longitude,TVOC\n1,10:00:00,37.3,126.7,12\n';
  const saved=await call(files,{method:'POST',cookie:capital,body:{filename:'20261202_시화.txt',contentBase64:b64(text)}});
  assert.equal(saved.status,201);assert.equal(saved.json.duplicate,false);
  assert.equal(saved.json.file.sha256,createHash('sha256').update(text).digest('hex'),'hash computed by the server');
  const again=await call(files,{method:'POST',cookie:capital,body:{filename:'renamed.txt',contentBase64:b64(text)}});
  assert.equal(again.status,200);assert.equal(again.json.duplicate,true);assert.equal(again.json.file.id,saved.json.file.id);
  assert.equal((await call(files,{method:'POST',cookie:capital,body:{filename:'x.pdf',contentBase64:b64(text)}})).status,400);
  assert.equal((await call(files,{method:'POST',cookie:capital,body:{filename:'big.txt',contentBase64:Buffer.alloc(MAX_FILE_BYTES+1,65).toString('base64')}})).status,413);
  const masterFile=await call(files,{method:'POST',cookie:master,body:{filename:'master.csv',contentBase64:b64('m')}});
  // capital sees only its own file; master sees both
  const listCapital=await call(files,{cookie:capital});assert.deepEqual(listCapital.json.files.map(f=>f.filename),['20261202_시화.txt']);
  const listMaster=await call(files,{cookie:master});assert.equal(listMaster.json.files.length,2);assert.equal(listMaster.json.master,true);
  // reopen returns the original bytes
  const opened=await call(files,{cookie:capital,url:'/api/files?id='+saved.json.file.id});
  assert.equal(Buffer.from(opened.json.file.contentBase64,'base64').toString('utf8'),text);
  assert.equal((await call(files,{cookie:capital,url:'/api/files?id='+masterFile.json.file.id})).status,404,'other institution file hidden');
  // master cannot delete capital's file; capital can
  const masterDelete=await call(files,{method:'DELETE',cookie:master,body:{ids:[saved.json.file.id]}});assert.deepEqual(masterDelete.json.deleted,[]);
  const capitalDelete=await call(files,{method:'DELETE',cookie:capital,body:{ids:[saved.json.file.id]}});assert.deepEqual(capitalDelete.json.deleted,[saved.json.file.id]);
  assert.equal((await call(files,{cookie:capital})).json.files.length,0);
}
test('files API: auto-save, duplicate, isolation, reopen, delete (in-memory)',()=>scenario(fakePool()));
test('files API on real Postgres',{skip:!process.env.MAMO_TEST_DATABASE_URL},async()=>{
  const pool=new pg.Pool({connectionString:process.env.MAMO_TEST_DATABASE_URL});
  await pool.query('DROP TABLE IF EXISTS mamo_source_files');
  try{await scenario(pool);}finally{await pool.end();}
});
