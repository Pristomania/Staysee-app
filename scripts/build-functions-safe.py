"""Complete staged builds on Linux. No Docker, database or environment changes.

Both legacy entrypoints delegate here. Old runtime is NEVER deleted. Changed
trees are exchanged atomically and require an explicit container recreate.
"""
import argparse,ctypes,hashlib,json,os,posixpath,re,shutil,stat,sys,tempfile
from contextlib import contextmanager
from pathlib import Path

REQUIRED=(
 '_shared/robokassaAccessReceipt.ts','_shared/robokassaBillingHttp.ts',
 '_shared/robokassaBillingHttpRuntime.ts','_shared/robokassaBillingWorker.ts',
 '_shared/robokassaBillingMail.ts','_shared/robokassaBillingRuntime.ts',
 '_shared/robokassaLiveCheckout.ts','_shared/robokassaLiveResult.ts',
 'robokassa-live-create/index.ts','robokassa-live-result/index.ts',
 'robokassa-subscription/index.ts','robokassa-billing-worker/index.ts',
 'staysee-chat/index.ts','_shared/connectRetry.ts','_shared/securityNotice.ts',
 'security-notice/index.ts','voice/index.ts','month-summary/index.ts')
ROUTER={'index.ts':'main/index.ts','memory-pressure.ts':'main/memory-pressure.ts','deno.jsonc':'deno.jsonc'}
class BuildOutcomeUnconfirmed(RuntimeError):
 def __init__(self,receipt):self.receipt=str(receipt);super().__init__('atomic_exchange_outcome_unconfirmed')
def fail(reason):raise RuntimeError(reason)
def sha(data):return hashlib.sha256(data).hexdigest()
def manifest_sha(files):return sha(json.dumps(files,sort_keys=True,separators=(',',':')).encode())
def regular_dir(path):
 for parent in [*reversed(path.parents),path]:
  if not stat.S_ISDIR(parent.lstat().st_mode):fail('unsafe_directory')
def identity(path):
 s=path.lstat();return s.st_dev,s.st_ino
def read_regular(path):
 fd=os.open(path,os.O_RDONLY|getattr(os,'O_NOFOLLOW',0))
 try:
  if not stat.S_ISREG(os.fstat(fd).st_mode):fail('unsafe_file')
  with os.fdopen(fd,'rb',closefd=False) as stream:return stream.read()
 finally:os.close(fd)
def inventory(root,filtered=False):
 regular_dir(root);result={}
 def walk_error(error):raise error
 for directory,dirs,files in os.walk(root,followlinks=False,onerror=walk_error):
  for name in dirs:
   if not stat.S_ISDIR((Path(directory)/name).lstat().st_mode):fail('unsafe_directory_entry')
  for name in files:
   path=Path(directory)/name
   if not stat.S_ISREG(path.lstat().st_mode):fail('unsafe_file_entry')
   if filtered and (re.search(r'\.test\.(ts|mts)$',name) or name=='README.md'):continue
   result[path.relative_to(root).as_posix()]=sha(read_regular(path))
 return result
def local_imports(text):
 """Tokenize comments/strings/templates; do not mistake prompt text for imports.

 This is a dependency-presence check, not a JS type/parser check. Escaped
 module specifiers are rejected rather than silently mis-resolved.
 """
 tokens=[];length=len(text)
 def scan(i,stop=False):
  braces=0
  while i<length:
   c=text[i]
   if c.isspace():i+=1;continue
   if text.startswith('//',i):
    end=text.find('\n',i+2);i=length if end<0 else end+1;continue
   if text.startswith('/*',i):
    end=text.find('*/',i+2)
    if end<0:fail('unterminated_comment')
    i=end+2;continue
   if c in ['"',"'"]:
    quote=c;start=i+1;i+=1
    while i<length:
     if text[i]=='\\':i+=2;continue
     if text[i]==quote:break
     i+=1
    if i>=length:fail('unterminated_string')
    tokens.append(('string',text[start:i]));i+=1;continue
   if c=='`':
    tokens.append(('punct',';'));i+=1
    while i<length:
     if text[i]=='\\':i+=2;continue
     if text[i]=='`':i+=1;break
     if text.startswith('${',i):i=scan(i+2,True);continue
     i+=1
    else:fail('unterminated_template')
    tokens.append(('literal','template'));continue
   if c=='/' and (not tokens or tokens[-1][1] in ['=','(',',',':','[','!','?',';','{','return','throw','case','=>','&&','||','??']):
    i+=1;in_class=False
    while i<length:
     if text[i]=='\\':i+=2;continue
     if text[i]=='[':in_class=True
     elif text[i]==']':in_class=False
     elif text[i]=='/' and not in_class:i+=1;break
     i+=1
    else:fail('unterminated_regex')
    while i<length and text[i].isalpha():i+=1
    tokens.append(('literal','regex'));continue
   if c.isalpha() or c in '_$':
    start=i;i+=1
    while i<length and (text[i].isalnum() or text[i] in '_$'):i+=1
    tokens.append(('word',text[start:i]));continue
   if c=='}' and stop and braces==0:return i+1
   if c=='{':braces+=1
   elif c=='}':braces-=1
   double=text[i:i+2]
   if double in ['=>','&&','||','??']:tokens.append(('punct',double));i+=2;continue
   tokens.append(('punct',c));i+=1
  if stop:fail('unterminated_template_expression')
  return i
 scan(0)
 for i,(kind,word) in enumerate(tokens):
  if kind!='word':continue
  following=tokens[i+1:]
  candidate=None
  if word=='from' and following and following[0][0]=='string':candidate=following[0][1]
  elif word=='import' and following:
   if following[0][0]=='string':candidate=following[0][1]
   elif len(following)>1 and following[0][1]=='(' and following[1][0]=='string':candidate=following[1][1]
  if candidate is None:continue
  if '\\' in candidate:fail('escaped_import_specifier_requires_review')
  if candidate.startswith('.'):yield candidate
