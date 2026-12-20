// Lógica de finanças: categorias, contas e saldos, despesas fixas, regras de categorização e estatísticas.
import { store } from './store.js';
import { ymd, ym, addDays, addMonths, daysInMonth, norm, hash, r2, sum } from './util.js';

// ---------- Bancos ----------
export const BANKS = ['Caixa Geral de Depósitos', 'ActivoBank', 'Revolut', 'Trade Republic', 'Millennium BCP', 'Santander', 'Novo Banco', 'Moey', 'Outro banco', 'Dinheiro'];
const BANK_SHORT = { 'Caixa Geral de Depósitos': 'CGD', 'Millennium BCP': 'Millennium' };
export const bankShort = (b) => BANK_SHORT[b] || b || '';
export const bankIcon = (b) => (b === 'Dinheiro' ? '💶' : b === 'Trade Republic' ? '📈' : b === 'Revolut' ? '💳' : '🏦');

// ---------- Categorias ----------
// kind: out = despesa, in = receita, transfer = entre contas próprias (não conta), save = poupança/investimento
const DEFAULT_CATS = [
  ['supermercado', '🛒', 'Supermercado', 'out'],
  ['restauracao', '🍽️', 'Restaurantes', 'out'],
  ['casa', '🏠', 'Casa', 'out'],
  ['contas', '💡', 'Contas', 'out'],
  ['transportes', '🚗', 'Transportes', 'out'],
  ['saude', '💊', 'Saúde', 'out'],
  ['compras', '🛍️', 'Compras', 'out'],
  ['lazer', '🎉', 'Lazer', 'out'],
  ['subscricoes', '📺', 'Subscrições', 'out'],
  ['viagens', '✈️', 'Viagens', 'out'],
  ['educacao', '📚', 'Educação', 'out'],
  ['animais', '🐾', 'Animais', 'out'],
  ['presentes', '🎁', 'Presentes', 'out'],
  ['impostos', '🏛️', 'Impostos e taxas', 'out'],
  ['outros', '📦', 'Outros', 'out'],
  ['salario', '💼', 'Salário', 'in'],
  ['reembolsos', '↩️', 'Reembolsos', 'in'],
  ['rendimentos', '💰', 'Outros rendimentos', 'in'],
  ['transferencia', '🔁', 'Transferência', 'transfer'],
  ['poupanca', '📈', 'Poupança', 'save'],
];
const DEF_IDS = new Set(DEFAULT_CATS.map((c) => c[0]));
export const KIND_LABEL = { out: 'Despesa', in: 'Receita', transfer: 'Transferência entre contas', save: 'Poupança / investimento' };
export const UNCAT = { id: '', emoji: '❔', name: 'Por categorizar', kind: 'out' };

let catCache = null;
store.subscribe(() => (catCache = null));
export function categories(all = false) {
  if (!catCache) {
    const out = [];
    DEFAULT_CATS.forEach(([id, emoji, name, kind], i) => {
      const o = store.data.categories[id];
      if (o?.deleted) return;
      out.push({ emoji, name, kind, order: i, ...(o || {}), id });
    });
    for (const c of store.list('categories')) if (!DEF_IDS.has(c.id)) out.push({ order: 50, ...c });
    catCache = out.sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name));
  }
  return all ? catCache : catCache.filter((c) => !c.hidden);
}
export const cat = (id) => (id && categories(true).find((c) => c.id === id)) || null;
export const catOrUncat = (id) => cat(id) || UNCAT;
export const isDefaultCat = (id) => DEF_IDS.has(id);
const excludedKind = (k) => k === 'transfer' || k === 'save';
// tipo efetivo de um movimento
export function txKind(t) {
  const c = cat(t.categoryId);
  return c ? c.kind : t.amount < 0 ? 'out' : 'in';
}

