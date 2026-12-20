// Utilitários gerais: escaping, datas, dinheiro, texto.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const fd = (form) => Object.fromEntries(new FormData(form));

// ---------- Datas (sempre em hora local, formato YYYY-MM-DD) ----------
const z = (n) => String(n).padStart(2, '0');
export const ymd = (d = new Date()) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
export const parseYmd = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (s, n) => {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
export const daysBetween = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000);
export const fmtDate = (s, opts = { day: 'numeric', month: 'short' }) => parseYmd(s).toLocaleDateString('pt-PT', opts);
const DOW = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export function relDay(s) {
  const d = daysBetween(ymd(), s);
  if (d === 0) return 'Hoje';
  if (d === -1) return 'Ontem';
  if (d === 1) return 'Amanhã';
  if (d > -7 && d < 0) return DOW[parseYmd(s).getDay()];
  return fmtDate(s, { weekday: 'short', day: 'numeric', month: 'short' });
}

// Meses no formato YYYY-MM
export const ym = (s = ymd()) => s.slice(0, 7);
export const addMonths = (m, n) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + n, 1);
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}`;
};
export const daysInMonth = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo, 0).getDate();
};
export const monthLabel = (m, short = false) => {
  const [y, mo] = m.split('-').map(Number);
  const s = new Date(y, mo - 1, 1).toLocaleDateString('pt-PT', { month: short ? 'short' : 'long', year: short ? undefined : 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

// ---------- Dinheiro ----------
const EUR = new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' });
const EUR0 = new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const eur = (n, round = false) => (round ? EUR0 : EUR).format(r2(n) || 0);
export const eurS = (n, round = false) => (n > 0 ? '+' : n < 0 ? '−' : '') + eur(Math.abs(n), round);
// "12,5" / "12.50" / "1 234,56" (introduzido pelo utilizador) -> número
export function parseInput(s) {
  s = String(s ?? '').replace(/[\s€\u00a0]/g, '');
  if (!s) return NaN;
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else s = s.replace(',', '.');
  return Number(s);
}
export const inputNum = (n) => (n || n === 0 ? String(r2(n)).replace('.', ',') : '');

// ---------- Texto ----------
export const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9& ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Hash determinístico (ids estáveis entre dispositivos)
export function hash(s) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

export const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
