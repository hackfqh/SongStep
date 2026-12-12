import importlib.util
from pathlib import Path
import tempfile
import unittest

spec=importlib.util.spec_from_file_location('align_worker',Path(__file__).parents[2]/'analysis/align_worker.py')
worker=importlib.util.module_from_spec(spec);spec.loader.exec_module(worker)

class AlignmentTests(unittest.TestCase):
 def test_actual_groups_preserve_original_and_never_invent_character_times(self):
  line={'start':1.,'end':4.,'text':'你好 world！'}
  units=[{'text':'你好','start':1.1,'end':1.5,'score':.9},{'text':' world！','start':2.,'end':3.,'score':.8}]
  result=worker.normalize(line,units,'multilingual')
  self.assertEqual([u['text'] for u in result['words']],['你好 ','world！'])
  self.assertEqual(result['words'][0]['start'],1.1)
  self.assertEqual(result['alignment']['status'],'ready')
 def test_missing_zero_nonmonotonic_or_outside_times_fall_back(self):
  line={'start':1.,'end':4.,'text':'甲乙'}
  for units in [[],[{'text':'甲乙','start':2,'end':2,'score':.8}],
                [{'text':'甲','start':2,'end':3,'score':.8}],
                [{'text':'甲','start':2,'end':3,'score':.8},{'text':'乙','start':1,'end':2,'score':.8}],
                [{'text':'甲乙','start':0,'end':.5,'score':.8}]]:
   r=worker.normalize(line,units,'chinese');self.assertEqual(r['alignment']['status'],'fallback');self.assertIsNone(r['words'])
 def test_unsupported_english_and_non_sung_labels_do_not_get_fake_times(self):
  self.assertTrue(worker.is_label('Verse 1（鱼头Killa4nia）'))
  self.assertTrue(worker.is_label('Verse1（鱼头Killa4nia）'))
  self.assertTrue(worker.is_label('鱼头：'))
  self.assertFalse(worker.is_label('我在路上继续走'))
  with self.assertRaises(ValueError):worker.validate_input({'source':'x','offset':0,'duration':10,'engine':'wrong','lines':[]})
 def test_source_offset_is_applied_once_in_audio_crop_coordinates(self):
  line={'start':2,'end':4,'text':'你好'}
  self.assertEqual(worker.crop_range(line,.25,100,20),(2.25,4.25))
  self.assertEqual(worker.crop_range(line,-.25,100,20),(1.75,3.75))
 def test_corrupt_cache_and_wrong_request_are_not_accepted(self):
  with tempfile.TemporaryDirectory() as d:
   path=Path(d)/'cache.json';path.write_text('{bad')
   self.assertIsNone(worker.read_cache(path,'x'))
   path.write_text('{"key":"different","results":[]}')
   self.assertIsNone(worker.read_cache(path,'x'))

if __name__=='__main__':unittest.main()

class CacheGuardTests(unittest.TestCase):
 def test_cache_corruption_is_a_miss_not_an_exception(self):
  line={'index':0,'start':1.,'end':3.,'text':'甲'}
  for rows in [[None],[{'index':0,'alignment':None}], [{'index':0,'alignment':{'engine':'chinese','status':'ready','reason':'x'},'words':[None]}]]:
   self.assertFalse(worker.validate_cached({'results':rows},[line]))
 def test_cached_words_cannot_be_outside_or_preconfirmed(self):
  line={'index':0,'start':1.,'end':3.,'text':'甲'}
  def result(start,confirmed):return {'results':[{'index':0,'alignment':{'engine':'chinese','status':'ready','reason':'x'},'words':[{'text':'甲','start':start,'end':2.,'score':.8,'confirmed':confirmed}]}]}
  self.assertFalse(worker.validate_cached(result(.99,False),[line]))
  self.assertFalse(worker.validate_cached(result(1.1,True),[line]))
  self.assertTrue(worker.validate_cached(result(1.1,False),[line]))
 def test_missing_local_sentence_data_fails_before_library_can_download(self):
  with tempfile.TemporaryDirectory() as d:
   with self.assertRaisesRegex(ValueError,'分句数据'):
    worker.check_nltk(Path(d),{'english/abbrev_types.txt':'a'*64})