// ---------- Pessoas e contas ----------
export const people = () => store.settings.people || ['Pessoa 1', 'Pessoa 2'];
export const ownerName = (o) => (o === 'both' ? 'Conjunta' : people()[Number(o) || 0]);
export const accounts = () => store.list('accounts').sort((a, b) => String(a.owner).localeCompare(String(b.owner)) || (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name));
export const account = (id) => store.get('accounts', id);
export const accLabel = (a) => (a ? `${a.name}` : 'Sem conta');
export function defaultAccount() {
  const accs = accounts();
  const last = account(store.config.lastAccount);
  if (last) return last;
  return accs.find((a) => a.owner === store.config.me && a.bank !== 'Trade Republic') || accs[0] || null;
}

export const txOf = (accountId) => store.list('tx').filter((t) => t.accountId === accountId);

// Saldo estimado = último saldo conhecido (extrato ou acerto manual) + movimentos que ainda não estavam nele
function included(t, a) {
  if (!a.date || t.date > a.date) return false;
  if (a.kind === 'import') return !!t.confirmed;
  return !!t.confirmed || (t.createdAt || 0) <= (a.ts || 0);
}
export function balance(acc, txs = txOf(acc.id)) {
  const a = acc.anchor || { value: 0, date: '', kind: 'manual' };
  const stale = a.kind === 'import' && a.date ? addDays(a.date, -15) : '';
  let v = Number(a.value) || 0;
  for (const t of txs) {
    if (included(t, a)) continue;
    if (stale && !t.confirmed && t.date < stale) continue; // registo antigo que nunca apareceu no extrato
    v += t.amount;
  }
  return r2(v);
}
// Registos manuais/fixos ainda não confirmados pelo extrato
export function unconfirmed(acc) {
  if (!acc.lastImport) return [];
  return txOf(acc.id).filter((t) => !t.confirmed);
}

// ---------- Despesas e receitas fixas ----------
const pad = (n) => String(n).padStart(2, '0');
const recDate = (r, m) => `${m}-${pad(Math.min(Number(r.day) || 1, daysInMonth(m)))}`;
const recApplies = (r, m) => r.freq !== 'y' || Number(m.slice(5)) === Number(r.month || 1);

export function runRecurring() {
  const today = ymd();
  const cur = ym(today);
  store.batch(() => {
    for (const r of store.list('recurring')) {
      if (r.active === false || !r.accountId) continue;
      let m = r.genUntil ? addMonths(r.genUntil, 1) : r.start || cur;
      let last = r.genUntil || '';
      for (let guard = 0; m <= cur && guard < 36; guard++) {
        if (recApplies(r, m)) {
          const date = recDate(r, m);
          if (date > today) break;
          const id = `r_${r.id}_${m}`;
          if (!store.raw('tx', id)) {
            store.put('tx', {
              id, accountId: r.accountId, date, amount: r2(r.amount), categoryId: r.categoryId || '', note: r.name,
              source: 'recurring', recurringId: r.id, confirmed: false, createdAt: Date.now(),
            });
          }
        }
        last = m;
        m = addMonths(m, 1);
      }
      if (last && last !== r.genUntil) store.put('recurring', { ...r, genUntil: last });
    }
  });
}
// Fixas que ainda vão cair este mês
export function pendingRecurring(m = ym()) {
  const today = ymd();
  return store.list('recurring').filter((r) => {
    if (r.active === false || !recApplies(r, m)) return false;
    if ((r.start || '') > m) return false;
    const d = recDate(r, m);
    return d > today && !store.raw('tx', `r_${r.id}_${m}`);
  });
}
export const nextRecurringDate = (r) => {
  let m = ym();
  for (let i = 0; i < 13; i++, m = addMonths(m, 1)) if (recApplies(r, m) && recDate(r, m) >= ymd() && (r.start || '') <= m) return recDate(r, m);
  return '';
};

