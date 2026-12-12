import importlib.util,json,os,subprocess,sys,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
class PortabilityTests(unittest.TestCase):
 def test_separation_acceptance_uses_each_packaged_python_layout(self):
  from unittest.mock import patch
  spec=importlib.util.spec_from_file_location('verify_separation',ROOT/'scripts/verify-separation.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  runtime=Path('SongStep resources')/'separation-runtime'
  for platform,relative in [('win32','python/python.exe'),('darwin','python/bin/python3.11')]:
   with self.subTest(platform=platform),patch.object(module.sys,'platform',platform):
    self.assertEqual(module.runtime_python(runtime),runtime/relative)

 def test_fresh_model_setup_creates_destination_before_download(self):
  from unittest.mock import patch
  import urllib.request,hashlib
  spec=importlib.util.spec_from_file_location('prepare_models',ROOT/'scripts/prepare-models.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  with tempfile.TemporaryDirectory() as folder:
   old=os.getcwd();os.chdir(folder)
   def download(url,path):
    Path(path).write_bytes(b'model')
    raise RuntimeError('download reached')
   try:
    with patch.object(urllib.request,'urlretrieve',download):
     with self.assertRaisesRegex(RuntimeError,'download reached'):module.beat()
   finally:os.chdir(old)
 def test_bundle_rejects_missing_or_corrupt_required_model(self):
  spec=importlib.util.spec_from_file_location('runtime_bundle',ROOT/'scripts/runtime_bundle.py');bundle=importlib.util.module_from_spec(spec);spec.loader.exec_module(bundle)
  from unittest.mock import patch
  import hashlib
  with tempfile.TemporaryDirectory() as folder:
   root=Path(folder);models=root/'.tools/beat-models';models.mkdir(parents=True);(models/'small0.ckpt').write_bytes(b'bad')
   with patch.object(bundle,'BEAT_HASHES',{'small0':hashlib.sha256(b'good').hexdigest()}):
    with self.assertRaisesRegex(RuntimeError,'model|模型'):bundle.validate_models(root)
 def test_alignment_input_and_errors_work_with_non_utf8_system_locale(self):
  with tempfile.TemporaryDirectory() as folder:
   p=Path(folder)/'request.json';p.write_text(json.dumps({'source':'中文歌曲.wav','engine':'invalid'},ensure_ascii=False),encoding='utf-8')
   env=dict(os.environ,LC_ALL='C',PYTHONUTF8='0',PYTHONCOERCECLOCALE='0',PYTHONIOENCODING='utf-8')
   result=subprocess.run([sys.executable,str(ROOT/'analysis/align_worker.py'),'--input',str(p),'--weights',folder,'--cache',folder],env=env,capture_output=True)
   error=result.stderr.decode('utf-8');self.assertNotIn('UnicodeDecodeError',error);self.assertNotIn('ascii',error);self.assertNotEqual(result.returncode,0)
 def test_separation_monitor_exits_when_parent_is_already_gone(self):
  code="import sys,time;sys.path.insert(0,"+repr(str(ROOT/'analysis'))+");from parent_guard import watch_parent;watch_parent(2147483647);time.sleep(10)"
  result=subprocess.run([sys.executable,'-c',code],capture_output=True,timeout=3)
  self.assertEqual(result.returncode,130,result.stderr)
 def test_windows_package_copies_base_python_and_independent_sites(self):
  spec=importlib.util.spec_from_file_location('runtime_bundle',ROOT/'scripts/runtime_bundle.py');bundle=importlib.util.module_from_spec(spec);spec.loader.exec_module(bundle)
  with tempfile.TemporaryDirectory() as folder:
   root=Path(folder);source=root/'source';app=root/'app';base=root/'portable';base.mkdir();(base/'python.exe').write_bytes(b'base');(base/'python311.dll').write_bytes(b'dll');(base/'Lib').mkdir();(base/'Lib/os.py').write_text('#stdlib')
   for env in ['beat','align','separate']:
    site=source/f'.tools/{env}-python/Lib/site-packages';site.mkdir(parents=True);(site/f'{env}.py').write_text(env)
   analysis=source/'analysis';analysis.mkdir()
   for name in bundle.ASSETS:(analysis/name).parent.mkdir(parents=True,exist_ok=True);(analysis/name).write_text('asset')
   for name in ['beat-models','align-models','nltk-data/tokenizers/punkt_tab']:
    path=source/'.tools'/name;path.mkdir(parents=True);(path/'data').write_bytes(b'model')
   (analysis/'separation-configs').mkdir();(analysis/'separation-configs/config.yaml').write_text('config')
   from unittest.mock import patch
   with patch.object(bundle,'validate_models'):bundle.assemble(source,app,'windows',base)
   resources=app/'resources';self.assertEqual((resources/'beat-runtime/python/python.exe').read_bytes(),b'base')
   self.assertTrue((resources/'beat-runtime/site-packages/align.py').is_file());self.assertFalse((resources/'beat-runtime/site-packages/separate.py').exists())
   self.assertTrue((resources/'separation-runtime/site-packages/separate.py').is_file());self.assertTrue((resources/'beat-runtime/alignment-models/data').is_file())
   self.assertFalse((resources/'beat-runtime/python/pyvenv.cfg').exists())
   (source/'.tools/align-models/data').unlink();(source/'.tools/align-models').rmdir()
   with patch.object(bundle,'validate_models'):
    with self.assertRaises((FileNotFoundError,RuntimeError)):bundle.assemble(source,root/'incomplete','windows',base)
