import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';

export async function startRecoveryWeb({port=19339,getStatus,onRecover}){
  const token=randomBytes(24).toString('hex');
  const files=new Map(await Promise.all(['recovery.html','recovery.js','theme.css'].map(async name=>[name,await readFile(new URL('./web/'+name,import.meta.url),'utf8')])));
  let busy=false;
  const server=createServer(async(req,res)=>{
    const origin='http://127.0.0.1:'+server.address().port;
    const json=(code,body)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body));};
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
    if(req.headers.host!==new URL(origin).host||(req.headers.origin&&req.headers.origin!==origin))return json(403,{error:'LOCAL_ORIGIN_REQUIRED'});
    try{
      if(req.method==='GET'&&['/','/recovery.js','/theme.css'].includes(req.url)){
        const name=req.url==='/'?'recovery.html':req.url.slice(1);
        res.writeHead(200,{'Content-Type':name.endsWith('.js')?'text/javascript; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8'});
        res.end(files.get(name).replace('__CSRF_TOKEN__',token));return;
      }
      if(req.method==='GET'&&req.url==='/health')return json(200,{ok:true,app:'boss-recovery'});
      if(req.method==='GET'&&req.url==='/api/status')return json(200,await getStatus());
      if(req.method==='POST'&&req.url==='/api/recover'){
        if(req.headers.origin!==origin||req.headers['x-csrf-token']!==token)return json(403,{error:'INVALID_REQUEST_ORIGIN'});
        let size=0;for await(const chunk of req){size+=chunk.length;if(size>1000)return json(413,{error:'REQUEST_TOO_LARGE'});}
        if(busy)return json(202,{state:'recovering'});
        busy=true;
        try{await onRecover();return json(202,{state:'recovering'});}finally{busy=false;}
      }
      return json(404,{error:'NOT_FOUND'});
    }catch{return json(503,{error:'RECOVERY_UNAVAILABLE'});}
  });
  server.requestTimeout=10000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});return server;
}
