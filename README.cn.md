# Shell Blog

[English](README.md) · Inspired by [jyy](https://jiangyy.github.io/).

## Data

```text
Article    = (path, mode, body)
Data       = [Article]
ShellState = (vfs, cwd, history)

build : Data -> StaticSite
load  : StaticSite -> ShellState
```

`content/` 中的 Markdown 文件定义只读虚拟文件系统（VFS）。

```markdown
mode: private
--------
# Title

Article body.
```

`mode` 为 `public`（默认）或 `private`。阅读私密文章需要 passphrase，但路径仍然公开。博客不存储 passphrase。

## Shell

```text
calculateNextEffects : (ShellState, Command) -> Effect[]
applyEffect          : (ShellState, UI, Effect) -> Promise<void>
run                  : (ShellState, UI, Command) -> Promise<void>
```

`calculateNextEffects` 在不修改状态的情况下计算有序 Effects；`run` 按顺序执行。初始化之后，只有 `applyEffect` 修改 Shell 状态。调用者负责串行执行命令；Effects 不具有事务原子性。

| 命令 | 可观察效果 |
| --- | --- |
| `help` | 列出命令。 |
| `pwd` | 输出当前目录。 |
| `ls [path]` | 列出目录内容（默认当前目录）。 |
| `cd [path]` | 切换目录（默认 `/`）。 |
| `less <file.md>` | 打开文章；私密文章提示输入 passphrase。 |
| `history` | 输出命令历史。 |
| `clear` | 清空终端输出，不清空历史。 |

初始状态：根目录、空历史。每条接受的非空命令（包括错误命令）都会记录，最多保留最近 1000 条；`history` 包含自身。VFS 不变。Startup 属于初始输出，刷新页面时恢复。

Pager：`j/k` 滚动，`Space/b` 翻页，`g/G` 首尾，`/` 搜索，`n/N` 下一个/上一个匹配，`q` 退出。

## Build

```sh
python -m pip install -r requirements.txt
python build.py
python -m http.server 8000 --bind 127.0.0.1 --directory docs
```

构建读取 `content/`，生成 `docs/`。打开 <http://localhost:8000>；通过 GitHub Pages 发布 `docs/`。不要把本地内容与构建缓存提交至公开仓库。

新增或修改私密文章需要设置 passphrase；未修改的私密文章在本地缓存可用时直接复用。

```sh
python build.py --rekey encrypted.md
```

若 `content/encrypted.md` 已存在且为私密文章，则为其设置新 passphrase，无需旧密码。此前发布的副本不受影响。

### Example

独立示例包含 `about.md` 和 `encrypted.md`。以下命令可体验加密功能，不修改正式站点或其缓存：

```sh
python build.py --content examples/content --output example-site --cache .blog-cache.sqlite3.example
python -m http.server 8001 --bind 127.0.0.1 --directory example-site
```

按提示设置示例 passphrase，打开 <http://localhost:8001>，执行 `less encrypted.md`。

## Tests

```sh
python -m unittest discover -s tests -v
npm test
```

安装构建依赖后运行（建议 Node.js 20+；可用 `PYTHON` 指定 Python 解释器）。

| 测试 | 验证契约 |
| --- | --- |
| `test_build.py` | 构建、私密正文不发布、缓存复用、rekey、删除与无效输入。 |
| `shell.test.js` | 纯计算、Effects 顺序、历史上限、错误、异步 I/O 与跨语言解密。 |
| `pager.test.js` | 按键、搜索与匹配切换。 |
| `browser_test.py` | Chromium 中的启动、命令效果、Pager 与私密文章解锁。 |

可选浏览器测试：

```sh
python -m pip install playwright
python -m playwright install chromium
python -m unittest discover -s tests -p browser_test.py -v
```

测试使用临时内容，不修改你的文章；这些测试不等同于安全审计。
