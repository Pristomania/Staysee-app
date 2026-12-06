import assert from 'node:assert/strict';
import {test} from 'node:test';
import http from 'node:http';
import {createGateway} from '../deploy/smartcaptcha/gateway.mjs';
import {signupConsentData} from './lib/signup-consent-fixture.mjs';

test('restricted registration guards all creation paths without blocking existing authentication',async t=>{
 const received=[];let captcha=0;
 const upstream=http.createServer(async(req,res)=>{let b='';for await(const c of req)b+=c;received.push({path:req.url,body:b?JSON.parse(b):null});res.setHeader('content-type','application/json');res.end('{}');});
 await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
 const gate=createGateway({upstream:`http://127.0.0.1:${upstream.address().port}`,secret:'fixture',signupMode:'restricted',signupEmail:'Allowed@Example.invalid',validate:async()=>{captcha++;return {status:'ok',host:'staysee.ru'};}});
 await new Promise(r=>gate.listen(0,'127.0.0.1',r));t.after(()=>{gate.closeAllConnections();gate.close();upstream.closeAllConnections();upstream.close();});
 const base=`http://127.0.0.1:${gate.address().port}`;
 const post=(path,b)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});
 const token={gotrue_meta_security:{captcha_token:'fixture'}};
 for(const path of ['/signup','/signup/','/otp','/magiclink'])assert.equal((await post(path,{email:'other@example.invalid',...token})).status,403,path);
 for(const create_user of [true,'false',null,0])assert.equal((await post('/otp',{email:'other@example.invalid',create_user,...token})).status,403);
 assert.equal(received.length,0);assert.equal(captcha,0);
 for(const b of [
  {email:'allowed@example.invalid',Email:'other@example.invalid'},
  {EMAIL:'allowed@example.invalid'},
  {email:'other@example.invalid',create_user:false,Create_User:true},
  {email:'allowed@example.invalid',Phone:'+70000000000'},
  {email:'other@example.invalid',create_user:false,'create_uſer':true},
 ])assert.equal((await post('/otp',{...b,...token})).status,400,'ambiguous Go-compatible field spelling must not reach Auth');
 assert.equal(received.length,0);
 assert.equal((await post('/signup',{email:'allowed@example.invalid'})).status,400);
 assert.equal((await post('/signup',{email:' ALLOWED@example.invalid ',data:signupConsentData(),...token})).status,200);
 for(const path of ['/recover','/resend'])assert.equal((await post(path,{email:'other@example.invalid',...token})).status,200);
 assert.equal((await post('/otp',{email:'other@example.invalid',create_user:false,...token})).status,200);
 assert.equal((await post('/magiclink',{email:'other@example.invalid',create_user:false,...token})).status,403,'legacy magiclink creation semantics are not trusted');
 assert.equal((await post('/signup',{email:'other@example.invalid',create_user:false,...token})).status,403);
 assert.equal((await post('/token?grant_type=password',{email:'other@example.invalid',password:'fixture'})).status,200);
 assert.equal((await fetch(base+'/verify?token=fixture')).status,200);
 const denied=await post('/signup',{email:'other@example.invalid',...token});assert.doesNotMatch(await denied.text(),/allowed@example/i);
});

test('missing or malformed gate configuration closes creation; explicit open preserves public flow',async t=>{
 let received=0;
 const upstream=http.createServer((req,res)=>{received++;res.end('{}');});await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
 t.after(()=>{upstream.closeAllConnections();upstream.close();});
 for(const options of [{},{signupMode:'bad'},{signupMode:'restricted'},{signupMode:'restricted',signupEmail:'not-an-email'},{signupMode:'closed',signupEmail:'a@example.invalid'},{signupMode:'open'}]){
  const gate=createGateway({upstream:`http://127.0.0.1:${upstream.address().port}`,secret:'fixture',validate:async()=>({status:'ok',host:'staysee.ru'}),...options});await new Promise(r=>gate.listen(0,'127.0.0.1',r));
  try{
   const base=`http://127.0.0.1:${gate.address().port}`,before=received;
   const response=await fetch(base+'/signup',{method:'POST',body:JSON.stringify({email:'a@example.invalid',data:signupConsentData(),gotrue_meta_security:{captcha_token:'fixture'}})});
   assert.equal(response.status,options.signupMode==='open'?200:403);
   assert.equal(received-before,options.signupMode==='open'?1:0);
   assert.equal((await fetch(base+'/token?grant_type=refresh_token',{method:'POST',body:'{}'})).status,200);
  }finally{gate.closeAllConnections();gate.close();}
 }
});
