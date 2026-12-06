import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildUsageReportV2} from './productUsageReportV2';
import {parseAdminRequest,adminRpcCall} from './adminGuard';
const params={since:'2026-12-01',until:'2026-12-06'};
const rawRow={axis:'current',screen:'chat',action:'server.message.saved',tier:'',period:'',views:0,clicks:0,successes:12,errors:0,cancelled:0,quantity:0,users:null,sketch_versions:0};

test('admin audience defaults to users, forwards explicit selection and rejects malformed values',()=>{
 const parse=(p:Record<string,unknown>)=>parseAdminRequest({action:'product_usage_v2',params:{...params,...p}},Date.parse('2026-12-06T12:00Z'));
 const def=parse({});assert.equal(def.ok,true);if(def.ok)assert.equal(def.params.audience,'users');
 for(const audience of ['users','guests','technical','all']){
  const r=parse({audience});assert.equal(r.ok,true);if(r.ok)assert.equal(adminRpcCall(r.action,r.params,'admin').args.p_filters.audience,audience);
 }
 for(const audience of ['bogus',null,[],{},true])assert.equal(parse({audience}).ok,false);
 const legacy=parse({include_technical:true});if(legacy.ok)assert.equal(legacy.params.audience,'all');else assert.fail('legacy include');
 const guest=parse({tier:'visitor'});if(guest.ok)assert.equal(guest.params.audience,'guests');else assert.fail('legacy visitor');
});
test('new admin report has a bounded server RPC without breaking v1',()=>{
 const req=parseAdminRequest({action:'product_usage_v2',params:{...params,view:'tiers'}},Date.parse('2026-12-06T12:00Z'));
 assert.equal(req.ok,true);if(req.ok)assert.equal(adminRpcCall(req.action,req.params,'admin').name,'admin_product_usage_v2');
 assert.equal(parseAdminRequest({action:'product_usage_v2',params:{...params,view:'private'}},Date.parse('2026-12-06T12:00Z')).ok,false);
 assert.equal(parseAdminRequest({action:'product_usage_v2',params:{...params,view:['tiers']}},Date.parse('2026-12-06T12:00Z')).ok,false);
});
test('server metrics without device attribution are unavailable, never zero on a phone filter',()=>{
 const report=buildUsageReportV2({rows:[rawRow],meta:{enabled:true,device_supported:false}}, {...params,device:'phone'});
 assert.equal(report.current[0].successes,null);
 assert.equal(report.current[0].users,null);
});
test('units, cancellations and incompatible user estimates stay separate',()=>{
 const report=buildUsageReportV2({rows:[{...rawRow,action:'server.voice.speech.seconds',quantity:90.5},
  {...rawRow,action:'voice.listen.operation',clicks:5,successes:1,errors:1,cancelled:3,sketch_versions:2,users:{'1':2}}],meta:{enabled:false}},params);
 assert.equal(report.current[0].quantity,90.5);
 assert.equal(report.current[0].unit,'seconds');
 assert.equal(report.current[1].cancelled,3);
 assert.equal(report.current[1].users,null);
 assert.equal(report.meta.enabled,false);
 assert.throws(()=>buildUsageReportV2({rows:[{...rawRow,quantity:-1}]},params));
 assert.throws(()=>buildUsageReportV2({rows:[{...rawRow,action:'private-event'}]},params));
});
test('a clipped week is marked partial rather than presented as a complete bucket',()=>{
 const report=buildUsageReportV2({rows:[{...rawRow,axis:'timeline',period:'2026-11-30'}],meta:{}},{...params,granularity:'week'},Date.parse('2026-12-10T12:00Z'));
 assert.equal(report.timeline[0].partialPeriod,true);
});
