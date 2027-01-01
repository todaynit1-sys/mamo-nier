import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import kmaHandler from '../api/kma.js';
import institutionHandler from '../api/institution.js';
import addressHandler from '../api/address.js';
import resultsHandler from '../api/results.js';
import filesHandler from '../api/files.js';
import airHandler from '../api/air.js';
const root=path.resolve(import.meta.dirname,'../dist');
http.createServer(async(req,res)=>{
  const requested=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const handlers={'/api/kma':kmaHandler,'/api/institution':institutionHandler,'/api/address':addressHandler,'/api/results':resultsHandler,'/api/files':filesHandler,'/api/air':airHandler};
  if(Object.hasOwn(handlers,requested)){const limit=requested==='/api/files'?4718592:requested==='/api/results'?65536:2048;
    const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>limit){res.writeHead(413,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:false,error:{code:'invalid-request',message:'조회 요청이 너무 큽니다.'}}));return;}chunks.push(chunk);}
    req.body=Buffer.concat(chunks).toString('utf8');await handlers[requested](req,res);return;
  }
  const file=path.resolve(root,'.'+(requested==='/'?'/index.html':requested));
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end('Not found');return;}
  res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8');
  fs.createReadStream(file).pipe(res);
}).listen(8766,'127.0.0.1',()=>console.log('MAMO development: http://127.0.0.1:8766'));
