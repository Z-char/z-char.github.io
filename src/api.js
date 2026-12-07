import {createVfs} from './vfs.js';
import {unlock} from './unlock.js';
export function createApi(base = new URL('./', import.meta.url), fetcher = globalThis.fetch) {
  async function request(relative) {
    const url = new URL(relative, base);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) throw new Error('Invalid resource URL');
    const response = await fetcher(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${relative}`);
    return response;
  }
  return Object.freeze({
    async loadVfs() { return createVfs(await (await request('manifest.json')).json()); },
    async readPublic(article) {
      if (article.mode !== 'public' || !/^pages\/[a-f0-9]{64}\.html$/.test(article.url)) throw new Error('Invalid public article');
      return (await request(article.url)).text();
    },
    async readPrivate(article) {
      if (article.mode !== 'private' || !/^encrypted\/[a-f0-9]{64}\.json$/.test(article.url)) throw new Error('Invalid private article');
      return (await request(article.url)).json();
    },
    unlock,
  });
}
