# SPDX-License-Identifier: AGPL-3.0-only
# Author/Maintainer: Ace6Rings (AI-assisted development)
import pathlib,tempfile,unittest
import provision as p
class ProvisionTests(unittest.TestCase):
 def test_exact_skills_nonoverwrite_and_caller_disabled(self):
  doc=p.read_manifest()
  with tempfile.TemporaryDirectory() as folder:
   root=pathlib.Path(folder).resolve()/'profile'
   actual=p.provision(root,source=p.SOURCE,doc=doc,acl=lambda _:None,confirm=True)
   self.assertEqual(actual,root)
   self.assertEqual((root/'qwenpool-portable-layout.json').read_bytes(),p.MARKER)
   self.assertTrue((root/'opencode'/'skills'/'qwenpool-orchestrator'/'SKILL.md').is_file())
   self.assertTrue((root/'workspace'/'scripts'/'qwenpool-daily'/'qwenpool-leaf.cjs').is_file())
   self.assertFalse(any((root/'provider-home').iterdir()))
   self.assertFalse(doc['autoEnableCaller'])
   with self.assertRaises(ValueError):p.provision(root,source=p.SOURCE,doc=doc,acl=lambda _:None,confirm=True)
 def test_wrong_manifest_asset_prevents_creation(self):
  doc=p.read_manifest();doc['rows'][0]['sha256']='0'*64
  with tempfile.TemporaryDirectory() as folder:
   root=pathlib.Path(folder).resolve()/'profile'
   with self.assertRaises(ValueError):p.provision(root,source=p.SOURCE,doc=doc,acl=lambda _:None,confirm=True)
   self.assertFalse(root.exists())
 def test_no_consent_or_existing_no_changes(self):
  with tempfile.TemporaryDirectory() as folder:
   root=pathlib.Path(folder).resolve()/'profile'
   with self.assertRaises(ValueError):p.provision(root,source=p.SOURCE,doc=p.read_manifest(),acl=lambda _:None,confirm=False)
   self.assertFalse(root.exists())
   root.mkdir();sentinel=root/'settings';sentinel.write_bytes(b'unchanged')
   with self.assertRaises(ValueError):p.provision(root,source=p.SOURCE,doc=p.read_manifest(),acl=lambda _:None,confirm=True)
   self.assertEqual(sentinel.read_bytes(),b'unchanged')
if __name__=='__main__':unittest.main()
