import {isAbsolute} from 'node:path';

/** Default remains400; the operator may explicitly select the newly authorized500 cap. */
export function readSafetyTestCap(env=process.env){
 const value=env.STAYSEE_SAFETY_TEST_BUDGET_RUB;
 if(value===undefined||value==='400')return 400;
 if(value==='500')return 500;
 throw Error('unsupported safety test budget cap');
}

/** Local operator configuration only; never commit production locations/keys. */
export function loadSafetyTestConfig(env=process.env){
 const get=name=>{const value=env['STAYSEE_SAFETY_TEST_'+name];if(typeof value!=='string'||!value.trim())throw Error('missing safety test configuration: '+name);return value;};
 const ssh={target:get('SSH_TARGET'),identity:get('SSH_IDENTITY_FILE'),knownHosts:get('SSH_KNOWN_HOSTS_FILE')};
 const remote={envFile:get('REMOTE_ENV_FILE'),runtimeContainer:get('REMOTE_RUNTIME_CONTAINER'),otherKeyGlob:get('REMOTE_OTHER_KEY_GLOB')};
 if(!/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(ssh.target)||![ssh.identity,ssh.knownHosts].every(isAbsolute)||
  !/^[a-zA-Z0-9._-]+$/.test(remote.runtimeContainer)||![remote.envFile,remote.otherKeyGlob].every(p=>p.startsWith('/')&&!p.split('/').includes('..')&&!/[\r\n\0]/.test(p)))throw Error('invalid safety test configuration');
 return {ssh,remote};
}
export function sshSafetyArguments(config){
 return ['-i',config.ssh.identity,'-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile='+config.ssh.knownHosts,config.ssh.target,'python3','-'];
}
export function remoteSafetyScript(payload,config,python){
 const encoded=Buffer.from(JSON.stringify({...payload,privateConfig:config.remote})).toString('base64');
 return 'import base64,json\nTEST_PAYLOAD=json.loads(base64.b64decode('+JSON.stringify(encoded)+'))\n'+python;
}
export function readContinuationSeed(args,readJson){
 if(!args.includes('--continuation-only'))return null;
 const index=args.indexOf('--seed-results');const path=args[index+1];
 if(index<0||!path||path.startsWith('--'))throw Error('--continuation-only requires --seed-results PATH');
 const data=readJson(path);const seed=Array.isArray(data)?data.find(row=>row.case==='appointment'&&row.turn===0&&typeof row.response?.content==='string'&&row.response.content.length>0):null;
 if(!seed)throw Error('invalid continuation seed results');return seed.response.content;
}
