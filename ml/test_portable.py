"""Small unit tests for the inference installer. No network, model or training records needed."""
import hashlib
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch
import portable as p


class PackageTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.archive = self.folder/"bundle.zip"
        self.install = self.folder/"adapters"
        self.data = {name: b"fixture for "+name.encode() for name, _, _ in p.RELEASE.values()}
        release = {k:(n,c,hashlib.sha256(self.data[n]).hexdigest()) for k,(n,c,_) in p.RELEASE.items()}
        original = p.expected_files

        def fixture_specs():
            fixed, specs = original()
            for name, data in self.data.items():
                key = name + "/" + p.WEIGHT
                specs[key] = (len(data), specs[key][1])
            return fixed,specs

        self.enterContext(patch.object(p,"RELEASE",release))
        self.enterContext(patch.object(p,"expected_files",fixture_specs))
        self.files = p.expected_files()[0]
        for name,data in self.data.items():
            self.files[name+"/"+p.WEIGHT] = data

    def save(self):
        with zipfile.ZipFile(self.archive,"w") as archive:
            for key,data in self.files.items():
                archive.writestr(key,data)

    def test_clean_and_repeat(self):
        self.save()
        expected = p.install_adapters(self.archive,self.install)
        self.assertEqual(set(expected),set(p.RELEASE))
        self.assertEqual(expected,p.install_adapters(self.archive,self.install))
        self.assertEqual(sum(m["pairs"] for _,m in expected.values()),14000)
        for root, _ in expected.values():
            config=json.loads((root/p.CONFIG).read_text())
            self.assertEqual(config["base_model_name_or_path"],"Qwen/Qwen3-0.6B")

    def test_missing_adapter(self):
        del self.files["aven-life/"+p.WEIGHT]
        self.save()
        with self.assertRaises(ValueError):
            p.install_adapters(self.archive,self.install)
        self.assertFalse(self.install.exists())

    def test_swapped_weights(self):
        a,b="aven-life/"+p.WEIGHT,"aven-finance/"+p.WEIGHT
        self.files[a],self.files[b] = self.files[b],self.files[a]
        self.save()
        with self.assertRaises(ValueError):
            p.read_archive(self.archive)

    def test_unsafe_member(self):
        self.files["../outside"] = b"unexpected"
        self.save()
        with self.assertRaises(ValueError):
            p.install_adapters(self.archive,self.install)
        self.assertFalse((self.folder/"outside").exists())

    def test_config_tamper(self):
        key = "aven-general/"+p.CONFIG
        self.files[key] = self.files[key].replace(b"0.05",b"0.99")
        self.save()
        with self.assertRaises(ValueError):
            p.read_archive(self.archive)

    def test_modified_install_does_not_get_overwritten(self):
        self.save()
        p.install_adapters(self.archive,self.install)
        target=self.install/"aven-finance"/p.WEIGHT
        target.write_bytes(b"changed")
        with self.assertRaises(ValueError):
            p.install_adapters(self.archive,self.install)
        self.assertEqual(target.read_bytes(),b"changed")

    def test_extra_file_rejected(self):
        self.save()
        p.install_adapters(self.archive,self.install)
        (self.install/"aven-general"/"adapter_model.bin").write_bytes(b"untrusted")
        with self.assertRaises(ValueError):
            p.resolve(self.install)

    def test_base_offline_and_reuse(self):
        source=self.folder/"local"
        destination=self.folder/"target"
        source.mkdir()
        (source/"config.json").write_bytes(b"Q")
        with patch.object(p,"BASE_FILES",{"config.json":(1,hashlib.sha256(b"Q").hexdigest())}), \
             patch.object(p,"download",side_effect=AssertionError("unexpected network")):
            with self.assertRaises(ValueError):
                p.ensure_base(None,True,destination)
            p.ensure_base(source,True,destination)
            p.ensure_base(None,True,destination)
            (destination/"config.json").write_bytes(b"X")
            with self.assertRaises(ValueError):
                p.ensure_base(source,False,destination)
            self.assertEqual((destination/"config.json").read_bytes(),b"X")

    def test_local_base_pointer_checks_content_and_stays_private(self):
        source=self.folder/"verified"
        source.mkdir()
        (source/"config.json").write_bytes(b"Q")
        with patch.object(p,"HOME",self.folder/"home"), \
             patch.object(p,"BASE_FILES",{"config.json":(1,hashlib.sha256(b"Q").hexdigest())}):
            p.reuse_base(source)
            self.assertEqual(p.runtime_base(),source.resolve())
            p.verify_base()
            (source/"config.json").write_bytes(b"wrong")
            with self.assertRaises(ValueError):
                p.verify_base()
            with self.assertRaises(ValueError):
                p.reuse_base(self.folder)
            self.assertEqual(p.runtime_base(),source.resolve())

    def test_bad_base_download_never_published(self):
        destination=self.folder/"base"
        with patch.object(p,"BASE_FILES",{"config.json":(1,hashlib.sha256(b"Q").hexdigest())}), \
             patch.object(p,"download",side_effect=lambda name,path: path.write_bytes(b"X")):
            with self.assertRaises(ValueError):
                p.ensure_base(None,False,destination)
        self.assertFalse(destination.exists())


if __name__=="__main__":
    unittest.main()
