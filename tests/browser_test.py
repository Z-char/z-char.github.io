"""Optional browser integration tests: pip install playwright; playwright install chromium.
Run: python -m unittest discover -s tests -p browser_test.py -v
Set CHROMIUM_PATH to use a system Chromium executable.
"""
import functools
import http.server
import os
import threading
import tempfile
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from build import build

class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args): pass

class BrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        root = Path(cls.tmp.name)
        content = root/'content'; content.mkdir(); (content/'notes').mkdir()
        (content/'notes'/'long.md').write_text('# Long article\n\nNeed**le** and needle.\n\n'+ '\n\n'.join(f'Paragraph {i}: some content.' for i in range(120))+'\n\nFinal NEEDLE.\n',encoding='utf8')
        (content/'secret.md').write_text('mode: private\n--------\n# Private\n\nSecret needle.\n',encoding='utf8')
        build(content,root/'docs',root/'cache.sqlite3',prompt=lambda _: 'test-password')
        cls.server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(QuietHandler,directory=root/'docs'))
        threading.Thread(target=cls.server.serve_forever,daemon=True).start()
        cls.addClassCleanup(cls.server.server_close); cls.addClassCleanup(cls.server.shutdown)
        cls.play=sync_playwright().start();cls.addClassCleanup(cls.play.stop)
        options={'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
        cls.browser=cls.play.chromium.launch(**options);cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.page=self.browser.new_page(viewport={'width':1000,'height':700});self.addCleanup(self.page.close)
        self.errors=[];self.page.on('pageerror',lambda error:self.errors.append(str(error)))
        self.page.goto(f'http://127.0.0.1:{self.server.server_port}')
        self.command=self.page.locator('#command');expect(self.command).to_be_enabled()

    def cmd(self,command):
        self.command.fill(command);self.command.press('Enter')

    def test_startup_clear_and_reload(self):
        p=self.page
        expect(p.locator('.startup')).to_be_visible()
        expect(p.locator('.startup')).to_contain_text('University of Waterloo')
        self.cmd('history')
        expect(p.locator('#output .line').last).to_have_text('1  history')
        self.cmd('clear')
        expect(p.locator('#output')).to_be_empty()
        self.cmd('history')
        expect(p.locator('#output .line').last).to_have_text('1  history\n2  clear\n3  history')
        p.reload()
        expect(self.command).to_be_enabled()
        expect(p.locator('.startup')).to_be_visible()
        self.assertEqual(self.errors,[])

    def test_command_effect_order_and_errors(self):
        p=self.page
        self.cmd('cd notes')
        expect(p.locator('#output .echo').last).to_have_text('guest@blog:/ $ cd notes')
        expect(p.locator('#prompt')).to_have_text('guest@blog:/notes $')
        self.cmd('cd missing')
        expect(p.locator('#output .error').last).to_contain_text('Not a directory')
        expect(p.locator('#prompt')).to_have_text('guest@blog:/notes $')
        self.cmd('history')
        expect(p.locator('#output .line').last).to_have_text('1  cd notes\n2  cd missing\n3  history')
        self.assertEqual(self.errors,[])

    def test_public_pager_navigation_search_and_shell_restore(self):
        p=self.page; self.cmd('cd notes');expect(p.locator('#prompt')).to_have_text('guest@blog:/notes $')
        self.cmd('less long.md');expect(p.locator('#pager')).to_be_visible();expect(p.locator('#terminal')).to_be_hidden()
        viewport=p.locator('#pager-viewport');expect(viewport).to_be_focused()
        scroll=lambda:viewport.evaluate('(e)=>e.scrollTop')
        p.keyboard.press('j');self.assertGreater(scroll(),0)
        p.keyboard.press('k');self.assertEqual(scroll(),0)
        p.keyboard.press('Space');self.assertGreater(scroll(),100)
        p.keyboard.press('b');self.assertEqual(scroll(),0)
        p.keyboard.press('G');expect(p.locator('#pager-position')).to_have_text('(END)')
        p.keyboard.press('g');self.assertEqual(scroll(),0)
        p.keyboard.press('/');search=p.locator('#pager-query');expect(search).to_be_focused()
        search.fill('needle');search.press('Enter');expect(p.locator('#pager-status')).to_have_text('/needle — 1/3')
        expect(p.locator('.pager-match')).to_have_count(4);expect(p.locator('.pager-current')).to_have_count(2)
        p.keyboard.press('n');expect(p.locator('#pager-status')).to_have_text('/needle — 2/3')
        p.keyboard.press('N');p.keyboard.press('N');expect(p.locator('#pager-status')).to_have_text('/needle — 3/3');self.assertGreater(scroll(),100)
        p.keyboard.press('n');expect(p.locator('#pager-status')).to_have_text('/needle — 1/3')
        p.keyboard.press('/');search.fill('not-found');search.press('Escape');expect(p.locator('#pager-status')).to_have_text('/needle — 1/3')
        p.keyboard.press('/');search.fill('not-found');search.press('Enter');expect(p.locator('#pager-status')).to_have_text('Pattern not found: not-found');expect(p.locator('.pager-match')).to_have_count(0)
        p.keyboard.press('q');expect(p.locator('#pager')).to_be_hidden();expect(self.command).to_be_focused();expect(p.locator('#pager-article')).to_be_empty()
        expect(p.locator('#prompt')).to_have_text('guest@blog:/notes $');self.command.press('ArrowUp');expect(self.command).to_have_value('less long.md')
        self.cmd('history');expect(p.locator('#output')).to_contain_text('2  less long.md');self.assertEqual(self.errors,[])

    def test_private_unlock_cancel_retry_and_mobile_controls(self):
        p=self.page;p.set_viewport_size({'width':390,'height':740});self.cmd('less secret.md')
        password=p.locator('.unlock input');expect(password).to_be_focused();expect(self.command).to_be_disabled()
        password.fill('bad');p.locator('.unlock button[type=submit]').click();expect(p.locator('.unlock-status')).to_contain_text('incorrect passphrase');expect(p.locator('#pager')).to_be_hidden()
        password.fill('test-password');p.locator('.unlock button[type=submit]').click();expect(p.locator('#pager')).to_be_visible();expect(p.locator('#pager-article')).to_contain_text('Secret needle.')
        p.locator('[data-pager-action=search]').click();p.locator('#pager-query').fill('secret');p.locator('#pager-query').press('Enter');expect(p.locator('#pager-status')).to_have_text('/secret — 1/1')
        p.locator('[data-pager-action=close]').click();expect(p.locator('#pager-article')).to_be_empty();expect(p.locator('#output')).not_to_contain_text('Secret needle.');expect(self.command).to_be_focused()
        self.cmd('less secret.md');expect(password).to_be_focused();password.press('Escape');expect(self.command).to_be_focused();expect(p.locator('#pager')).to_be_hidden();self.assertEqual(self.errors,[])
