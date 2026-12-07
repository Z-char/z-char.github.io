# Shell Blog

[中文](README.cn.md) · Inspired by [jyy](https://jiangyy.github.io/).

## Data

```text
Article    = (path, mode, body)
Data       = [Article]
ShellState = (vfs, cwd, history)

build : Data -> StaticSite
load  : StaticSite -> ShellState
```

Markdown files in `content/` define a read-only virtual filesystem (VFS).

```markdown
mode: private
--------
# Title

Article body.
```

`mode` is `public` (default) or `private`. Private articles require a passphrase to read; paths remain public. The blog does not store passphrases.

## Shell

```text
calculateNextEffects : (ShellState, Command) -> Effect[]
applyEffect          : (ShellState, UI, Effect) -> Promise<void>
run                  : (ShellState, UI, Command) -> Promise<void>
```

`calculateNextEffects` computes an ordered list without changing state. `run` applies that list in order. After initialization, only `applyEffect` writes shell state. The caller serializes commands; effects are not transactional.

| Command | Observable effect |
| --- | --- |
| `help` | List commands. |
| `pwd` | Print current directory. |
| `ls [path]` | List directory contents (default: current directory). |
| `cd [path]` | Change directory (default: `/`). |
| `less <file.md>` | Open article; prompt for a passphrase if private. |
| `history` | Print command history. |
| `clear` | Clear terminal output, not history. |

Initial state: root directory and empty history. Every accepted non-empty command, including invalid commands, is recorded (last 1,000); `history` includes itself. The VFS is unchanged. Startup is initial output, restored on reload.

Pager: `j/k` scroll, `Space/b` page, `g/G` start/end, `/` search, `n/N` next/previous match, `q` quit.

## Build

```sh
python -m pip install -r requirements.txt
python build.py
python -m http.server 8000 --bind 127.0.0.1 --directory docs
```

Build reads `content/` and produces `docs/`. Open <http://localhost:8000>; publish `docs/` via GitHub Pages. Keep local content and build cache out of the public repository.

New or changed private articles require a passphrase. Unchanged private articles reuse the local cache when available.

```sh
python build.py --rekey encrypted.md
```

If `content/encrypted.md` exists and is private, this sets a new passphrase without requiring the old one. Earlier published copies are unaffected.

### Example

The independent example contains `about.md` and `encrypted.md`. To try encryption without changing your site or its cache:

```sh
python build.py --content examples/content --output example-site --cache .blog-cache.sqlite3.example
python -m http.server 8001 --bind 127.0.0.1 --directory example-site
```

Choose a demo passphrase when prompted, open <http://localhost:8001>, and run `less encrypted.md`.

## Tests

```sh
python -m unittest discover -s tests -v
npm test
```

Run after installing build dependencies (Node.js 20+ recommended; `PYTHON` can select the Python interpreter).

| Suite | Contract |
| --- | --- |
| `test_build.py` | Build, private content exclusion, cache reuse, rekey, deletion and invalid input. |
| `shell.test.js` | Pure calculation, ordered effects, history limit, errors, async I/O and cross-language decryption. |
| `pager.test.js` | Key bindings, search and match navigation. |
| `browser_test.py` | Startup, command effects, pager, and private article unlock in Chromium. |

Optional browser tests:

```sh
python -m pip install playwright
python -m playwright install chromium
python -m unittest discover -s tests -p browser_test.py -v
```

Tests use temporary content, not your articles; they are not a security audit.