def validate_required(source,files):
 for name in REQUIRED:
  if name not in files or not (source/name).stat().st_size:fail('missing_required_file:'+name)
 if 'main' in {Path(name).parts[0] for name in files} or 'deno.jsonc' in files:fail('reserved_router_path')
def validate_imports(root,files):
 for name in files:
  # The legacy pack retained .test.tsx assets; preserve them byte-for-byte,
  # but their frontend fixture imports are not server runtime dependencies.
  if re.search(r'\.test\.(ts|mts|tsx|js|mjs)$',name):continue
  if not name.endswith(('.ts','.mts','.tsx','.js','.mjs')):continue
  text=read_regular(root/name).decode('utf-8-sig')
  for imported in local_imports(text):
   relative=imported.split('?',1)[0].split('#',1)[0]
   target=posixpath.normpath(posixpath.join(posixpath.dirname(name),relative))
   if target.startswith('../') or target=='..' or target.startswith('/'):fail('import_outside_tree:'+name)
   if target not in files:fail('missing_local_import:'+name+'->'+target)
def copy_files(source,destination,files):
 for name,digest in files.items():
  data=read_regular(source/name)
  if sha(data)!=digest:fail('copy_source_drift')
  target=destination/name;target.parent.mkdir(parents=True,exist_ok=True)
  with open(target,'xb') as stream:stream.write(data);stream.flush();os.fsync(stream.fileno())
  target.chmod(0o644)
def sync_directory(path):
 fd=os.open(path,os.O_RDONLY|getattr(os,'O_DIRECTORY',0)|getattr(os,'O_NOFOLLOW',0))
 try:os.fsync(fd)
 finally:os.close(fd)
def finalize_stage(stage):
 for directory,dirs,files in os.walk(stage,topdown=False):
  os.chmod(directory,0o755);sync_directory(directory)
def discard_unpublished(release,deploy):
 # Only a mkdtemp owned by this invocation, and only before ANY exchange call.
 if release.parent!=deploy or not release.name.startswith('.functions-release-') or release.is_symlink():fail('unsafe_stage_cleanup')
 shutil.rmtree(release);sync_directory(deploy)
def exchange_dirs(left,right):
 # No fallback to a delete/rename pair: unsupported systems must fail closed.
 libc=ctypes.CDLL(None,use_errno=True)
 call=libc.renameat2
 call.argtypes=[ctypes.c_int,ctypes.c_char_p,ctypes.c_int,ctypes.c_char_p,ctypes.c_uint];call.restype=ctypes.c_int
 if call(-100,os.fsencode(left),-100,os.fsencode(right),2)!=0:
  error=ctypes.get_errno();raise OSError(error,os.strerror(error))
@contextmanager
def build_lock(deploy):
 import fcntl
 path=deploy/'.functions-build.lock'
 fd=os.open(path,os.O_RDWR|os.O_CREAT|getattr(os,'O_NOFOLLOW',0),0o600)
 try:
  if not stat.S_ISREG(os.fstat(fd).st_mode):fail('unsafe_lock')
  try:fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
  except BlockingIOError:fail('another_build_is_running')
  yield
 finally:os.close(fd)
def receipt_write(path,data):
 fd,temporary=tempfile.mkstemp(prefix='.receipt-',dir=path.parent)
 try:
  with os.fdopen(fd,'w') as stream:json.dump(data,stream,sort_keys=True);stream.flush();os.fsync(stream.fileno())
  os.replace(temporary,path)
  sync_directory(path.parent)
 finally:
  if os.path.exists(temporary):os.unlink(temporary)
