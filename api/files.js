// Stored measurement files (측정 파일 보관함). An uploaded measurement file is saved as-is so it can be reopened later.
// Same access rule as the result DB: each institution sees and deletes only its own files; master can read every file.
// Identity comes only from the signed session cookie.
import {createHash} from 'node:crypto';
import institution from '../src/institution-access.js';
import {read,resultDbAllowed} from '../server/session.js';
import {database} from './results.js';
export const config={maxDuration:30};

/** Largest original file accepted (base64 in JSON must stay under the 4.5 MB function request limit). */
export const MAX_FILE_BYTES=3*1024*1024;
const NAME_PATTERN=/\.(csv|txt|tsv|xlsx|xls)$/i;

let ready=null;
export async function ensureSchema(client){
  ready??=client.query(`CREATE TABLE IF NOT EXISTS mamo_source_files (
      id bigserial PRIMARY KEY,
      institution_id text NOT NULL,
      filename text NOT NULL,
      size_bytes integer NOT NULL,
      sha256 text NOT NULL,
      content bytea NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now());
    CREATE UNIQUE INDEX IF NOT EXISTS mamo_source_files_inst_sha ON mamo_source_files (institution_id, sha256);
    CREATE INDEX IF NOT EXISTS mamo_source_files_inst_created ON mamo_source_files (institution_id, created_at DESC);`).catch(error=>{ready=null;throw error;});
  return ready;
}
/** Test hook: reset the schema promise (use together with results.usePool). */
export function resetSchema(){ready=null;}

function send(res,status,payload){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(payload));}
const fail=(res,status,code,message)=>send(res,status,{ok:false,error:{code,message}});
function body(req){
  if(req.body&&typeof req.body==='object')return req.body;
  if(typeof req.body==='string'&&req.body)return JSON.parse(req.body);
  return {};
}
/** Keep a readable file name; strip path parts and control characters. */
export function cleanName(value){
  const name=String(value??'').split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f]/g,'').trim().slice(-200);
  return NAME_PATTERN.test(name)?name:null;
}
const meta=(r,session)=>({id:String(r.id),filename:r.filename,sizeBytes:r.size_bytes,sha256:r.sha256,createdAt:r.created_at,institution:institution.profile(r.institution_id)?.name||r.institution_id,mine:r.institution_id===session.id});

export default async function handler(req,res){
  const session=read(req);
  if(!session){fail(res,401,'session','다시 로그인하세요. (접속 확인 시간이 지났거나 로그인하지 않았습니다)');return;}
  if(!resultDbAllowed(session.id)){fail(res,403,'not-enabled','이 기관은 측정 파일 보관함을 사용하지 않습니다.');return;}
  if(!['GET','POST','DELETE'].includes(req.method)){res.setHeader('Allow','GET, POST, DELETE');fail(res,405,'method','지원하지 않는 요청입니다.');return;}
  // Same-site cookie + JSON content type: a cross-site form cannot submit these writes.
  if(req.method!=='GET'&&!/^application\/json\b/i.test(String(req.headers?.['content-type']||''))){fail(res,415,'invalid-request','JSON 요청만 사용할 수 있습니다.');return;}
  const client=database();
  if(!client){fail(res,503,'database','결과 DB가 아직 연결되지 않았습니다. 관리자에게 DB 연결(DATABASE_URL)을 요청하세요.');return;}
  const master=session.id==='master';
  try{
    await ensureSchema(client);
    if(req.method==='GET'){
      const url=new URL(req.url,'http://localhost'),id=url.searchParams.get('id');
      if(id!==null){
        if(!/^\d{1,18}$/.test(id)){fail(res,400,'invalid-request','파일 번호를 확인하세요.');return;}
        const args=[id];let where='id = $1';if(!master){args.push(session.id);where+=' AND institution_id = $2';}
        const {rows}=await client.query(`SELECT id, institution_id, filename, size_bytes, sha256, created_at, content FROM mamo_source_files WHERE ${where}`,args);
        if(!rows.length){fail(res,404,'not-found','파일을 찾지 못했습니다. 이미 삭제되었을 수 있습니다.');return;}
        send(res,200,{ok:true,file:{...meta(rows[0],session),contentBase64:Buffer.from(rows[0].content).toString('base64')}});
        return;
      }
      const args=[];let where='';if(!master){args.push(session.id);where='WHERE institution_id = $1';}
      const {rows}=await client.query(`SELECT id, institution_id, filename, size_bytes, sha256, created_at FROM mamo_source_files ${where} ORDER BY created_at DESC LIMIT 1001`,args);
      send(res,200,{ok:true,master,truncated:rows.length>1000,files:rows.slice(0,1000).map(r=>meta(r,session))});
      return;
    }
    let input;try{input=body(req);}catch{fail(res,400,'invalid-request','요청 형식을 확인하세요.');return;}
    if(req.method==='POST'){
      const filename=cleanName(input?.filename);
      if(!filename){fail(res,400,'invalid-file','CSV·TXT·TSV·XLSX·XLS 측정 파일만 보관할 수 있습니다.');return;}
      const encoded=typeof input?.contentBase64==='string'?input.contentBase64:'';
      if(!encoded||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)){fail(res,400,'invalid-file','파일 내용을 읽지 못했습니다.');return;}
      const content=Buffer.from(encoded,'base64');
      if(!content.length){fail(res,400,'invalid-file','빈 파일은 보관하지 않습니다.');return;}
      if(content.length>MAX_FILE_BYTES){fail(res,413,'too-large','3MB보다 큰 파일은 보관함에 저장하지 않습니다.');return;}
      // The hash is computed here from the stored bytes, never taken from the browser.
      const sha=createHash('sha256').update(content).digest('hex');
      const inserted=await client.query('INSERT INTO mamo_source_files (institution_id, filename, size_bytes, sha256, content) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id, institution_id, filename, size_bytes, sha256, created_at',[session.id,filename,content.length,sha,content]);
      if(inserted.rows.length){send(res,201,{ok:true,duplicate:false,file:meta(inserted.rows[0],session)});return;}
      const {rows}=await client.query('SELECT id, institution_id, filename, size_bytes, sha256, created_at FROM mamo_source_files WHERE institution_id = $1 AND sha256 = $2',[session.id,sha]);
      send(res,200,{ok:true,duplicate:true,file:rows[0]?meta(rows[0],session):null});
      return;
    }
    const ids=Array.isArray(input?.ids)?input.ids:[];
    if(!ids.length||ids.length>500||!ids.every(id=>typeof id==='string'&&/^\d{1,18}$/.test(id))){fail(res,400,'invalid-request','삭제할 파일을 선택하세요.');return;}
    // Deletion is limited to the logged-in institution's own files (master included).
    const result=await client.query('DELETE FROM mamo_source_files WHERE institution_id = $1 AND id = ANY($2::bigint[]) RETURNING id',[session.id,ids]);
    send(res,200,{ok:true,deleted:result.rows.map(r=>String(r.id))});
  }catch(error){
    console.error('files',error?.code||error?.message);
    fail(res,500,'database','측정 파일 보관함 처리 중 오류가 발생했습니다. 잠시 후 다시 시도하세요.');
  }
}
