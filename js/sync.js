// Sincronização com um ficheiro JSON num repositório GitHub privado (API "contents").
import { store, mergeData, normalizeData, sortKeys, stableStringify } from './store.js';

let status = { state: 'off', msg: '' };
const listeners = new Set();
export const getStatus = () => status;
export function onStatus(f) {
  listeners.add(f);
  f(status);
}
function setStatus(state, msg = '') {
  status = { state, msg };
  listeners.forEach((f) => f(status));
}

export const configured = () => {
  const c = store.config;
  return !!(c.ghOwner && c.ghRepo && c.ghToken);
};

function b64enc(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64dec(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

async function api(path, opts = {}) {
  const c = store.config;
  const url = `https://api.github.com/repos/${encodeURIComponent(c.ghOwner.trim())}/${encodeURIComponent(c.ghRepo.trim())}${path}`;
  const headers = {
    Authorization: `Bearer ${c.ghToken.trim()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (opts.body) headers['Content-Type'] = 'application/json';
  return fetch(url, { ...opts, cache: 'no-store', headers });
}
const filePath = () => (store.config.ghPath || 'data.json').trim().split('/').map(encodeURIComponent).join('/');

async function ghError(res) {
  if (res.status === 401) return new Error('Token inválido ou expirado.');
  if (res.status === 403) {
    let m = '';
    try { m = (await res.json()).message || ''; } catch {}
    if (/rate limit/i.test(m)) return new Error('Limite de pedidos do GitHub atingido. Tenta mais tarde.');
    return new Error('O token não tem permissão de escrita (Contents: Read and write).');
  }
  if (res.status === 404) return new Error('Repositório não encontrado ou o token não tem acesso a ele.');
  return new Error(`Erro do GitHub (${res.status}).`);
}

async function getRemote() {
  const res = await api(`/contents/${filePath()}`);
  if (res.status === 404) {
    const repo = await api('');
    if (!repo.ok) throw await ghError(repo);
    return null; // repositório existe, ficheiro ainda não
  }
  if (!res.ok) throw await ghError(res);
  const j = await res.json();
  let text;
  if (j.content) text = b64dec(j.content);
  else {
    const b = await api(`/git/blobs/${j.sha}`);
    if (!b.ok) throw await ghError(b);
    text = b64dec((await b.json()).content);
  }
  return { sha: j.sha, data: normalizeData(JSON.parse(text)) };
}

async function putRemote(data, sha) {
  const body = {
    message: `Atualização ${new Date().toLocaleString('pt-PT')}`,
    content: b64enc(JSON.stringify(sortKeys(data), null, 1)),
  };
  if (sha) body.sha = sha;
  const res = await api(`/contents/${filePath()}`, { method: 'PUT', body: JSON.stringify(body) });
  if (res.status === 409 || res.status === 422) return { conflict: true };
  if (!res.ok) throw await ghError(res);
  return { ok: true };
}

async function doSync() {
  setStatus('syncing');
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const startRev = store.meta.rev;
      const remote = await getRemote();
      if (store.meta.rev !== startRev) continue; // houve alterações locais entretanto
      const local = store.data;
      const merged = remote ? mergeData(local, remote.data) : local;
      const mergedStr = stableStringify(merged);
      if (mergedStr !== stableStringify(local)) store.replaceData(merged);
      if (!remote || mergedStr !== stableStringify(remote.data)) {
        const r = await putRemote(merged, remote?.sha);
        if (r.conflict) continue; // o outro dispositivo gravou ao mesmo tempo: volta a juntar
      }
      store.setMeta({ syncedRev: startRev, lastSync: Date.now() });
      if (store.meta.rev !== startRev) again = true;
      setStatus(store.dirty ? 'pending' : 'ok');
      return;
    }
    throw new Error('Conflito ao gravar. Tenta outra vez.');
  } catch (e) {
    console.error(e);
    const offline = e instanceof TypeError || !navigator.onLine;
    setStatus('error', offline ? 'Sem ligação — as alterações ficam guardadas no dispositivo.' : e.message);
  }
}

let running = null;
let again = false;
export function syncNow() {
  if (!configured()) {
    setStatus('off');
    return Promise.resolve();
  }
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await doSync();
    } while (again && status.state !== 'error');
  })().finally(() => (running = null));
  return running;
}

export async function testConnection() {
  const res = await api('');
  if (!res.ok) throw await ghError(res);
  const j = await res.json();
  if (!j.private) return { warn: true, msg: `Atenção: ${j.full_name} é PÚBLICO. Os dados devem ficar num repositório privado.` };
  if (j.permissions && !j.permissions.push) return { warn: true, msg: 'O token só tem leitura. Dá-lhe "Contents: Read and write".' };
  return { msg: `Ligado a ${j.full_name} (privado).` };
}

let timer = null;
export function start() {
  store.subscribe((src) => {
    if (src !== 'local' || !configured()) return;
    setStatus('pending');
    clearTimeout(timer);
    timer = setTimeout(syncNow, 1500);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncNow();
  });
  window.addEventListener('online', () => syncNow());
  setInterval(() => {
    if (document.visibilityState === 'visible') syncNow();
  }, 60000);
  syncNow();
}
