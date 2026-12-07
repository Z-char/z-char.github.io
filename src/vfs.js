// Pure VFS: manifest is the single source of truth; no DOM or network access.
export function resolvePath(cwd, input = '.') {
  const parts = input.startsWith('/') ? [] : cwd.split('/').filter(Boolean);
  for (const part of input.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return '/' + parts.join('/');
}

export function createVfs(manifest) {
  if (manifest.version !== 1 || !Array.isArray(manifest.articles)) throw new Error('Unsupported manifest');
  const nodes = new Map([['/', {kind: 'directory'}]]);
  for (const article of manifest.articles) {
    const path = '/' + article.path;
    const parts = path.split('/').filter(Boolean);
    if (resolvePath('/', path) !== path || !parts.length || !['public','private'].includes(article.mode)) throw new Error('Invalid article');
    for (let i = 1; i < parts.length; i++) {
      const dir = '/' + parts.slice(0, i).join('/');
      if (nodes.has(dir) && nodes.get(dir).kind !== 'directory') throw new Error('Path collision');
      nodes.set(dir, {kind: 'directory'});
    }
    if (nodes.has(path)) throw new Error('Duplicate path');
    nodes.set(path, {kind: 'file', article: Object.freeze({...article})});
  }
  function stat(path) { return nodes.get(path); }
  function list(path) {
    if (stat(path)?.kind !== 'directory') throw new Error(`Not a directory: ${path}`);
    const prefix = path === '/' ? '/' : path + '/';
    return [...nodes].filter(([p]) => p.startsWith(prefix) && p !== path && !p.slice(prefix.length).includes('/'))
      .map(([p, node]) => ({path:p, name:p.slice(prefix.length), ...node}))
      .sort((a,b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1));
  }
  return Object.freeze({stat, list});
}
