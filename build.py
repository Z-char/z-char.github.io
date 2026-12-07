#!/usr/bin/env python3
"""Compile local Markdown into a static, manifest-driven blog."""
import argparse
import base64
import getpass
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import tempfile

import mistune
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes

ROOT = Path(__file__).resolve().parent
ITERATIONS = 600_000
VERSION = 1
# Raw HTML is escaped; unsafe Markdown URL protocols are rejected by Mistune.
render_markdown = mistune.create_markdown(escape=True, plugins=['table', 'strikethrough'])


def parse_article(text):
    lines = text.splitlines(keepends=True)
    if lines and lines[0].startswith('mode:'):
        mode = lines[0].strip().split(':', 1)[1].strip()
        if mode not in ('public', 'private') or len(lines) < 2 or not re.fullmatch(r'-{8,}', lines[1].strip()):
            raise ValueError('Expected mode: public/private followed by --------')
        return mode, ''.join(lines[2:])
    return 'public', text


def password_prompt(path):
    while True:
        password = getpass.getpass(f'New passphrase for {path}: ')
        if not password:
            print('Passphrase must not be empty.')
        elif password == getpass.getpass('Confirm passphrase: '):
            return password
        else:
            print('Passphrases do not match.')


def b64(data):
    return base64.b64encode(data).decode('ascii')


def encrypt(path, html, password):
    salt, nonce = os.urandom(16), os.urandom(12)
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=ITERATIONS).derive(password.encode('utf-8'))
    aad = f'shell-blog:v{VERSION}:{path}'.encode('utf-8')
    encrypted = AESGCM(key).encrypt(nonce, html.encode('utf-8'), aad)
    return {'version': VERSION, 'kdf': 'PBKDF2-SHA256', 'iterations': ITERATIONS,
            'cipher': 'AES-256-GCM', 'salt': b64(salt), 'nonce': b64(nonce), 'ciphertext': b64(encrypted)}


def write_json(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def collect(content):
    if not content.is_dir():
        raise ValueError(f'Content directory does not exist: {content}')
    result = []
    for file in sorted(content.rglob('*')):
        if file.is_symlink():
            raise ValueError(f'Symlinks are not supported: {file}')
        if not file.is_file() or file.suffix != '.md':
            continue
        path = file.relative_to(content).as_posix()
        if any(not re.fullmatch(r'[^\s\\\x00-\x1f\x7f]+', part) for part in path.split('/')):
            raise ValueError(f'Whitespace, backslashes and control characters are not supported in paths: {path}')
        mode, body = parse_article(file.read_text(encoding='utf-8'))
        result.append((path, mode, body))
    return result


def publish(stage, output):
    # The existing output survives build errors; restore it if the final rename fails.
    backup = stage.parent / 'previous'
    if output.exists():
        output.rename(backup)
    try:
        stage.rename(output)
    except BaseException:
        if backup.exists():
            backup.rename(output)
        raise


def build(content=ROOT/'content', output=ROOT/'docs', cache=ROOT/'.blog-cache.sqlite3', rekey=(), prompt=password_prompt, src=ROOT/'src'):
    content, output, cache, src = map(lambda p: Path(p).resolve(), (content, output, cache, src))
    if any(a == b or a in b.parents or b in a.parents for a,b in [(output, content), (output, src), (cache, output), (cache, content), (cache, src)]):
        raise ValueError('Source, content, cache and output must not overlap.')
    articles = collect(content)
    rekey = set(rekey)
    unknown = rekey - {p for p,m,_ in articles if m == 'private'}
    if unknown:
        raise ValueError(f'--rekey requires existing private article paths: {sorted(unknown)}')
    output.parent.mkdir(parents=True, exist_ok=True)
    cache.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.shell-blog-', dir=output.parent) as temp:
        stage = Path(temp)/'site'
        shutil.copytree(src, stage)
        for folder in ('pages', 'encrypted'):
            (stage/folder).mkdir()
        (stage/'.nojekyll').touch()
        db = sqlite3.connect(cache)
        try:
            db.execute('CREATE TABLE IF NOT EXISTS encrypted (path TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, payload TEXT NOT NULL)')
            entries = []
            private_paths = set()
            for path, mode, body in articles:
                html = render_markdown(body)
                ident = hashlib.sha256(path.encode()).hexdigest()
                if mode == 'public':
                    url = f'pages/{ident}.html'
                    (stage/url).write_text(html, encoding='utf-8')
                else:
                    private_paths.add(path)
                    url = f'encrypted/{ident}.json'
                    fingerprint = hashlib.sha256(f'{VERSION}:{ITERATIONS}\0{path}\0{body}\0{html}'.encode()).hexdigest()
                    row = db.execute('SELECT fingerprint, payload FROM encrypted WHERE path=?', (path,)).fetchone()
                    if row and row[0] == fingerprint and path not in rekey:
                        payload = json.loads(row[1])
                    else:
                        password = prompt(path)
                        if not password:
                            raise ValueError('Passphrase must not be empty')
                        payload = encrypt(path, html, password)
                        db.execute('INSERT OR REPLACE INTO encrypted VALUES (?, ?, ?)', (path, fingerprint, json.dumps(payload)))
                    write_json(stage/url, payload)
                entries.append({'path': path, 'mode': mode, 'url': url})
            for (path,) in db.execute('SELECT path FROM encrypted').fetchall():
                if path not in private_paths:
                    db.execute('DELETE FROM encrypted WHERE path=?', (path,))
            write_json(stage/'manifest.json', {'version': VERSION, 'articles': entries})
            db.commit()
            publish(stage, output)
        finally:
            db.close()
    return entries


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--content', type=Path, default=ROOT/'content')
    parser.add_argument('--output', type=Path, default=ROOT/'docs')
    parser.add_argument('--cache', type=Path, default=ROOT/'.blog-cache.sqlite3')
    parser.add_argument('--rekey', action='append', default=[], metavar='PATH')
    args = parser.parse_args()
    try:
        entries = build(args.content, args.output, args.cache, args.rekey)
    except (ValueError, OSError, sqlite3.Error) as exc:
        parser.exit(1, f'Build failed: {exc}\n')
    print(f'Built {len(entries)} articles into {args.output}')


if __name__ == '__main__':
    main()
