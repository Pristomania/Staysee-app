"""Guarded installation of builder tools only. Payload travels on SSH stdin."""
import datetime,hashlib,json,os,stat,subprocess,sys,tempfile
from pathlib import Path
BASE=Path('/opt/staysee-selfhost')
OLD={
 'scripts/build-functions-checked.sh':'c3fb0d70e889db56a7e780c373b3cc76138e241a3f5e03b8ea9acc0399e88ced',
 'deploy/supabase-selfhost/prepare-functions.mjs':'a74d5a52e3788144b0947ad2ac6cad02db0f4184b925ec92af902b95ff14ce6f'}
CORE='scripts/build-functions-safe.py'
RUNTIME_SHA='fdf412af14ad4fddda96fc36bcb848ccb5d46011e6569c198eb18d3621981736'
def sha(b):return hashlib.sha256(b).hexdigest()
def fail(reason):raise RuntimeError(reason)
def validate_payload(files):
 if not isinstance(files,dict) or set(files)!={CORE,*OLD}:fail('unexpected_payload_files')
 if any(not isinstance(value,str) or not 1<=len(value.encode())<=100000 for value in files.values()):fail('invalid_payload')
def env_snapshot():
 rows=json.loads(subprocess.check_output(['docker','inspect','staysee-selfhost-functions','--format','{{json .Config.Env}}'],text=True,stderr=subprocess.PIPE))
 return sha(json.dumps(sorted(rows)).encode())
def container_ids():
 ids=subprocess.check_output(['docker','ps','-q','--no-trunc'],text=True,stderr=subprocess.PIPE).split()
 data=json.loads(subprocess.check_output(['docker','inspect',*ids],text=True,stderr=subprocess.PIPE))
 return sorted((c['Name'],c['Id'],c['State']['StartedAt'],c.get('RestartCount',0)) for c in data)
def no_legacy_jobs():
 for p in Path('/proc').glob('[0-9]*/cmdline'):
  try:args=p.read_bytes().split(b'\0')
  except (FileNotFoundError,ProcessLookupError):continue
  if any(os.path.basename(os.fsdecode(a)) in ['prepare-functions.mjs','build-functions-checked.sh'] for a in args if a):fail('legacy_build_job_active')
def install(files):
 validate_payload(files)
 core_scope={'__name__':'installer_validation','__file__':str(BASE/CORE)}
 exec(compile(files[CORE],str(BASE/CORE),'exec'),core_scope)
 precheck=core_scope['build'](BASE,True,expected_runtime_sha=RUNTIME_SHA,require_unchanged=True)
 deploy=BASE/'deploy/supabase-selfhost'
 with core_scope['build_lock'](deploy):
  core_scope['regular_dir'](BASE);before={}
  for relative,want in OLD.items():
   p=BASE/relative;data=core_scope['read_regular'](p)
   if sha(data)!=want:fail('existing_tool_changed')
   before[relative]=data
  if (BASE/CORE).exists() or (BASE/CORE).is_symlink():fail('core_already_exists_review_before_reinstall')
  runtime=core_scope['inventory'](deploy/'functions-build');source=core_scope['inventory'](BASE/'supabase/functions',True);router=core_scope['inventory'](deploy/'functions-main')
  if core_scope['manifest_sha'](runtime)!=RUNTIME_SHA:fail('runtime_changed')
  candidate={**source,**{dest:router[name] for name,dest in core_scope['ROUTER'].items()}}
  if candidate!=runtime:fail('candidate_changed_before_installation')
  no_legacy_jobs()
  core_scope['regular_dir'](BASE/'dump')
  env=env_snapshot();containers=container_ids();compose=(deploy/'docker-compose.yml').read_bytes()
  def settings_snapshot():
   paths=set(deploy.glob('*.env'))|{deploy/'.env'}
   return {str(p):sha(core_scope['read_regular'](p)) for p in paths if p.exists()}
  settings=settings_snapshot()
  backup=BASE/'dump'/('functions-build-safety-'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ'))
  backup.mkdir(mode=0o700)
  for relative,data in before.items():
   p=backup/relative;p.parent.mkdir(parents=True,exist_ok=True)
   with open(p,'xb') as f:os.fchmod(f.fileno(),0o600);f.write(data);f.flush();os.fsync(f.fileno())
  # Stage all files before replacing the compatibility entrypoints. Core first.
  prepared={}
  for relative,value in files.items():
   target=BASE/relative;core_scope['regular_dir'](target.parent)
   fd,name=tempfile.mkstemp(prefix='.builder-install-',dir=target.parent)
   with os.fdopen(fd,'wb') as f:os.fchmod(f.fileno(),0o755 if relative.endswith('.sh') else 0o644);f.write(value.encode());f.flush();os.fsync(f.fileno())
   prepared[relative]=Path(name)
  def assert_baseline():
   if core_scope['inventory'](deploy/'functions-build')!=runtime or core_scope['inventory'](BASE/'supabase/functions',True)!=source or core_scope['inventory'](deploy/'functions-main')!=router or env_snapshot()!=env or container_ids()!=containers or (deploy/'docker-compose.yml').read_bytes()!=compose or settings_snapshot()!=settings:fail('concurrent_server_change')
  try:
   assert_baseline()
   no_legacy_jobs()
   if any(core_scope['read_regular'](BASE/k)!=v for k,v in before.items()):fail('tool_drift_before_install')
   os.link(prepared[CORE],BASE/CORE)
   for relative in ['deploy/supabase-selfhost/prepare-functions.mjs','scripts/build-functions-checked.sh']:
    if core_scope['read_regular'](BASE/relative)!=before[relative]:fail('tool_changed_during_install')
    os.replace(prepared[relative],BASE/relative)
   if any(core_scope['read_regular'](BASE/k)!=v.encode() for k,v in files.items()):fail('installed_bytes_differ')
   assert_baseline()
   no_legacy_jobs()
   report={'installed':True,'backup':str(backup),'runtime_unchanged':True,'source_unchanged':True,'containers_unchanged':True,'container_start_times_unchanged':True,'environment_unchanged':True,'env_files_unchanged':True,'compose_unchanged':True,'files':{k:sha(v.encode()) for k,v in files.items()},'precheck':precheck}
   with open(backup/'receipt.json','x') as f:os.fchmod(f.fileno(),0o600);json.dump(report,f,sort_keys=True)
   print(json.dumps(report,sort_keys=True))
  finally:
   for p in prepared.values():
    if p.exists():p.unlink()
if __name__=='__main__':
 try:install(json.load(sys.stdin))
 except Exception as error:
  print('BUILD_SAFETY_INSTALL_UNCONFIRMED: '+(str(error) if isinstance(error,RuntimeError) else type(error).__name__)+'; inspect private backup before retry',file=sys.stderr);sys.exit(1)
