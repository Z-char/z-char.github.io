import {resolvePath} from './vfs.js';

// Command relation: name -> metadata + pure effect calculation.
const commands = {
  help: {usage:'help', description:'List commands', calculate: () => ({type:'help', commands: commandInfo()})},
  pwd: {usage:'pwd', description:'Print current directory', calculate: ({cwd}) => ({type:'text', text:cwd})},
  ls: {usage:'ls [path]', description:'List articles and directories', max:1, calculate: ({cwd,vfs}, [arg]) => ({type:'list', entries:vfs.list(resolvePath(cwd,arg))})},
  cd: {usage:'cd [path]', description:'Change directory', max:1, calculate: ({cwd,vfs}, [arg='/']) => {
    const path = resolvePath(cwd,arg);
    if (vfs.stat(path)?.kind !== 'directory') throw new Error(`Not a directory: ${path}`);
    return {type:'cwd', path};
  }},
  less: {usage:'less <file.md>', description:'Read an article in the pager (q to quit)', min:1, max:1, calculate: ({cwd,vfs}, [arg]) => {
    const path = resolvePath(cwd,arg);
    const node = vfs.stat(path);
    if (node?.kind !== 'file') throw new Error(`Not a file: ${path}`);
    return {type:'article', article:node.article};
  }},
  clear: {usage:'clear', description:'Clear terminal output', calculate: () => ({type:'clear'})},
  history: {usage:'history', description:'Show command history', calculate: ({history}) => ({type:'text', text:history.map((c,i)=>`${i+1}  ${c}`).join('\n')})},
};
export function commandInfo() { return Object.values(commands).map(({usage,description})=>({usage,description})); }
// Pure calculation: no mutation, DOM or I/O.
export function calculateNextEffects(state, raw) {
  const command = raw.trim();
  if (!command) return [];

  const history = [...state.history, command].slice(-1000);
  const effects = [
    {type:'history', history},
    {type:'echo', cwd:state.cwd, command},
  ];
  const [name, ...args] = command.split(/\s+/);
  try {
    if (!Object.hasOwn(commands, name))
      throw new Error(`Unknown command: ${name}. Try help.`);
    const cmd = commands[name];
    if (args.length < (cmd.min ?? 0) || args.length > (cmd.max ?? 0))
      throw new Error(`Usage: ${cmd.usage}`);
    // history sees the command being executed, but state is still unchanged.
    effects.push(cmd.calculate({...state, history}, args));
  } catch (e) {
    effects.push({type:'error', text:e.message});
  }
  return effects;
}

// The sole writer of ShellState after initialization. UI is an explicit dependency.
export async function applyEffect(state, ui, effect) {
  switch (effect.type) {
    case 'history': state.history = effect.history; break;
    case 'echo': ui.echo(effect.cwd, effect.command); break;
    case 'cwd': state.cwd = effect.path; ui.setPrompt(state.cwd); break;
    case 'text': ui.print(effect.text); break;
    case 'error': ui.printError(effect.text); break;
    case 'clear': ui.clear(); break;
    case 'list': ui.list(effect.entries); break;
    case 'help': ui.help(effect.commands); break;
    case 'article': await ui.openArticle(effect.article); break;
    default: throw new Error(`Unknown effect: ${effect.type}`);
  }
}

// The caller must serialize runs for a given state.
export async function run(state, ui, command) {
  for (const effect of calculateNextEffects(state, command))
    await applyEffect(state, ui, effect);
}
