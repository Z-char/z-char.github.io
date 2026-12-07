import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePath, createVfs} from '../src/vfs.js';
import {calculateNextEffects, applyEffect, run} from '../src/shell.js';
import {unlock} from '../src/unlock.js';
import {execFileSync} from 'node:child_process';

const vfs = createVfs({version:1, articles:[
  {path:'notes/a.md', mode:'public', url:'a'},
  {path:'secret.md', mode:'private', url:'b'},
]});
const fresh = (history = ['ls']) => ({cwd:'/', vfs, history});
const result = (cmd, state = fresh()) => calculateNextEffects(state, cmd).at(-1);

test('path resolution', () => {
  assert.equal(resolvePath('/notes', '../../x'), '/x');
  assert.equal(resolvePath('/notes', '/'), '/');
});

test('calculateNextEffects is pure and orders history, echo, and command result', () => {
  const state = Object.freeze({...fresh(), history:Object.freeze(['ls'])});
  assert.deepEqual(calculateNextEffects(state, '  cd notes  '), [
    {type:'history', history:['ls', 'cd notes']},
    {type:'echo', cwd:'/', command:'cd notes'},
    {type:'cwd', path:'/notes'},
  ]);
  assert.equal(state.cwd, '/');
  assert.deepEqual(state.history, ['ls']);
  assert.deepEqual(calculateNextEffects(state, '  '), []);
  assert.deepEqual(calculateNextEffects(state, 'history').at(-1), {type:'text', text:'1  ls\n2  history'});
});

test('command semantics, validation, and errors', () => {
  assert.equal(result('pwd').text, '/');
  assert.equal(result('cd notes').path, '/notes');
  assert.equal(result('less notes/a.md').article.path, 'notes/a.md');
  assert.equal(result('less secret.md').article.mode, 'private');
  assert.equal(result('ls').entries.length, 2);
  for (const cmd of ['cd secret.md', 'constructor', 'less', 'less notes', 'view notes/a.md', 'pwd extra']) {
    const effects = calculateNextEffects(fresh(), cmd);
    assert.deepEqual(effects[0], {type:'history', history:['ls', cmd]});
    assert.equal(effects[2].type, 'error');
  }
  assert.equal(result('clear').type, 'clear');
  assert.ok(result('help').commands.some(c => c.usage === 'less <file.md>'));
});

test('history is bounded to 1000 entries', () => {
  const old = Array.from({length:1000}, (_, i) => `cmd${i}`);
  const effects = calculateNextEffects(fresh(old), 'pwd');
  assert.equal(effects[0].history.length, 1000);
  assert.equal(effects[0].history[0], 'cmd1');
  assert.equal(effects[0].history.at(-1), 'pwd');
  assert.equal(old[0], 'cmd0');
});

test('run applies state and UI effects in order', async () => {
  const state = fresh();
  const events = [];
  const ui = {
    echo(cwd, cmd) { events.push(['echo', cwd, cmd, [...state.history]]); },
    setPrompt(cwd) { events.push(['prompt', cwd, state.cwd]); },
    print(text) { events.push(['text', text]); },
    printError(text) { events.push(['error', text]); },
    clear() { events.push(['clear']); },
    list(entries) { events.push(['list', entries.length]); },
    help(commands) { events.push(['help', commands.length]); },
  };
  await run(state, ui, 'cd notes');
  assert.deepEqual(events, [
    ['echo', '/', 'cd notes', ['ls', 'cd notes']],
    ['prompt', '/notes', '/notes'],
  ]);
  assert.equal(state.cwd, '/notes');
  assert.equal(state.vfs, vfs);
  await run(state, ui, 'history');
  assert.deepEqual(events.at(-1), ['text', '1  ls\n2  cd notes\n3  history']);
  await run(state, ui, 'clear');
  assert.deepEqual(events.at(-1), ['clear']);
  assert.equal(state.history.at(-1), 'clear');
  await run(state, ui, 'cd nonexistent');
  assert.equal(events.at(-1)[0], 'error');
  assert.equal(state.cwd, '/notes');
  assert.equal(state.history.at(-1), 'cd nonexistent');
  await run(state, ui, 'ls');
  assert.deepEqual(events.at(-1), ['list', 1]);
  await run(state, ui, 'help');
  assert.deepEqual(events.at(-1), ['help', 7]);
  const n = events.length;
  await run(state, ui, ' ');
  assert.equal(events.length, n);
  await assert.rejects(applyEffect(state, ui, {type:'unknown'}), /Unknown effect/);
});

test('run awaits article I/O; failure retains recorded history', async () => {
  const state = fresh([]);
  let finish, started;
  const articleStarted = new Promise(resolve => { started = resolve; });
  const pending = new Promise(resolve => { finish = resolve; });
  const ui = {echo() {}, openArticle(article) {
    assert.equal(article.path, 'secret.md');
    assert.deepEqual(state.history, ['less secret.md']);
    started();
    return pending;
  }};
  let completed = false;
  const task = run(state, ui, 'less secret.md').then(() => { completed = true; });
  await articleStarted;
  assert.equal(completed, false);
  finish();
  await task;
  assert.equal(completed, true);
  await assert.rejects(run(state, {...ui, openArticle:async () => {throw new Error('HTTP failed');}}, 'less secret.md'), /HTTP failed/);
  assert.deepEqual(state.history, ['less secret.md', 'less secret.md']);
});

test('Python encryption interoperates with browser Web Crypto', async () => {
  const payload = JSON.parse(execFileSync(process.env.PYTHON || 'python3', ['-c', "import build,json; print(json.dumps(build.encrypt('secret.md','<p>秘密</p>','密码🔒')))"], {encoding:'utf8'}));
  assert.equal(await unlock('secret.md', payload, '密码🔒'), '<p>秘密</p>');
  await assert.rejects(unlock('secret.md', payload, 'wrong'));
  await assert.rejects(unlock('other.md', payload, '密码🔒'));
});