// ---------- Regras de categorização ----------
const NOISE = new Set(
  'compra compras pag pagamento pagto pgto trf transf transferencia trans dd debito direto mb way mbway ref ent cartao card visa mastercard maestro contactless apple google pay pos tpa sepa de da do dos das em para p com a o e via n nr num lda sa unipessoal pt www com http https net to from payment purchase'.split(' ')
);
export function merchantKey(desc) {
  return norm(desc)
    .split(' ')
    .filter((w) => w.length > 1 && !/\d/.test(w) && !NOISE.has(w))
    .slice(0, 3)
    .join(' ');
}

// Descritivo do banco legível: "COMPRA 4589 CONTINENTE BOM DIA LISBOA" -> "Continente Bom Dia Lisboa"
export function prettyDesc(desc) {
  const words = String(desc || '')
    .replace(/[*#_/\\]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !/\d{3,}/.test(w) && !NOISE.has(norm(w)));
  const s = words.join(' ').trim();
  if (!s) return String(desc || '');
  return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase()) : s;
}

const KW = [
  ['contas', 'galp energia|edp comercial|edp |endesa|iberdrola|goldenergy|epal|smas|aguas de|indaqua|gas natural|meo |nos comunicacoes|nos sgps|vodafone|digi |nowo|uzo|woo |altice'],
  ['supermercado', 'continente|pingo doce|lidl|aldi|mercadona|auchan|minipreco|intermarche|spar |froiz|meu super|amanhecer|apolonia|coviran|el corte ingles super'],
  ['restauracao', 'restaurante|rest |cafe|pastelaria|padaria|confeitaria|mcdonald|burger king|kfc|telepizza|pizza hut|h3 |vitaminas|starbucks|glovo|uber eats|bolt food|too good|tasca|cervejaria|sushi|snack bar|taberna|churrasqueira|domino'],
  ['transportes', 'galp|repsol|cepsa|prio |shell|bp |via verde|brisa|portagem|ascendi|comboios|metro|carris|stcp|fertagus|transtejo|uber|bolt|free now|emel|saba |empark|navegante|andante|gasolin|combustiv|oficina|pneus|norauto|midas'],
  ['casa', 'renda|condominio|prestacao|credito habitacao|ikea|leroy merlin|aki |maxmat|bricomarche|conforama|jysk|zara home|seguro casa'],
  ['saude', 'farmacia|wells|cuf |hospital|clinica|luz saude|lusiadas|dentist|medicare|multicare|medis|optica|laboratorio|germano de sousa|unilabs'],
  ['subscricoes', 'netflix|spotify|disney|hbo|max com|apple com|icloud|google|youtube|amazon prime|prime video|dazn|sport tv|chatgpt|openai|patreon|playstation|xbox|nintendo|anthropic|claude ai|microsoft|adobe'],
  ['compras', 'zara|primark|h&m|pull bear|bershka|mango|fnac|worten|amazon|decathlon|sport zone|radio popular|mediamarkt|shein|aliexpress|temu|el corte ingles|parfois|sephora|perfumes|normal |tiger|action |kiko'],
  ['lazer', 'cinema|cinemas|uci |ticketline|bol pt|blueticket|ginasio|fitness|holmes place|solinca|gym|museu|teatro|bowling|steam'],
  ['viagens', 'booking|airbnb|ryanair|easyjet|tap air|hotel|vueling|transavia|flixbus|rede expressos|hostel|expedia'],
  ['educacao', 'escola|colegio|universidade|propinas|livraria|bertrand|wook|udemy|coursera'],
  ['animais', 'veterinari|zooplus|tiendanimal|kiwoko|petshop|pet shop'],
  ['impostos', 'autoridade tributaria|financas|iuc |imi |seguranca social|seg social|multa|coima|imposto|comissao|manutencao de conta|manutencao conta|despesas de manutencao'],
  ['salario', 'vencimento|ordenado|salario|remuneracao|payroll|salary'],
  ['rendimentos', 'juros|interest|dividend|cashback|saveback'],
  ['transferencia', 'top up|topup|carregamento revolut|transferencia entre contas|own account'],
];
// o texto é comparado com espaços à volta: "edp " exige palavra completa
const KW_RE = KW.map(([id, s]) => [id, new RegExp(`(?:^| )(?:${s})`)]);

let ruleMap = null;
store.subscribe(() => (ruleMap = null));
function rules() {
  if (!ruleMap) {
    ruleMap = new Map();
    for (const r of store.list('rules')) if (r.key && cat(r.categoryId)) ruleMap.set(r.key, r.categoryId);
  }
  return ruleMap;
}
// Devolve { categoryId, how } ou null
export function guessCategory(desc, amount) {
  const key = merchantKey(desc);
  const rm = rules();
  if (key) {
    const toks = key.split(' ');
    for (let n = toks.length; n >= 1; n--) {
      const k = toks.slice(0, n).join(' ');
      if (rm.has(k)) return { categoryId: rm.get(k), how: 'rule' };
    }
    // regras aprendidas que começam pela mesma palavra e concordam entre si
    const same = [...rm.entries()].filter(([k]) => k.split(' ')[0] === toks[0]).map(([, c]) => c);
    if (same.length && same.every((c) => c === same[0]) && toks[0].length > 3) return { categoryId: same[0], how: 'rule' };
  }
  const n = ` ${norm(desc)} `;
  for (const [id, re] of KW_RE) {
    if (!re.test(n) || !cat(id)) continue;
    if (id === 'salario' && amount < 0) continue;
    if (id === 'rendimentos' && amount < 0) continue;
    return { categoryId: id, how: 'kw' };
  }
  return null;
}
export function learnRule(desc, categoryId) {
  const key = merchantKey(desc);
  if (!key || !categoryId) return;
  const id = 'k' + hash(key);
  const cur = store.get('rules', id);
  if (cur && cur.categoryId === categoryId) return;
  store.put('rules', { id, key, categoryId });
}

// ---------- Sugestões no registo rápido ----------
export function catOrder(type) {
  const kinds = type === 'in' ? ['in'] : ['out', 'save'];
  const list = categories().filter((c) => kinds.includes(c.kind));
  const since = addDays(ymd(), -90);
  const freq = {};
  for (const t of store.list('tx')) if (t.source === 'manual' && t.date >= since && t.categoryId) freq[t.categoryId] = (freq[t.categoryId] || 0) + 1;
  return list.sort((a, b) => (freq[b.id] || 0) - (freq[a.id] || 0) || a.order - b.order);
}
export function suggestQuick(type, amount, hour = new Date().getHours()) {
  const since = addDays(ymd(), -120);
  const score = {};
  for (const t of store.list('tx')) {
    if (t.source !== 'manual' || t.date < since || !t.categoryId || (type === 'in') !== t.amount > 0) continue;
    let w = 1;
    const h = t.createdAt ? new Date(t.createdAt).getHours() : -9;
    if (Math.abs(h - hour) <= 1) w += 2;
    if (amount > 0 && Math.abs(Math.abs(t.amount) - amount) <= amount * 0.3) w += 2;
    score[t.categoryId] = (score[t.categoryId] || 0) + w;
  }
  const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= 3 ? best[0] : null;
}

// ---------- Estatísticas ----------
function ownerOf() {
  const m = {};
  for (const a of store.list('accounts')) m[a.id] = a.owner;
  return m;
}
// filter: { month, person ('all'|0|1), accountId, categoryId ('' = todos, '-' = por categorizar), q }
export function txList(f = {}) {
  const own = f.person !== undefined && f.person !== 'all' ? ownerOf() : null;
  const q = f.q ? norm(f.q) : '';
  return store
    .list('tx')
    .filter((t) => {
      if (f.month && t.date.slice(0, 7) !== f.month) return false;
      if (own && String(own[t.accountId]) !== String(f.person)) return false;
      if (f.accountId && t.accountId !== f.accountId) return false;
      if (f.categoryId === '-' ? t.categoryId && !t.aiCat : f.categoryId && t.categoryId !== f.categoryId) return false;
      if (q && !norm(`${t.note || ''} ${t.desc || ''} ${catOrUncat(t.categoryId).name}`).includes(q)) return false;
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));
}

export function stats(month, person = 'all') {
  const s = { in: 0, out: 0, save: 0, byCat: {}, inByCat: {}, count: 0 };
  for (const t of txList({ month, person })) {
    const k = txKind(t);
    s.count++;
    if (k === 'transfer') continue;
    if (k === 'save') { s.save -= t.amount; continue; }
    const id = t.categoryId || '';
    if (k === 'out') {
      s.out -= t.amount;
      s.byCat[id] = (s.byCat[id] || 0) - t.amount;
    } else {
      s.in += t.amount;
      s.inByCat[id] = (s.inByCat[id] || 0) + t.amount;
    }
  }
  for (const k of ['in', 'out', 'save']) s[k] = r2(s[k]);
  return s;
}

// Média mensal de gasto por categoria nos últimos n meses completos
export function averages(n = 3, person = 'all') {
  const acc = {};
  let m = ym();
  let months = 0;
  for (let i = 0; i < n; i++) {
    m = addMonths(m, -1);
    const s = stats(m, person);
    if (!s.count) continue;
    months++;
    for (const [id, v] of Object.entries(s.byCat)) acc[id] = (acc[id] || 0) + v;
  }
  const out = {};
  for (const [id, v] of Object.entries(acc)) out[id] = months ? r2(v / months) : 0;
  return { avg: out, months };
}

export function budgetLevel(spent, budget) {
  if (!budget) return '';
  const p = spent / budget;
  return p >= 1 ? 'danger' : p >= 0.8 ? 'warn' : 'ok';
}

// Deteta pagamentos que se repetem todos os meses (para sugerir como fixas)
export function detectRecurring() {
  const cur = ym();
  const from = addMonths(cur, -4);
  const groups = {};
  for (const t of store.list('tx')) {
    const kind = txKind(t);
    if (t.source === 'recurring' || t.recurringId || kind === 'transfer' || (t.amount >= 0 && kind !== 'in')) continue;
    const m = t.date.slice(0, 7);
    if (m < from || m >= cur) continue;
    const k = merchantKey(t.desc || t.note);
    if (!k) continue;
    (groups[`${t.accountId}|${k}`] ||= []).push(t);
  }
  const existing = store.list('recurring').map((r) => merchantKey(r.name));
  const out = [];
  for (const [gk, list] of Object.entries(groups)) {
    const months = new Set(list.map((t) => t.date.slice(0, 7)));
    if (months.size < 2 || list.length > months.size * 1.5) continue;
    const amts = list.map((t) => Math.abs(t.amount)).sort((a, b) => a - b);
    if (amts[amts.length - 1] > amts[0] * 1.25 + 1) continue;
    const key = gk.split('|')[1];
    if (existing.includes(key)) continue;
    const last = list.sort((a, b) => b.date.localeCompare(a.date))[0];
    const days = list.map((t) => Number(t.date.slice(8))).sort((a, b) => a - b);
    out.push({
      key, name: last.note || last.desc, amount: r2(Math.sign(last.amount) * amts[Math.floor(amts.length / 2)]), day: days[Math.floor(days.length / 2)],
      categoryId: last.categoryId || '', accountId: last.accountId, months: months.size,
    });
  }
  return out.sort((a, b) => a.amount - b.amount);
}

// ---------- Objetivos ----------
export function goalSaved(g) {
  if (g.accountId) {
    const a = account(g.accountId);
    return a ? Math.max(0, balance(a)) : 0;
  }
  return r2(g.saved || 0);
}

// Movimentos que precisam de atenção (sem categoria ou categorizados pela IA e não revistos)
export const needsReview = () => store.list('tx').filter((t) => !t.categoryId || t.aiCat);

export { sum };
