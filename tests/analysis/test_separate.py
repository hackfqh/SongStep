import importlib.util
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('separate_worker', Path(__file__).parents[2] / 'analysis/separate_worker.py')
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

class SeparationTests(unittest.TestCase):
    def test_network_disconnect_retries_same_source_and_resumes_verified_bytes(self):
        from urllib.error import URLError
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);source=root/'upstream';source.write_bytes(b'weights')
            info={'label':'test','files':{'model.ckpt':{'size':7,'sha256':hashlib.sha256(b'weights').hexdigest(),'urls':[source.as_uri()]}}}
            real_open=worker.urlopen;calls=[]
            def unstable(request,**kwargs):
                calls.append(request.full_url)
                if len(calls)==1: raise URLError('TLS disconnected')
                return real_open(request,**kwargs)
            with patch.object(worker,'urlopen',side_effect=unstable),patch.object(worker.time,'sleep'):
                worker.ensure_models(info,root/'weights',lambda *args:None)
            self.assertEqual(calls,[source.as_uri()]*2)
            self.assertEqual((root/'weights/model.ckpt').read_bytes(),b'weights')

    def test_bundled_config_bytes_match_manifest_on_this_checkout(self):
        for engine in ('melband','bsroformer'):
            info=worker.model_info(engine)
            record=info['files'][info['config']]
            self.assertTrue(worker.file_matches(worker.HERE/'separation-configs'/info['config'],record['size'],record['sha256']),engine)
    def test_atomic_json_retries_transient_windows_lock(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'status.json';path.write_text('{"old":true}')
            replace=worker.os.replace
            calls=[]
            def locked_once(source,target):
                calls.append(1)
                if len(calls)==1: raise PermissionError('reader holds destination')
                return replace(source,target)
            with patch.object(worker.os,'replace',side_effect=locked_once),patch.object(worker.time,'sleep'):
                worker.atomic_json(path,{'phase':'downloading'})
            self.assertEqual(json.loads(path.read_text()),{'phase':'downloading'})
            self.assertEqual(len(calls),2)
            self.assertFalse(path.with_suffix('.tmp').exists())

    def test_locked_status_does_not_interrupt_download_or_try_mirror(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);source=root/'upstream';source.write_bytes(b'weights')
            info={'label':'test','files':{'model.ckpt':{'size':7,'sha256':hashlib.sha256(b'weights').hexdigest(),'urls':[source.as_uri(),'https://invalid.example/model']}}}
            with patch.object(worker,'atomic_json',side_effect=PermissionError('locked')),patch.object(worker,'urlopen',wraps=worker.urlopen) as opened:
                worker.ensure_models(info,root/'weights',worker.status_writer(root/'status.json'))
            self.assertEqual(opened.call_count,1)
            self.assertEqual((root/'weights/model.ckpt').read_bytes(),b'weights')

    def test_local_disk_error_is_not_misreported_as_network_failure(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);source=root/'upstream';source.write_bytes(b'weights')
            info={'label':'test','files':{'model.ckpt':{'size':7,'sha256':hashlib.sha256(b'weights').hexdigest(),'urls':[source.as_uri()]}}}
            with self.assertRaises(PermissionError):
                worker.ensure_models(info,root/'weights',lambda *args: (_ for _ in ()).throw(PermissionError('local status')))

    def test_corrupt_weights_are_not_accepted_as_downloaded(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder) / 'weight'
            p.write_bytes(b'abc')
            self.assertTrue(worker.file_matches(p, 3, hashlib.sha256(b'abc').hexdigest()))
            self.assertFalse(worker.file_matches(p, 3, hashlib.sha256(b'abd').hexdigest()))
            self.assertFalse(worker.file_matches(p, 4, hashlib.sha256(b'abc').hexdigest()))

    def test_cache_validates_both_output_contents_not_just_manifest(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder)
            for name in ('backing.wav', 'vocal.wav'): (p / name).write_bytes(b'audio')
            files = {name: {'size': 5, 'sha256': hashlib.sha256(b'audio').hexdigest()} for name in ('backing.wav', 'vocal.wav')}
            (p / 'result.json').write_text(json.dumps({'key': 'abc', 'files': files}))
            self.assertIsNotNone(worker.read_result(p, 'abc'))
            (p / 'vocal.wav').write_bytes(b'error')
            self.assertIsNone(worker.read_result(p, 'abc'))
            self.assertIsNone(worker.read_result(p, 'different'))

    def test_failed_publication_preserves_old_outputs_and_cleans_stage(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            old = root / 'result'; old.mkdir(); (old / 'old').write_text('kept')
            def fail(stage):
                (stage / 'half').write_text('unfinished')
                raise ValueError('failed')
            with self.assertRaisesRegex(ValueError, 'failed'):
                worker.publish(root / 'stage', old, fail)
            self.assertEqual((old / 'old').read_text(), 'kept')
            self.assertFalse((root / 'stage').exists())

    def test_common_gain_preserves_ratio_and_rejects_nonfinite(self):
        self.assertAlmostEqual(worker.output_gain([1.2, .5]), .98 / 1.2)
        self.assertEqual(worker.output_gain([.2, .8]), 1.)
        for peaks in ([float('nan')], [float('inf')], [-1], []):
            with self.assertRaises(ValueError): worker.output_gain(peaks)

    def test_unknown_model_is_rejected_before_any_download(self):
        with self.assertRaises(ValueError): worker.model_info('unknown')
    def test_resampled_frame_count_rounds_up_for_partial_last_frame(self):
        self.assertEqual(worker.output_frames(48001,48000,44100),44101)
        self.assertEqual(worker.output_frames(48007,48000,44100),44107)
        self.assertEqual(worker.output_frames(192000,16000,44100),529200)

    def test_download_replaces_corrupt_file_then_works_without_source(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder); source=root/'upstream'; source.write_bytes(b'correct weights')
            weights=root/'weights';weights.mkdir();(weights/'model.ckpt').write_bytes(b'broken')
            info={'label':'test','files':{'model.ckpt':{'size':15,'sha256':hashlib.sha256(b'correct weights').hexdigest(),'urls':[source.as_uri()]}}}
            phases=[]
            worker.ensure_models(info,weights,lambda phase,*args:phases.append(phase))
            self.assertEqual((weights/'model.ckpt').read_bytes(),b'correct weights')
            source.unlink()
            worker.ensure_models(info,weights,lambda *args:self.fail('valid weights must not download'))
            self.assertIn('downloading',phases)
            self.assertFalse((weights/'model.ckpt.download').exists())


class DestinationTests(unittest.TestCase):
    def test_missing_destination_is_not_recreated_after_native_preflight(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);source=root/'original.wav';source.write_bytes(b'input')
            destination=root/'disconnected-volume'
            request={'source':str(source),'engine':'melband','outputRoot':str(destination),'status':str(root/'status.json'),'weights':str(root/'weights')}
            with patch.object(worker,'ensure_models',side_effect=RuntimeError('must stop before loading')):
                with self.assertRaises(OSError):worker.run(request)
            self.assertFalse(destination.exists())

    def test_publish_does_not_recreate_a_volume_removed_during_inference(self):
        with tempfile.TemporaryDirectory() as folder:
            destination=Path(folder)/'removed-volume'
            def build(stage):
                (stage/'backing.wav').write_bytes(b'audio')
                return {'done':True}
            with self.assertRaises(OSError):worker.publish(destination/'.rap-stage-job',destination/'result',build)
            self.assertFalse(destination.exists())