def build(root,check_only=False,source_override=None,expected_runtime_sha=None,require_unchanged=False):
 root=Path(root).absolute();deploy=root/'deploy/supabase-selfhost';regular_dir(deploy)
 source=Path(source_override).absolute() if source_override else root/'supabase/functions'
 if source_override and not check_only:fail('producer_override_only_allowed_with_check')
 router=deploy/'functions-main';target=deploy/'functions-build'
 with build_lock(deploy):
  source_identity=identity(source);router_identity=identity(router);target_identity=identity(target)
  original=inventory(target);source_files=inventory(source,True);router_files=inventory(router)
  validate_required(source,source_files)
  for name in ROUTER:
   if name not in router_files or not (router/name).stat().st_size:fail('missing_router_file:'+name)
  expected={**source_files,**{dest:router_files[name] for name,dest in ROUTER.items()}}
  if set(original)-set(expected):fail('would_remove_existing_runtime_files')
  previous_sha=manifest_sha(original)
  if expected_runtime_sha is not None and previous_sha!=expected_runtime_sha:fail('unexpected_runtime_manifest')
  if require_unchanged and expected!=original:fail('candidate_differs_in_verification_only_mode')
  validate_imports(source,source_files)
  # Router imports resolve at main/, using the candidate combined namespace.
  for name in ['index.ts','memory-pressure.ts']:
   for imported in local_imports(read_regular(router/name).decode('utf-8-sig')):
    dest=posixpath.normpath(posixpath.join('main',imported))
    if dest not in expected:fail('missing_router_import')
  if check_only:return {'status':'checked','files':len(expected),'runtime_sha':previous_sha,'candidate_sha':manifest_sha(expected)}
  release=Path(tempfile.mkdtemp(prefix='.functions-release-',dir=deploy));stage=release/'tree';stage.mkdir(mode=0o755)
  receipt=release/'receipt.json'
  data={'status':'staging','runtime_sha':previous_sha,'candidate_sha':manifest_sha(expected),'files':len(expected),'previous_tree':str(stage),'container_recreated':False}
  attempted=False
  try:
   receipt_write(receipt,data)
   copy_files(source,stage,source_files)
   for name,dest in ROUTER.items():
    content=read_regular(router/name)
    if sha(content)!=router_files[name]:fail('router_copy_drift')
    path=stage/dest;path.parent.mkdir(parents=True,exist_ok=True)
    with open(path,'xb') as stream:stream.write(content);stream.flush();os.fsync(stream.fileno())
    path.chmod(0o644)
   finalize_stage(stage);sync_directory(release);sync_directory(deploy)
   if inventory(stage)!=expected:fail('stage_manifest_differs')
   validate_imports(stage,expected)
   if identity(source)!=source_identity or inventory(source,True)!=source_files:fail('source_changed_during_build')
   if identity(router)!=router_identity or inventory(router)!=router_files:fail('router_changed_during_build')
   if identity(target)!=target_identity or inventory(target)!=original:fail('runtime_changed_during_build')
   if expected==original:
    data.update(status='unchanged',previous_tree=None)
    return {**data,'receipt':None,'note':'No tree or container was replaced.'}
   data.update(status='prepared',target_tree=str(target));receipt_write(receipt,data);sync_directory(deploy)
   attempted=True
   exchange_dirs(stage,target)
   sync_directory(deploy);sync_directory(release)
   data['status']='built';receipt_write(receipt,data)
   return {**data,'receipt':str(receipt),'note':'Changed tree needs explicit functions container recreate; no Docker action performed.'}
  except Exception as error:
   if attempted:raise BuildOutcomeUnconfirmed(receipt) from error
   raise
  finally:
   if not attempted:discard_unpublished(release,deploy)
def main():
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--check',action='store_true');parser.add_argument('--expected-runtime-sha');parser.add_argument('--require-unchanged',action='store_true')
 args=parser.parse_args()
 if args.expected_runtime_sha and not re.fullmatch('[a-f0-9]{64}',args.expected_runtime_sha):fail('invalid_expected_sha')
 root=Path(__file__).absolute().parent.parent
 result=build(root,args.check,os.environ.get('PRODUCER'),args.expected_runtime_sha,args.require_unchanged);print(json.dumps(result,sort_keys=True))
if __name__=='__main__':
 try:main()
 except BuildOutcomeUnconfirmed as error:
  print(json.dumps({'status':'exchange_outcome_unconfirmed','receipt':error.receipt,'action':'Do not rerun or delete either tree. Compare both manifests against the prepared receipt.'}),file=sys.stderr);sys.exit(2)
 except Exception as error:
  # No environment, code contents or secrets in diagnostics.
  reason=str(error) if isinstance(error,RuntimeError) else type(error).__name__
  print('FUNCTIONS_BUILD_REFUSED: '+reason,file=sys.stderr);sys.exit(1)
