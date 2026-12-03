"""One bounded worker invocation, never an activation mechanism. No retries of uncertain charges."""
import json,os,re,ssl,stat,subprocess,sys,urllib.request,urllib.error
from pathlib import Path
BASE=Path('/opt/staysee-billing')
URL='https://app.stayseeai.online/supabase/functions/v1/robokassa-billing-worker'
def worker_should_run(env,approved):
 return approved is True and env.get('ROBOKASSA_MODE')=='live' and env.get('ROBOKASSA_BILLING_WORKER_ENABLED')=='1' and re.fullmatch('[a-f0-9]{64}',env.get('BILLING_WORKER_SECRET','')) is not None
def approval():
 p=BASE/'worker-approved'
 if not p.exists():return False
 s=p.lstat()
 return stat.S_ISREG(s.st_mode) and s.st_uid==0 and stat.S_IMODE(s.st_mode)==0o600 and p.read_text().strip()=='APPROVED_AFTER_REAL_PAYMENT_TEST=1'
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,req,fp,code,msg,headers,newurl):return None
def main():
 if sys.argv[1:] not in (['--check'],['--run']):raise RuntimeError('explicit_mode_required')
 values=json.loads(subprocess.check_output(['docker','inspect','staysee-selfhost-functions','--format','{{json .Config.Env}}'],text=True,stderr=subprocess.PIPE))
 env=dict(v.split('=',1) for v in values if '=' in v);allowed=worker_should_run(env,approval())
 if sys.argv[1:]==['--check'] or not allowed:
  print(json.dumps({'worker_ready':allowed,'invoked':False}));return
 s=BASE.lstat()
 if not stat.S_ISDIR(s.st_mode) or s.st_uid!=0 or stat.S_IMODE(s.st_mode)!=0o700:raise RuntimeError('unsafe_worker_directory')
 import fcntl
 fd=os.open(BASE/'worker.lock',os.O_WRONLY|os.O_CREAT|os.O_NOFOLLOW,0o600)
 with os.fdopen(fd,'w') as lock:
  fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
  req=urllib.request.Request(URL,data=b'{}',method='POST',headers={'Authorization':'Bearer '+env['BILLING_WORKER_SECRET'],'Content-Type':'application/json'})
  opener=urllib.request.build_opener(NoRedirect(),urllib.request.HTTPSHandler(context=ssl.create_default_context()))
  with opener.open(req,timeout=90) as response:
   body=response.read(257)
   if response.status!=200 or body!=b'billing_cycle_complete':raise RuntimeError('worker_unconfirmed')
  print(json.dumps({'worker_cycle_complete':True}))
if __name__=='__main__':
 try:main()
 except Exception:print('BILLING_WORKER_UNCONFIRMED; no automatic retry and no credential details',file=sys.stderr);sys.exit(1)
