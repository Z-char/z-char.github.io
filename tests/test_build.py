import base64
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes
import build

class BuildTests(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(build.parse_article('hello'), ('public','hello'))
        self.assertEqual(build.parse_article('mode: private\n--------\nsecret'), ('private','secret'))
        with self.assertRaises(ValueError): build.parse_article('mode: privte\n--------\nx')

    def test_build_cache_rekey_and_no_leak(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); content=root/'content'; content.mkdir(); output=root/'docs'; cache=root/'cache.sqlite3'
            private=content/'secret.md'; private.write_text('mode: private\n--------\nSECRET_UNIQUE_123')
            (content/'about.md').write_text('# Hello\n<script>alert(1)</script>')
            prompt=Mock(return_value='passphrase')
            def run(rekey=()): return build.build(content,output,cache,rekey,prompt)
            def payload():
                entry=next(x for x in json.loads((output/'manifest.json').read_text())['articles'] if x['mode']=='private')
                return json.loads((output/entry['url']).read_text())
            first=run(); p1=payload(); prompt.assert_called_once_with('secret.md')
            for f in output.rglob('*'):
                if f.is_file(): self.assertNotIn(b'SECRET_UNIQUE_123',f.read_bytes())
            key=PBKDF2HMAC(algorithm=hashes.SHA256(),length=32,salt=base64.b64decode(p1['salt']),iterations=p1['iterations']).derive(b'passphrase')
            self.assertIn(b'SECRET_UNIQUE_123',AESGCM(key).decrypt(base64.b64decode(p1['nonce']),base64.b64decode(p1['ciphertext']),b'shell-blog:v1:secret.md'))
            run(); self.assertEqual(p1,payload()); self.assertEqual(prompt.call_count,1)
            prompt.return_value='replacement';run(['secret.md']); self.assertNotEqual(p1,payload()); self.assertEqual(prompt.call_count,2)
            private.write_text('mode: private\n--------\nchanged');run();self.assertEqual(prompt.call_count,3)
            before=(output/'manifest.json').read_bytes();private.write_text('mode: invalid\n--------\nx')
            with self.assertRaises(ValueError):run()
            self.assertEqual(before,(output/'manifest.json').read_bytes())
            private.unlink();run();self.assertEqual(list((output/'encrypted').iterdir()),[])
            public=next(x for x in first if x['mode']=='public');self.assertIn('&lt;script&gt;', (output/public['url']).read_text())

if __name__=='__main__':unittest.main()
