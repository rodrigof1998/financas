// Estado da app: dados partilhados (sincronizados), meta local e configuração local (tokens/chaves).
import { uid } from './util.js';

const KEY = 'financas.data.v1';
const META = 'financas.meta.v1';
const CFG = 'financas.config.v1';
export const LS_KEYS = [KEY, META];
export const COLLS = ['accounts', 'tx', 'categories', 'recurring', 'goals', 'rules'];
const TOMBSTONE_TTL = 90 * 864e5;

export function emptyData() {
  return { version: 1, accounts: {}, tx: {}, categories: {}, recurring: {}, goals: {}, rules: {}, settings: { people: ['Pessoa 1', 'Pessoa 2'], updatedAt: 0 } };
}
export function normalizeData(d) {
  const out = emptyData();
  if (!d || typeof d !== 'object') return out;
  for (const c of COLLS) out[c] = d[c] && typeof d[c] === 'object' ? d[c] : {};
  if (d.settings) out.settings = { ...out.settings, ...d.settings };
  return out;
}

function read(k, d) {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : d;
  } catch {
    return d;
  }
}

let data = normalizeData(read(KEY, null));
let meta = { rev: 0, syncedRev: 0, lastSync: 0, ...read(META, {}) };
let config = {
  ghOwner: '', ghRepo: 'financas-dados', ghPath: 'data.json', ghToken: '',
  geminiKey: '', geminiModel: 'gemini-flash-latest', aiDocsOk: false,
  me: 0, lastAccount: '',
  ...read(CFG, {}),
};

const subs = new Set();
let batching = 0;
let pending = false;

function persist() {
  localStorage.setItem(KEY, JSON.stringify(data));
  localStorage.setItem(META, JSON.stringify(meta));
}
function emit(src) {
  subs.forEach((f) => {
    try { f(src); } catch (e) { console.error(e); }
  });
}
function touched() {
  meta.rev++;
  if (batching) { pending = true; return; }
  persist();
  emit('local');
}

export const store = {
  get data() { return data; },
  get meta() { return meta; },
  get config() { return config; },
  get dirty() { return meta.rev !== meta.syncedRev; },

  list(c) { return Object.values(data[c]).filter((x) => !x.deleted); },
  get(c, id) {
    const x = id && data[c][id];
    return x && !x.deleted ? x : null;
  },
  // Inclui registos apagados (para não voltar a importar/gerar o que foi apagado)
  raw(c, id) { return data[c][id] || null; },
  put(c, obj) {
    const o = { ...obj, id: obj.id || uid(), updatedAt: Date.now() };
    delete o.deleted;
    data[c][o.id] = o;
    touched();
    return o;
  },
  patch(c, id, p) {
    const x = this.get(c, id);
    if (!x) return null;
    return this.put(c, { ...x, ...p });
  },
  remove(c, id) {
    const x = data[c][id];
    if (!x) return;
    // os movimentos importados guardam a chave do extrato, para não voltarem numa nova importação
    data[c][id] = { id, deleted: true, updatedAt: Date.now(), ...(x.importKey ? { importKey: x.importKey, accountId: x.accountId } : {}) };
    touched();
  },
  batch(fn) {
    batching++;
    try {
      return fn();
    } finally {
      batching--;
      if (!batching && pending) {
        pending = false;
        persist();
        emit('local');
      }
    }
  },
  get settings() { return data.settings; },
  setSettings(p) {
    data.settings = { ...data.settings, ...p, updatedAt: Date.now() };
    touched();
  },
  // Substitui os dados (após merge com o remoto ou importação)
  replaceData(d, { local = false } = {}) {
    data = normalizeData(d);
    if (local) meta.rev++;
    persist();
    emit(local ? 'local' : 'remote');
  },
  setConfig(p) {
    config = { ...config, ...p };
    localStorage.setItem(CFG, JSON.stringify(config));
  },
  setMeta(p) {
    meta = { ...meta, ...p };
    localStorage.setItem(META, JSON.stringify(meta));
  },
  subscribe(f) {
    subs.add(f);
    return () => subs.delete(f);
  },
};

// Junta duas versões registo a registo: ganha a alteração mais recente (inclui apagados).
export function mergeData(a, b) {
  a = normalizeData(a);
  b = normalizeData(b);
  const out = emptyData();
  const t = Date.now();
  for (const c of COLLS) {
    const ids = new Set([...Object.keys(a[c]), ...Object.keys(b[c])]);
    for (const id of ids) {
      const x = a[c][id];
      const y = b[c][id];
      const w = !x ? y : !y ? x : (x.updatedAt || 0) >= (y.updatedAt || 0) ? x : y;
      // apagados antigos desaparecem, exceto os importados/gerados (evita que voltem)
      if (w.deleted && !w.importKey && !/^r_/.test(id) && t - (w.updatedAt || 0) > TOMBSTONE_TTL) continue;
      out[c][id] = w;
    }
  }
  out.settings = (a.settings.updatedAt || 0) >= (b.settings.updatedAt || 0) ? a.settings : b.settings;
  return out;
}

export function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v).sort()) o[k] = sortKeys(v[k]);
    return o;
  }
  return v;
}
export const stableStringify = (v) => JSON.stringify(sortKeys(v));
