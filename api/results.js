// Cumulative result rows (결과보고서 누적). Each institution sees and deletes only its own rows;
// the master profile can read every institution's rows. Identity comes only from the signed session cookie.
import pg from 'pg';
import sheet from '../src/result-sheet.js';
import institution from '../src/institution-access.js';
import {read,resultDbAllowed} from '../server/session.js';
export const config={maxDuration:30};

let pool=null,ready=null;
function connectionString(){return process.env.DATABASE_URL_POOLED||process.env.DATABASE_URL||process.env.POSTGRES_URL||'';}
export function database(){
  if(!pool){
    const raw=connectionString();if(!raw)return null;
    // TLS is configured explicitly below; drop sslmode so pg does not override it (and warn about alias semantics).
    let url=raw;try{const parsed=new URL(raw);parsed.searchParams.delete('sslmode');url=parsed.toString();}catch{}
    const local=/@(localhost|127\.0\.0\.1)[:/]/.test(url);
    pool=new pg.Pool({connectionString:url,max:3,idleTimeoutMillis:10000,ssl:local?false:{rejectUnauthorized:true}});
  }
  return pool;
}
export async function ensureSchema(client){
  ready??=client.query(`CREATE TABLE IF NOT EXISTS mamo_result_rows (
      id bigserial PRIMARY KEY,
      institution_id text NOT NULL,
      form_version text NOT NULL,
      measured_on date,
      source_sha256 text,
      source_name text,
      row_data jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now());
    CREATE INDEX IF NOT EXISTS mamo_result_rows_inst_date ON mamo_result_rows (institution_id, measured_on);
    CREATE UNIQUE INDEX IF NOT EXISTS mamo_result_rows_inst_source ON mamo_result_rows (institution_id, form_version, source_sha256) WHERE source_sha256 IS NOT NULL;`).catch(error=>{ready=null;throw error;});
  return ready;
}
/** Test hook: use a specific pool (and reset the schema promise). */
export function usePool(next){pool=next;ready=null;}

function send(res,status,payload){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(payload));}
const fail=(res,status,code,message)=>send(res,status,{ok:false,error:{code,message}});
const isDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'T00:00:00Z'));
function body(req){
  if(req.body&&typeof req.body==='object')return req.body;
  if(typeof req.body==='string'&&req.body)return JSON.parse(req.body);
  return {};
}

export default async function handler(req,res){
  const session=read(req);
  if(!session){fail(res,401,'session','다시 로그인하세요. (접속 확인 시간이 지났거나 로그인하지 않았습니다)');return;}
  if(!resultDbAllowed(session.id)){fail(res,403,'not-enabled','이 기관은 결과 누적 DB를 사용하지 않습니다.');return;}
  if(!['GET','POST','DELETE'].includes(req.method)){res.setHeader('Allow','GET, POST, DELETE');fail(res,405,'method','지원하지 않는 요청입니다.');return;}
  // Same-site cookie + JSON content type: a cross-site form cannot submit these writes.
  if(req.method!=='GET'&&!/^application\/json\b/i.test(String(req.headers?.['content-type']||''))){fail(res,415,'invalid-request','JSON 요청만 사용할 수 있습니다.');return;}
  const client=database();
  if(!client){fail(res,503,'database','결과 DB가 아직 연결되지 않았습니다. 관리자에게 DB 연결(DATABASE_URL)을 요청하세요.');return;}
  const master=session.id==='master';
  try{
    await ensureSchema(client);
    if(req.method==='GET'){
      const url=new URL(req.url,'http://localhost'),from=url.searchParams.get('from'),to=url.searchParams.get('to');
      if((from&&!isDate(from))||(to&&!isDate(to))){fail(res,400,'invalid-request','기간 형식을 확인하세요.');return;}
      const where=['form_version = $1'],args=[sheet.FORM_VERSION];
      if(!master){args.push(session.id);where.push(`institution_id = $${args.length}`);}
      if(from){args.push(from);where.push(`measured_on >= $${args.length}`);}
      if(to){args.push(to);where.push(`measured_on <= $${args.length}`);}
      const {rows}=await client.query(`SELECT id, institution_id, measured_on::text AS measured_on, source_name, row_data, created_at FROM mamo_result_rows WHERE ${where.join(' AND ')} ORDER BY measured_on NULLS LAST, created_at LIMIT 5001`,args);
      const truncated=rows.length>5000;
      send(res,200,{ok:true,master,truncated,rows:rows.slice(0,5000).map(r=>({id:String(r.id),institution:institution.profile(r.institution_id)?.name||r.institution_id,mine:r.institution_id===session.id,measuredOn:r.measured_on,sourceName:r.source_name,createdAt:r.created_at,row:r.row_data}))});
      return;
    }
    let input;try{input=body(req);}catch{fail(res,400,'invalid-request','요청 형식을 확인하세요.');return;}
    if(req.method==='POST'){
      const row=input?.row;
      if(input?.formVersion!==sheet.FORM_VERSION||!sheet.validRow(row)){fail(res,400,'invalid-row','결과 행 형식이 현재 양식과 다릅니다. 화면을 새로고침한 뒤 다시 저장하세요.');return;}
      if(!String(row.info[12]??'').trim()){fail(res,400,'invalid-row','비고(이동차)를 입력하세요.');return;}
      // 기관 번호·점검기관 always come from the session, never from the browser.
      const office=sheet.office(session.profile.department);
      const stored={info:[office.number,...row.info.slice(1,3),office.short,...row.info.slice(4)],means:row.means,sds:row.sds};
      const sha=typeof input.source?.sha256==='string'&&/^[a-f0-9]{64}$/.test(input.source.sha256)?input.source.sha256:null;
      const name=typeof input.source?.name==='string'?input.source.name.slice(0,200):null;
      const result=await client.query(`INSERT INTO mamo_result_rows (institution_id, form_version, measured_on, source_sha256, source_name, row_data) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,[session.id,sheet.FORM_VERSION,stored.info[2],sha,name,JSON.stringify(stored)]);
      if(!result.rows.length){fail(res,409,'duplicate','같은 측정 파일의 결과가 이미 저장되어 있습니다. 다시 저장하려면 누적 결과에서 기존 행을 삭제하세요.');return;}
      send(res,201,{ok:true,id:String(result.rows[0].id)});
      return;
    }
    const ids=Array.isArray(input?.ids)?input.ids:[];
    if(!ids.length||ids.length>500||!ids.every(id=>typeof id==='string'&&/^\d{1,18}$/.test(id))){fail(res,400,'invalid-request','삭제할 행을 선택하세요.');return;}
    // Deletion is limited to the logged-in institution's own rows (master included).
    const result=await client.query('DELETE FROM mamo_result_rows WHERE institution_id = $1 AND id = ANY($2::bigint[]) RETURNING id',[session.id,ids]);
    send(res,200,{ok:true,deleted:result.rows.map(r=>String(r.id))});
  }catch(error){
    console.error('results',error?.code||error?.message);
    fail(res,500,'database','결과 DB 처리 중 오류가 발생했습니다. 잠시 후 다시 시도하세요.');
  }
}
