// Signed institution session cookie. The browser cannot read or forge it (HttpOnly + HMAC).
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import institution from '../src/institution-access.js';
export const COOKIE='mamo_session';
const LIFETIME_SECONDS=12*60*60;
function secret(){
  if(process.env.MAMO_SESSION_SECRET)return process.env.MAMO_SESSION_SECRET;
  // Fallback: derived from the private access configuration, so no extra variable is required.
  if(process.env.MAMO_INSTITUTION_CODES)return createHash('sha256').update('mamo-session-v1\0'+process.env.MAMO_INSTITUTION_CODES).digest('hex');
  return null;
}
const sign=(key,payload)=>createHmac('sha256',key).update(payload).digest('base64url');
const secure=req=>String(req.headers?.['x-forwarded-proto']||'').split(',')[0].trim()==='https'||Boolean(process.env.VERCEL);
export function issue(res,req,id,now=Date.now()){
  const key=secret();if(!key)return false;
  const payload=`${id}.${Math.floor(now/1000)+LIFETIME_SECONDS}`;
  res.setHeader('Set-Cookie',`${COOKIE}=${payload}.${sign(key,payload)}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${LIFETIME_SECONDS}${secure(req)?'; Secure':''}`);
  return true;
}
/** Institutions allowed to use the 결과 누적 DB. Default: 수도권대기환경청 and master. Override with MAMO_RESULT_DB_INSTITUTIONS=capital,hangang,... */
export function resultDbAllowed(id){
  const list=String(process.env.MAMO_RESULT_DB_INSTITUTIONS||'capital,master').split(',').map(v=>v.trim()).filter(Boolean);
  return list.includes(id);
}
export function clear(res,req){res.setHeader('Set-Cookie',`${COOKIE}=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0${secure(req)?'; Secure':''}`);}
/** Returns {id, profile} for a valid, unexpired cookie; otherwise null. */
export function read(req,now=Date.now()){
  const key=secret();if(!key)return null;
  const header=String(req.headers?.cookie||'');
  const value=header.split(/;\s*/).find(part=>part.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  const match=/^([a-z]{1,20})\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(value||'');if(!match)return null;
  const [,id,exp,sig]=match,expected=Buffer.from(sign(key,`${id}.${exp}`)),given=Buffer.from(sig);
  if(expected.length!==given.length||!timingSafeEqual(expected,given))return null;
  if(Number(exp)*1000<now)return null;
  const profile=institution.profile(id);return profile?{id,profile}:null;
}
