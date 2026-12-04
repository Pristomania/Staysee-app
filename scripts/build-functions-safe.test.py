"""Linux fixtures only; never reads production source or credentials."""
import importlib.util,json,os,shutil,subprocess,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('safe_build',Path(__file__).with_name('build-functions-safe.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class BuildTests(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory(prefix='staysee-build-fixture-');self.root=Path(self.temp.name)
  self.source=self.root/'supabase/functions';self.deploy=self.root/'deploy/supabase-selfhost';self.target=self.deploy/'functions-build';self.router=self.deploy/'functions-main'
  for directory in [self.source,self.target,self.router,self.root/'scripts']:directory.mkdir(parents=True,exist_ok=True)
  for name in m.REQUIRED:self.write(self.source/name,'export const fixture = 1;\n')
  for name in ['index.ts','memory-pressure.ts','deno.jsonc']:self.write(self.router/name,'{}' if name.endswith('jsonc') else 'export {};\n')
  shutil.copytree(self.source,self.target,dirs_exist_ok=True)
  for a,b in [('index.ts','main/index.ts'),('memory-pressure.ts','main/memory-pressure.ts'),('deno.jsonc','deno.jsonc')]:self.write(self.target/b,(self.router/a).read_text())
  self.before=self.snapshot()
 def tearDown(self):self.temp.cleanup()
 def write(self,path,text):path.parent.mkdir(parents=True,exist_ok=True);path.write_text(text)
 def snapshot(self):return {p.relative_to(self.target).as_posix():p.read_bytes() for p in self.target.rglob('*') if p.is_file()}
 def expect_unchanged_failure(self):
  with self.assertRaises((RuntimeError,OSError)):m.build(self.root)
  self.assertEqual(self.snapshot(),self.before)
 def test_removing_one_payment_file_refuses_before_mutation(self):
  (self.source/'robokassa-live-create/index.ts').unlink();self.expect_unchanged_failure()
 def test_missing_local_import_refuses_before_mutation(self):
  self.write(self.source/'extra/index.ts',"import '../missing.ts';\n");self.expect_unchanged_failure()
 def test_cannot_silently_remove_unlisted_existing_runtime_file(self):
  self.write(self.target/'extra-live/data.json','preserve');self.before=self.snapshot();self.expect_unchanged_failure()
 @unittest.skipIf(os.name=='nt','Linux symlink fixture')
 def test_rejects_source_symlink(self):
  (self.source/'outside.ts').symlink_to('/etc/passwd');self.expect_unchanged_failure()
 @unittest.skipIf(os.name=='nt','Linux exchange')
 def test_changed_build_atomically_keeps_old_tree_for_rollback(self):
  self.write(self.source/'robokassa-live-create/index.ts','export const fixture = 2;\n')
  result=m.build(self.root)
  self.assertEqual(result['status'],'built');self.assertEqual((self.target/'robokassa-live-create/index.ts').read_text(),'export const fixture = 2;\n')
  old=Path(result['previous_tree']);self.assertEqual({p.relative_to(old).as_posix():p.read_bytes() for p in old.rglob('*') if p.is_file()},self.before)
  self.assertTrue(Path(result['receipt']).is_file())
 def test_unchanged_build_keeps_target_inode(self):
  inode=self.target.stat().st_ino;self.assertEqual(m.build(self.root)['status'],'unchanged');self.assertEqual(inode,self.target.stat().st_ino)
  self.assertEqual(list(self.deploy.glob('.functions-release-*')),[])
 def test_require_unchanged_refuses_a_different_candidate(self):
  self.write(self.source/'robokassa-live-create/index.ts','export const fixture=99;')
  with self.assertRaises(RuntimeError):m.build(self.root,require_unchanged=True)
  self.assertEqual(self.snapshot(),self.before)
 def test_walk_error_aborts_instead_of_skipping_a_subtree(self):
  def denied(*args,**kwargs):
   handler=kwargs.get('onerror')
   if handler:handler(PermissionError('fixture traversal failure'))
   return iter([])
  with patch.object(m.os,'walk',side_effect=denied):
   with self.assertRaises(OSError):m.inventory(self.target)
 def test_comments_between_import_tokens_do_not_hide_missing_dependency(self):
  self.write(self.source/'extra/index.ts',"import /* comment */ './missing.ts';\n")
  self.expect_unchanged_failure()
 def test_commented_imports_and_prompt_strings_are_not_dependencies(self):
  self.write(self.source/'extra/index.ts',"// import './missing.ts';\nconst x = \"from './missing.ts'\";\nexport {};\n")
  self.assertEqual(m.build(self.root)['status'],'built')
 @unittest.skipIf(os.name=='nt','Linux umask')
 def test_private_umask_does_not_make_worker_directories_unreadable(self):
  self.write(self.source/'extra/deep/index.ts','export {};\n')
  previous=os.umask(0o077)
  try:m.build(self.root)
  finally:os.umask(previous)
  for directory in [self.target,self.target/'extra',self.target/'extra/deep',self.target/'main']:
   self.assertEqual(directory.stat().st_mode&0o777,0o755)
 @unittest.skipIf(os.name=='nt','Linux exchange')
 def test_receipt_failure_after_exchange_reports_changed_not_refused(self):
  self.write(self.source/'robokassa-live-create/index.ts','export const fixture=99;')
  real=m.receipt_write
  def fail_after(path,data):
   if data['status']=='built':raise OSError('fixture full disk')
   return real(path,data)
  with patch.object(m,'receipt_write',side_effect=fail_after):
   with self.assertRaises(m.BuildOutcomeUnconfirmed) as caught:m.build(self.root)
  self.assertEqual((self.target/'robokassa-live-create/index.ts').read_text(),'export const fixture=99;')
  receipt=Path(caught.exception.receipt);self.assertEqual(json.loads(receipt.read_text())['status'],'prepared')
  self.assertTrue((receipt.parent/'tree/robokassa-live-create/index.ts').is_file())
 def test_directory_sync_failure_before_exchange_leaves_old_tree(self):
  with patch.object(m,'sync_directory',side_effect=OSError('fixture sync error')):self.expect_unchanged_failure()
 @unittest.skipIf(os.name=='nt','Linux fixture FIFO')
 def test_special_file_is_rejected_without_opening_it(self):
  os.mkfifo(self.source/'blocked.pipe');self.expect_unchanged_failure()
 def test_producer_override_cannot_change_what_a_real_build_copies(self):
  with self.assertRaises(RuntimeError):m.build(self.root,source_override=self.source)
  self.assertEqual(self.snapshot(),self.before)
 def test_check_does_not_create_release_or_change_runtime(self):
  self.assertEqual(m.build(self.root,True)['status'],'checked');self.assertEqual(self.snapshot(),self.before)
  self.assertEqual(list(self.deploy.glob('.functions-release-*')),[])
 @unittest.skipIf(os.name=='nt','Linux flock')
 def test_parallel_build_fails_without_mutation(self):
  import fcntl
  with open(self.deploy/'.functions-build.lock','a') as lock:
   fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB);self.expect_unchanged_failure()
 def test_copy_failure_leaves_old_tree(self):
  with patch.object(m,'copy_files',side_effect=OSError('fixture copy failure')):self.expect_unchanged_failure()
  self.assertEqual(list(self.deploy.glob('.functions-release-*')),[])
 def test_source_drift_during_copy_leaves_old_tree(self):
  real=m.copy_files
  def drift(*a):
   real(*a);self.write(self.source/'robokassa-live-create/index.ts','changed concurrently')
  with patch.object(m,'copy_files',side_effect=drift):self.expect_unchanged_failure()
 def test_router_drift_during_copy_leaves_old_tree(self):
  real=m.copy_files
  def drift(*a):real(*a);self.write(self.router/'index.ts','changed concurrently')
  with patch.object(m,'copy_files',side_effect=drift):self.expect_unchanged_failure()
 def test_runtime_drift_during_copy_is_not_overwritten(self):
  real=m.copy_files
  def drift(*a):
   real(*a);self.write(self.target/'manual-fix.ts','keep manual fix')
  with patch.object(m,'copy_files',side_effect=drift):
   with self.assertRaises(RuntimeError):m.build(self.root)
  self.assertEqual((self.target/'manual-fix.ts').read_text(),'keep manual fix')
 def test_unsupported_atomic_exchange_leaves_old_tree(self):
  self.write(self.source/'robokassa-live-create/index.ts','export const fixture = 2;\n')
  with patch.object(m,'exchange_dirs',side_effect=OSError('unsupported')):self.expect_unchanged_failure()
 def test_stage_corruption_refuses_before_swap(self):
  real=m.copy_files
  def corrupt(source,dest,files):
   real(source,dest,files)
   if 'robokassa-live-create/index.ts' in files:self.write(dest/'robokassa-live-create/index.ts','corrupt')
  with patch.object(m,'copy_files',side_effect=corrupt):self.expect_unchanged_failure()
 def test_test_and_readme_files_are_not_deployed(self):
  self.write(self.source/'fixture.test.ts','not runtime');self.write(self.source/'README.md','notes')
  self.assertEqual(m.build(self.root)['status'],'unchanged');self.assertEqual(self.snapshot(),self.before)
 def test_legacy_tsx_test_asset_is_preserved_but_not_treated_as_runtime_import(self):
  name='_shared/legacy.cases.test.tsx';content="import '../../../src/non-server-fixture.ts';\n"
  self.write(self.source/name,content);self.write(self.target/name,content)
  self.assertEqual(m.build(self.root)['status'],'unchanged')
 @unittest.skipIf(os.name=='nt','Linux shell wrapper')
 def test_both_entrypoints_use_same_checked_builder(self):
  scripts=Path(__file__).parent
  shutil.copyfile(scripts/'build-functions-safe.py',self.root/'scripts/build-functions-safe.py')
  shutil.copyfile(scripts/'build-functions-checked.sh',self.root/'scripts/build-functions-checked.sh')
  shutil.copyfile(scripts/'prepare-functions-safe.mjs',self.deploy/'prepare-functions.mjs')
  for args in [['sh',str(self.root/'scripts/build-functions-checked.sh'),'--check'],['node',str(self.deploy/'prepare-functions.mjs'),'--check']]:
   result=subprocess.run(args,capture_output=True,text=True);self.assertEqual(result.returncode,0,result.stderr);self.assertEqual(json.loads(result.stdout)['status'],'checked')
  (self.source/'robokassa-live-create/index.ts').unlink()
  for args in [['sh',str(self.root/'scripts/build-functions-checked.sh')],['node',str(self.deploy/'prepare-functions.mjs')]]:
   self.assertNotEqual(subprocess.run(args,capture_output=True,text=True).returncode,0);self.assertEqual(self.snapshot(),self.before)
 def installer_fixture(self):
  import hashlib
  location=Path(__file__).with_name('functions-build-safety-install.py')
  spec=importlib.util.spec_from_file_location('fixture_installer',location);installer=importlib.util.module_from_spec(spec);spec.loader.exec_module(installer)
  installer.BASE=self.root;(self.root/'dump').mkdir(exist_ok=True)
  for relative in installer.OLD:self.write(self.root/relative,'legacy fixture tool\n')
  installer.OLD={name:hashlib.sha256((self.root/name).read_bytes()).hexdigest() for name in installer.OLD}
  installer.RUNTIME_SHA=m.manifest_sha(m.inventory(self.target))
  source=Path(__file__).parent
  files={installer.CORE:(source/'build-functions-safe.py').read_text(),'scripts/build-functions-checked.sh':(source/'build-functions-checked.sh').read_text(),'deploy/supabase-selfhost/prepare-functions.mjs':(source/'prepare-functions-safe.mjs').read_text()}
  installer.env_snapshot=lambda:'fixture-env-digest';installer.container_ids=lambda:'fixture-container-ids'
  self.write(self.deploy/'docker-compose.yml','fixture compose, no secrets\n')
  return installer,files
 @unittest.skipIf(os.name=='nt','Linux fixture installer')
 def test_installer_preserves_runtime_and_only_replaces_builder_tools(self):
  installer,files=self.installer_fixture();installer.install(files)
  for relative,content in files.items():self.assertEqual((self.root/relative).read_text(),content)
  self.assertEqual(self.snapshot(),self.before)
  backup=list((self.root/'dump').glob('functions-build-safety-*'));self.assertEqual(len(backup),1)
  self.assertEqual((backup[0]/'deploy/supabase-selfhost/prepare-functions.mjs').read_text(),'legacy fixture tool\n')
 @unittest.skipIf(os.name=='nt','Linux fixture installer')
 def test_installer_rejects_tool_drift_before_any_installation(self):
  installer,files=self.installer_fixture();self.write(self.deploy/'prepare-functions.mjs','concurrent tool fix')
  with self.assertRaises(RuntimeError):installer.install(files)
  self.assertFalse((self.root/installer.CORE).exists());self.assertEqual(self.snapshot(),self.before)
 @unittest.skipIf(os.name=='nt','Linux fixture installer')
 def test_installer_rejects_unexpected_payload_path(self):
  installer,files=self.installer_fixture();files['../outside']='bad'
  with self.assertRaises(RuntimeError):installer.install(files)
  self.assertFalse((self.root/installer.CORE).exists());self.assertEqual(self.snapshot(),self.before)
 @unittest.skipIf(os.name=='nt','Linux fixture installer')
 def test_installer_rejects_candidate_different_from_runtime(self):
  installer,files=self.installer_fixture();self.write(self.source/'robokassa-live-create/index.ts','export const changed=1;')
  with self.assertRaises(RuntimeError):installer.install(files)
  self.assertFalse((self.root/installer.CORE).exists());self.assertEqual(self.snapshot(),self.before)
 @unittest.skipIf(os.name=='nt','Linux symlink')
 def test_installer_rejects_symlink_dump(self):
  installer,files=self.installer_fixture();(self.root/'dump').rmdir();outside=self.root/'outside';outside.mkdir();(self.root/'dump').symlink_to(outside,target_is_directory=True)
  with self.assertRaises(RuntimeError):installer.install(files)
  self.assertEqual(list(outside.iterdir()),[]);self.assertFalse((self.root/installer.CORE).exists())
 @unittest.skipIf(os.name=='nt','Linux process fixture')
 def test_installer_refuses_a_running_legacy_build_job(self):
  installer,files=self.installer_fixture()
  process=subprocess.Popen(['prepare-functions.mjs','30'],executable='/bin/sleep')
  try:
   with self.assertRaises(RuntimeError):installer.install(files)
   self.assertFalse((self.root/installer.CORE).exists())
  finally:process.kill();process.wait()
if __name__=='__main__':unittest.main(verbosity=2)
