import {createApi} from './api.js';
import {run, applyEffect} from './shell.js';
import {createPager} from './pager.js';

const api = createApi();
const terminal = document.querySelector('#terminal');
const output = document.querySelector('#output');
const form = document.querySelector('#command-form');
const input = document.querySelector('#command');
const prompt = document.querySelector('#prompt');
let state = null; // initialized once the VFS is loaded
const runtime = {historyIndex:0, draft:'', busy:false};
const shellPrompt = cwd => `guest@blog:${cwd} $`;
function element(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function line(text, cls='') { output.append(element('div',text,`line ${cls}`)); }
function bottom() { terminal.scrollTop = terminal.scrollHeight; }
function focusCommand() { input.focus({preventScroll:true}); }
let shellScroll=0;
const pager=createPager(document.querySelector('#pager'),{onClose(){
  terminal.hidden=false;terminal.scrollTop=shellScroll;focusCommand();
}});
function openArticle(article,html) {
  bottom();shellScroll=terminal.scrollTop;terminal.hidden=true;
  pager.open({path:article.path,html});
}
function requestUnlock(article,payload) {
  return new Promise(resolve=>{
    const panel=element('form',undefined,'unlock');
    const label=element('label','Passphrase:');
    const password=element('input');password.type='password';password.required=true;password.autocomplete='off';password.setAttribute('aria-label',`Passphrase for ${article.path}`);
    const submit=element('button','Unlock');submit.type='submit';
    const cancel=element('button','Cancel');cancel.type='button';
    const status=element('div','','unlock-status');status.setAttribute('role','status');
    panel.append(label,password,submit,cancel,status);output.append(panel);
    let finished=false;
    function finish(html) {if(finished)return;finished=true;password.value='';panel.remove();resolve(html);}
    cancel.addEventListener('click',()=>finish(null));
    panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();finish(null);}});
    panel.addEventListener('submit',async e=>{
      e.preventDefault();if(submit.disabled||finished)return;
      submit.disabled=true;password.disabled=true;status.textContent='Decrypting…';
      const secret=password.value;password.value='';
      try {finish(await api.unlock(article.path,payload,secret));}
      catch {if(!finished)status.textContent='Unable to unlock: incorrect passphrase or invalid ciphertext.';}
      finally {if(!finished){submit.disabled=false;password.disabled=false;password.focus();}}
    });
    bottom();password.focus();
  });
}
// Browser adapter: translate shell operations into DOM and I/O.
const ui = {
  echo(cwd, command) { line(`${shellPrompt(cwd)} ${command}`, 'echo'); },
  setPrompt(cwd) { prompt.textContent = shellPrompt(cwd); },
  print(text) { line(text); },
  printError(text) { line(text, 'error'); },
  clear() { output.replaceChildren(); },
  help(commands) {
    for (const c of commands) line(`${c.usage.padEnd(19)} ${c.description}`);
  },
  list(entries) {
    if (!entries.length) line('(empty)', 'muted');
    for (const item of entries) {
      const dir = item.kind === 'directory';
      const b = element('button', item.name + (dir ? '/' : item.article.mode === 'private' ? ' [locked]' : ''), `entry ${dir ? 'directory' : ''}`);
      b.type = 'button';
      b.addEventListener('click', () => submit(`${dir ? 'cd' : 'less'} ${item.path}`));
      output.append(b);
    }
  },
  async openArticle(article) {
    const html = article.mode === 'private'
      ? await requestUnlock(article, await api.readPrivate(article))
      : await api.readPublic(article);
    if (html !== null) openArticle(article, html);
  },
};

// Serialize browser submissions; these are input/runtime concerns, not shell state.
async function submit(raw) {
  if (runtime.busy || pager.active || !state || !raw.trim()) return;
  runtime.busy = true;
  input.disabled = true;
  input.value = '';
  try {
    await run(state, ui, raw);
  } catch (e) {
    await applyEffect(state, ui, {type:'error', text:e.message});
  } finally {
    runtime.historyIndex = state.history.length;
    runtime.draft = '';
    runtime.busy = false;
    input.disabled = false;
    if (!pager.active) { bottom(); focusCommand(); }
  }
}

form.addEventListener('submit', e => { e.preventDefault(); submit(input.value); });
input.addEventListener('keydown', e => {
  if (!state || runtime.busy) return;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    if (runtime.historyIndex === state.history.length) runtime.draft = input.value;
    runtime.historyIndex = Math.max(0, Math.min(state.history.length, runtime.historyIndex + (e.key === 'ArrowUp' ? -1 : 1)));
    input.value = state.history[runtime.historyIndex] ?? runtime.draft;
    input.setSelectionRange(input.value.length, input.value.length);
  } else if (e.ctrlKey && e.key.toLowerCase() === 'l') {
    e.preventDefault(); submit('clear');
  }
});
try {
  state = {cwd:'/', vfs:await api.loadVfs(), history:[]};
  input.disabled = false; focusCommand();
} catch (e) {
  ui.printError(`Cannot initialize blog: ${e.message}`);
  line('Serve docs/ over HTTP(S), not file://.', 'muted');
}
