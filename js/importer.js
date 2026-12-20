// Importação de extratos: leitura de CSV/Excel, deteção de colunas, ligação aos registos manuais e saldo.
import { store } from './store.js';
import { norm, hash, r2, addDays, daysBetween } from './util.js';
import { account, guessCategory, learnRule } from './finance.js';

// ---------- Leitura de ficheiros ----------
const SHEETJS = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
let sheetjs = null;
function loadSheetJS() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  sheetjs ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = SHEETJS;
    s.onload = () => ok(window.XLSX);
    s.onerror = () => {
      sheetjs = null;
      fail(new Error('Não foi possível carregar o leitor de Excel (precisa de internet).'));
    };
    document.head.append(s);
  });
  return sheetjs;
}

const toBase64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

// -> { kind: 'table', rows } | { kind: 'doc', base64, mime }
export async function readFile(file) {
  const name = file.name.toLowerCase();
  const buf = await file.arrayBuffer();
  if (/\.pdf$/.test(name) || file.type === 'application/pdf') return { kind: 'doc', base64: toBase64(buf), mime: 'application/pdf' };
  if (/^image\//.test(file.type) || /\.(png|jpe?g|heic|webp)$/.test(name)) return { kind: 'doc', base64: toBase64(buf), mime: file.type || 'image/jpeg' };
  if (/\.(xlsx?|ods|xlsm)$/.test(name)) {
    const XLSX = await loadSheetJS();
    const wb = XLSX.read(buf, { type: 'array', cellDates: true });
    let best = [];
    for (const n of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' });
      if (rows.length > best.length) best = rows;
    }
    return { kind: 'table', rows: best };
  }
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(buf);
  // alguns bancos exportam "xls" que na verdade é uma tabela HTML
  if (/^\s*</.test(text) && /<table/i.test(text)) {
    const XLSX = await loadSheetJS();
    const wb = XLSX.read(text, { type: 'string', cellDates: true });
    return { kind: 'table', rows: XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' }) };
  }
  return { kind: 'table', rows: parseCsv(text.replace(/^\uFEFF/, '')) };
}

export function parseCsv(text) {
  const lines = text.split(/\r?\n/).slice(0, 40);
  const delim = [';', '\t', ','].map((d) => [d, lines.filter((l) => l.split(d).length > 2).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += c;
    } else if (c === '"' && cell.trim() === '') { q = true; cell = ''; }
    else if (c === delim) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some((c) => c !== ''));
}

// ---------- Valores ----------
const MONTHS = { jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, set: 9, sep: 9, out: 10, oct: 10, nov: 11, dez: 12, dec: 12 };
const z = (n) => String(n).padStart(2, '0');
function mk(y, m, d) {
  y = Number(y);
  if (y < 100) y += 2000;
  m = Number(m);
  d = Number(d);
  if (!(y > 1990 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  return `${y}-${z(m)}-${z(d)}`;
}
export function parseDate(v) {
  if (v instanceof Date) {
    if (isNaN(v)) return null;
    const d = new Date(v.getTime() + 12 * 3600e3);
    return mk(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  if (typeof v === 'number') {
    if (v < 20000 || v > 80000) return null;
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5);
    return mk(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return mk(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?!\d)/);
  if (m) return mk(m[3], m[2], m[1]);
  m = norm(s).match(/^(\d{1,2}) (?:de )?([a-z]{3})[a-z]* (?:de )?(\d{4})/);
  if (m && MONTHS[m[2]]) return mk(m[3], MONTHS[m[2]], m[1]);
  return null;
}
export function parseNum(v, dec = ',') {
  if (typeof v === 'number') return v;
  if (v == null || v instanceof Date) return NaN;
  let s = String(v).trim().replace(/\u2212/g, '-');
  if (!s) return NaN;
  let neg = /^\(.*\)$/.test(s) || /-\s*$/.test(s);
  s = s.replace(/[^\d,.\-+]/g, '');
  if (/-$/.test(s)) s = s.slice(0, -1);
  if (dec === ',') s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  if (!/\d/.test(s)) return NaN;
  const n = Number(s);
  if (isNaN(n)) return NaN;
  return neg ? -Math.abs(n) : n;
}

// ---------- Deteção de colunas ----------
export const ROLE_LABEL = { date: 'Data', desc: 'Descrição', amount: 'Montante (com sinal)', debit: 'Débito', credit: 'Crédito', balance: 'Saldo', state: 'Estado', fee: 'Comissão', currency: 'Moeda', product: 'Produto' };
const ROLES = {
  date: ['data mov', 'data lanc', 'data da operacao', 'data operacao', 'data transacao', 'data de inicio', 'started date', 'data', 'date', 'completed date', 'data de conclusao', 'data valor'],
  balance: ['saldo contabilistico', 'saldo apos', 'saldo', 'balance'],
  debit: ['debito', 'debit', 'saida', 'saidas', 'levantamento'],
  credit: ['credito', 'credit', 'entrada', 'entradas', 'deposito'],
  amount: ['montante', 'valor', 'amount', 'importancia', 'quantia'],
  desc: ['descricao', 'descritivo', 'description', 'designacao', 'detalhe', 'movimento', 'referencia', 'merchant', 'beneficiario', 'nome', 'texto'],
  state: ['estado', 'state', 'status'],
  fee: ['comissao', 'comissoes', 'fee'],
  currency: ['moeda', 'currency', 'divisa'],
  product: ['produto', 'product'],
};
function cellScore(role, h) {
  if (!h) return 0;
  const isDate = /\b(data|date)\b/.test(h);
  if ((role === 'date') !== isDate) return 0;
  if (role !== 'balance' && /\b(saldo|balance)\b/.test(h)) return 0;
  if (role === 'date' && /valor/.test(h)) return 1; // data-valor só se não houver outra
  const list = ROLES[role];
  // a prioridade da palavra-chave conta mais do que ser igual ao título
  for (let i = 0; i < list.length; i++) {
    const kw = list[i];
    if (h === kw || h.startsWith(kw) || h.includes(' ' + kw)) return (list.length - i) * 2 + (h === kw ? 1 : 0);
  }
  return 0;
}
function mapHeader(cells) {
  const hs = cells.map((c) => norm(c));
  const used = new Set();
  const map = {};
  for (const role of Object.keys(ROLES)) {
    let best = -1;
    let bs = 0;
    hs.forEach((h, i) => {
      if (used.has(i)) return;
      const s = cellScore(role, h);
      if (s > bs) { bs = s; best = i; }
    });
    if (best >= 0) { map[role] = best; used.add(best); }
  }
  if (map.debit != null && map.credit != null) delete map.amount;
  else if (map.amount != null) { delete map.debit; delete map.credit; }
  return map;
}
export function detect(rows) {
  let headerIdx = 0;
  let map = {};
  let bestN = 0;
  for (let i = 0; i < Math.min(40, rows.length); i++) {
    const m = mapHeader(rows[i] || []);
    const n = Object.keys(m).length + (m.date != null ? 2 : 0) + (m.amount != null || m.debit != null ? 2 : 0);
    if (n > bestN) { bestN = n; headerIdx = i; map = m; }
  }
  const det = { headerIdx, map, decimal: ',', invert: false };
  det.decimal = guessDecimal(rows, det);
  return det;
}
function guessDecimal(rows, det) {
  let comma = 0;
  let dot = 0;
  const cols = ['amount', 'debit', 'credit', 'balance'].map((r) => det.map[r]).filter((c) => c != null);
  for (const r of rows.slice(det.headerIdx + 1, det.headerIdx + 200)) {
    for (const c of cols) {
      const v = r[c];
      if (typeof v !== 'string') continue;
      if (/,\d{1,2}\s*(€|eur)?$/i.test(v.trim())) comma++;
      else if (/\.\d{1,2}\s*(€|eur)?$/i.test(v.trim())) dot++;
    }
  }
  return dot > comma ? '.' : ',';
}
export const headerSig = (rows, det) => hash((rows[det.headerIdx] || []).map((c) => norm(c)).join('|'));

const BAD_STATE = /pend|revert|declin|recus|cancel|falh|fail|rejeit/;
// -> { rows: [{date, desc, amount, balance}], skipped }
export function buildRows(rows, det) {
  const { map, decimal } = det;
  const out = [];
  let skipped = 0;
  const get = (r, role) => (map[role] != null ? r[map[role]] : undefined);
  const body = rows.slice(det.headerIdx + 1);
  let mainProduct = null;
  if (map.product != null) {
    const cnt = {};
    body.forEach((r) => { const p = String(get(r, 'product') || ''); if (p) cnt[p] = (cnt[p] || 0) + 1; });
    mainProduct = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }
  for (const r of body) {
    const date = parseDate(get(r, 'date'));
    if (!date) continue;
    const st = norm(get(r, 'state'));
    if (st && BAD_STATE.test(st)) { skipped++; continue; }
    if (mainProduct && String(get(r, 'product') || '') && String(get(r, 'product')) !== mainProduct) { skipped++; continue; }
    const cur = String(get(r, 'currency') || '').trim().toUpperCase();
    if (cur && cur !== 'EUR' && cur !== '€') { skipped++; continue; }
    let amount;
    if (map.amount != null) amount = parseNum(get(r, 'amount'), decimal);
    else {
      const d = parseNum(get(r, 'debit'), decimal);
      const c = parseNum(get(r, 'credit'), decimal);
      amount = (isNaN(c) ? 0 : Math.abs(c)) - (isNaN(d) ? 0 : Math.abs(d));
    }
    if (isNaN(amount)) continue;
    const fee = parseNum(get(r, 'fee'), decimal);
    if (!isNaN(fee) && fee) amount -= Math.abs(fee);
    if (det.invert) amount = -amount;
    amount = r2(amount);
    if (!amount) continue;
    let desc = map.desc != null ? String(get(r, 'desc') ?? '') : '';
    if (!desc.trim()) {
      const usedCols = new Set(Object.values(map));
      desc = r.filter((c, i) => !usedCols.has(i) && typeof c === 'string' && /[a-z]/i.test(c)).join(' ');
    }
    const bal = parseNum(get(r, 'balance'), decimal);
    out.push({ date, desc: desc.replace(/\s+/g, ' ').trim(), amount, balance: isNaN(bal) ? null : r2(bal) });
  }
  return { rows: out, skipped };
}

// Saldo final do extrato: o saldo da linha mais recente (descobre se o ficheiro vem do mais antigo para o mais recente)
export function anchorFrom(list) {
  const withBal = list.filter((r) => r.balance != null);
  if (!withBal.length) return null;
  let asc = 0;
  let desc = 0;
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1];
    const b = list[i];
    if (a.balance == null || b.balance == null) continue;
    if (Math.abs(a.balance + b.amount - b.balance) < 0.011) asc++;
    if (Math.abs(b.balance + a.amount - a.balance) < 0.011) desc++;
  }
  const newestFirst = asc !== desc ? desc > asc : list[0].date > list[list.length - 1].date;
  const maxDate = withBal.reduce((m, r) => (r.date > m ? r.date : m), '');
  const same = withBal.filter((r) => r.date === maxDate);
  const r = newestFirst ? same[0] : same[same.length - 1];
  return { value: r.balance, date: maxDate };
}

// ---------- Plano de importação ----------
export function planImport(accountId, rows, anchor) {
  const all = Object.values(store.data.tx).filter((t) => t.accountId === accountId);
  const keys = new Set(all.filter((t) => t.importKey).map((t) => t.importKey));
  const live = all.filter((t) => !t.deleted);
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const minDate = sorted[0]?.date || '';
  const maxDate = sorted[sorted.length - 1]?.date || '';
  const cands = live.filter((t) => !t.confirmed && t.date >= addDays(minDate, -10) && t.date <= addDays(maxDate, 7));
  const confirmed = live.filter((t) => t.confirmed && t.date >= minDate && t.date <= maxDate);
  const used = new Set();
  const claimed = new Set();
  const occ = {};
  const news = [];
  const matches = [];
  let dupes = 0;
  for (const row of sorted) {
    const base = `${row.date}|${row.amount.toFixed(2)}|${norm(row.desc).slice(0, 40)}`;
    const n = (occ[base] = (occ[base] || 0) + 1) - 1;
    const key = `${base}|${n}`;
    if (keys.has(key)) { dupes++; continue; }
    // já importado antes por outro formato (ex.: PDF e depois CSV)
    const twin = confirmed.find((t) => !claimed.has(t.id) && t.date === row.date && r2(t.amount) === row.amount);
    if (twin) { claimed.add(twin.id); dupes++; continue; }
    let best = null;
    for (const c of cands) {
      if (used.has(c.id)) continue;
      const d = Math.abs(daysBetween(c.date, row.date));
      let score;
      if (r2(c.amount) === row.amount && d <= 4) score = d;
      else if (c.source === 'recurring' && Math.sign(c.amount) === Math.sign(row.amount) && d <= 7 && Math.abs(c.amount - row.amount) <= Math.max(5, Math.abs(c.amount) * 0.25))
        score = 10 + d + Math.abs(c.amount - row.amount) / 100;
      else continue;
      if (!best || score < best.score) best = { c, score };
    }
    if (best) {
      used.add(best.c.id);
      matches.push({ tx: best.c, row, key });
    } else news.push({ row, key });
  }
  // registos manuais que deviam aparecer no extrato e não aparecem
  const unmatched = cands.filter((t) => !used.has(t.id) && t.date >= minDate && t.date <= addDays(maxDate, -4));
  return { accountId, news, matches, dupes, unmatched, anchor, minDate, maxDate, count: rows.length };
}

// Grava a importação. Devolve os ids dos movimentos novos.
export function applyImport(plan, { remove = [], importMap = null } = {}) {
  const now = Date.now();
  const acc = account(plan.accountId);
  const ids = [];
  store.batch(() => {
    for (const { tx, row, key } of plan.matches) {
      store.put('tx', { ...tx, date: row.date, amount: row.amount, desc: row.desc, confirmed: true, importKey: key });
      if (tx.categoryId && row.desc) learnRule(row.desc, tx.categoryId);
    }
    for (const { row, key } of plan.news) {
      const g = guessCategory(row.desc, row.amount);
      const id = 'i' + hash(plan.accountId + key);
      store.put('tx', { id, accountId: plan.accountId, date: row.date, amount: row.amount, desc: row.desc, categoryId: g?.categoryId || '', source: 'import', confirmed: true, importKey: key, createdAt: now });
      ids.push(id);
    }
    // transferências entre contas próprias: mesmo valor com sinal contrário noutra conta
    for (const id of ids) {
      const t = store.get('tx', id);
      if (t.categoryId && t.categoryId !== 'transferencia') continue;
      const twin = store.list('tx').find((o) => o.accountId !== t.accountId && r2(o.amount) === -t.amount && Math.abs(daysBetween(o.date, t.date)) <= 3 && (!o.categoryId || o.categoryId === 'transferencia'));
      if (twin) {
        store.put('tx', { ...t, categoryId: 'transferencia' });
        if (twin.categoryId !== 'transferencia') store.put('tx', { ...twin, categoryId: 'transferencia', aiCat: false });
      }
    }
    for (const id of remove) store.remove('tx', id);
    if (acc) {
      const p = { lastImport: !acc.lastImport || plan.maxDate > acc.lastImport ? plan.maxDate : acc.lastImport };
      if (plan.anchor && (!acc.anchor?.date || plan.anchor.date >= acc.anchor.date)) p.anchor = { value: plan.anchor.value, date: plan.anchor.date, kind: 'import', ts: now };
      if (importMap) p.importMap = importMap;
      store.put('accounts', { ...acc, ...p });
    }
  });
  return ids;
}
