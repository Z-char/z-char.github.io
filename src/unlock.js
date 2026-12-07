// Web Crypto protocol shared with build.py. No password persistence.
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal:true});
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export async function unlock(path, payload, password) {
  if (payload.version !== 1 || payload.kdf !== 'PBKDF2-SHA256' || payload.cipher !== 'AES-256-GCM' || payload.iterations !== 600000) throw new Error('Unsupported encryption format');
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto requires HTTPS or localhost');
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({name:'PBKDF2', hash:'SHA-256', salt:bytes(payload.salt), iterations:payload.iterations}, material, {name:'AES-GCM', length:256}, false, ['decrypt']);
  const plaintext = await crypto.subtle.decrypt({name:'AES-GCM', iv:bytes(payload.nonce), additionalData:encoder.encode(`shell-blog:v1:${path}`), tagLength:128}, key, bytes(payload.ciphertext));
  return decoder.decode(plaintext);
}
