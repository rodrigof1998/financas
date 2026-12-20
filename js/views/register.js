// Registo rápido: valor no teclado numérico + um toque na categoria = gravado.
import { store } from '../store.js';
import { esc, ymd, ym, eur, r2, parseInput, inputNum, relDay } from '../util.js';
import * as F from '../finance.js';
import { toast, openSheet } from '../ui.js';
import { catButtons, pickAccount, accountSheet } from '../sheets.js';

const s = { amount: '', type: 'out', accountId: '', date: ymd(), note: '', desc: '', noteOpen: false };

function reset() {
  Object.assign(s, { amount: '', type: 'out', date: ymd(), note: '', desc: '', noteOpen: false });
}

// Pré-preenchimento por link: #/registar?valor=12,50&desc=Continente&tipo=receita (atalhos do iPhone)
function consumeParams() {
  const q = location.hash.split('?')[1];
  if (!q) return;
  const p = new URLSearchParams(q);
  const v = parseInput(p.get('valor') || p.get('v') || '');
  if (v) s.amount = inputNum(Math.abs(v));
  const d = (p.get('desc') || p.get('m') || '').trim();
  if (d) s.desc = d;
  if (/^(r|in|receita)/i.test(p.get('tipo') || '')) s.type = 'in';
  const conta = (p.get('conta') || '').trim().toLowerCase();
  if (conta) {
    const a = F.accounts().find((x) => x.name.toLowerCase().includes(conta) || F.bankShort(x.bank).toLowerCase() === conta);
    if (a) s.accountId = a.id;
  }
  history.replaceState(null, '', '#/registar');
}

function press(k) {
  let a = s.amount;
  if (k === 'del') a = a.slice(0, -1);
  else if (k === ',') { if (!a.includes(',')) a = (a || '0') + ','; }
  else {
    const [int, dec] = a.split(',');
    if (dec !== undefined && dec.length >= 2) return;
    if (dec === undefined && int.replace(/^0+/, '').length >= 7) return;
    a = a === '0' ? k : a + k;
  }
  s.amount = a;
  const el = document.getElementById('amt');
  if (el) {
    el.innerHTML = amountHtml();
    el.classList.remove('shake');
  }
  highlight();
}
const amountHtml = () => (s.amount ? `${esc(s.amount)}<small> €</small>` : '<span class="muted">0<small> €</small></span>');

function suggested() {
  if (s.desc) {
    const g = F.guessCategory(s.desc, s.type === 'out' ? -1 : 1);
    if (g) return g.categoryId;
  }
  return F.suggestQuick(s.type, parseInput(s.amount) || 0);
}
// Realça a categoria provável sem redesenhar o ecrã (as posições não mudam)
function highlight() {
  const sug = suggested();
  document.querySelectorAll('.reg .cat').forEach((b) => b.classList.toggle('sug', b.dataset.id === sug));
}

function save(categoryId, ctx) {
  const v = parseInput(s.amount);
  if (!(v > 0)) {
    const el = document.getElementById('amt');
    el?.classList.remove('shake');
    void el?.offsetWidth;
    el?.classList.add('shake');
    return toast('Escreve primeiro o valor');
  }
  const acc = F.account(s.accountId) || F.defaultAccount();
  const amount = r2(s.type === 'out' ? -v : v);
  const t = store.put('tx', {
    accountId: acc.id, date: s.date || ymd(), amount, categoryId, note: s.note.trim(), desc: s.desc,
    source: 'manual', confirmed: false, by: store.config.me, createdAt: Date.now(),
  });
  if (s.desc) F.learnRule(s.desc, categoryId);
  store.setConfig({ lastAccount: acc.id });
  const c = F.cat(categoryId);
  let extra = '';
  if (c?.budget && c.kind === 'out') {
    const spent = F.stats(ym(t.date)).byCat[categoryId] || 0;
    const p = Math.round((spent / c.budget) * 100);
    if (p >= 80) extra = ` · ${p >= 100 ? '⚠️ ' : ''}${p}% do orçamento`;
  }
  const undo = { ...s };
  reset();
  ctx.rerender();
  toast(`${c?.emoji || ''} ${c?.name || ''} · ${eur(v)}${extra}`, 4000, {
    label: 'Desfazer',
    onClick: () => {
      store.remove('tx', t.id);
      Object.assign(s, undo);
      ctx.rerender();
    },
  });
}

function moreSheet(ctx) {
  const api = openSheet({
    title: 'Categoria',
    body: () => `<div class="cat-grid compact">${catButtons(s.type, '')}</div>`,
    onClick(act, el) {
      if (act !== 'pick-cat') return;
      api.close();
      save(el.dataset.id, ctx);
    },
  });
}

export default {
  title: 'Registar',
  render() {
    consumeParams();
    const accs = F.accounts();
    if (!accs.length) {
      return `<section class="card hint"><h3>Bem-vindos 👋</h3>
        <p>Para começar, cria as contas de cada um (ex.: CGD, ActivoBank, Revolut, Trade Republic). Depois registar uma despesa é: <b>valor + 1 toque</b>.</p>
        <button type="button" class="btn block" data-act="new-acc">Adicionar conta</button>
        <a class="btn secondary block" href="#/definicoes">Mudar nomes das pessoas</a></section>`;
    }
    const acc = F.account(s.accountId) || F.defaultAccount();
    s.accountId = acc.id;
    const sug = suggested();
    let order = F.catOrder(s.type);
    let top = order.slice(0, 7);
    if (sug && !top.some((c) => c.id === sug)) top = [...top.slice(0, 6), F.cat(sug)];
    const today = F.txList({ month: ym() }).filter((t) => t.date === ymd() && F.txKind(t) === 'out');
    const st = F.stats(ym());
    const budget = F.categories().filter((c) => c.kind === 'out').reduce((a, c) => a + (Number(c.budget) || 0), 0);
    const review = F.needsReview().length;
    return `<div class="reg">
      <div class="seg type-seg">${['out', 'in'].map((k) => `<button type="button" data-act="type" data-k="${k}" class="${s.type === k ? 'on' : ''}">${k === 'out' ? 'Despesa' : 'Receita'}</button>`).join('')}</div>
      <button type="button" id="amt" class="amount ${s.type}" data-act="clear" aria-label="Valor (toca para limpar)">${amountHtml()}</button>
      ${s.desc ? `<p class="small muted center ellip">${esc(s.desc)}</p>` : ''}
      <div class="reg-meta">
        <button type="button" class="chip" data-act="acc">${F.bankIcon(acc.bank)} ${esc(acc.name)}</button>
        <label class="chip date-chip">📅 ${relDay(s.date)}<input type="date" data-act="date" value="${s.date}" max="${ymd()}"></label>
        <button type="button" class="chip ${s.note ? 'on' : ''}" data-act="note">✎ ${s.note ? esc(s.note.slice(0, 14)) : 'Nota'}</button>
      </div>
      ${s.noteOpen ? `<input id="noteIn" class="note-in" value="${esc(s.note)}" placeholder="Nota (opcional)" autocomplete="off">` : ''}
      <div class="cat-grid">${top
        .map((c) => `<button type="button" class="cat ${c.id === sug ? 'sug' : ''}" data-act="cat" data-id="${c.id}"><span class="emoji">${c.emoji}</span><span class="cname">${esc(c.name)}</span></button>`)
        .join('')}<button type="button" class="cat" data-act="more"><span class="emoji">⋯</span><span class="cname">Mais</span></button></div>
      <div class="keypad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', 'del']
        .map((k) => `<button type="button" data-act="key" data-k="${k}">${k === 'del' ? '⌫' : k}</button>`)
        .join('')}</div>
      <p class="small muted center reg-foot">Hoje ${eur(-F.sum(today, (t) => t.amount))} · ${esc(new Date().toLocaleDateString('pt-PT', { month: 'long' }))} ${eur(st.out, true)}${budget ? ` de ${eur(budget, true)}` : ''}${review ? ` · <a href="#/movimentos">${review} por rever</a>` : ''}</p>
    </div>`;
  },
  onClick(act, el, ctx) {
    if (act === 'key') press(el.dataset.k);
    else if (act === 'clear') { s.amount = ''; s.desc = ''; ctx.rerender(); }
    else if (act === 'type') { s.type = el.dataset.k; ctx.rerender(); }
    else if (act === 'cat') save(el.dataset.id, ctx);
    else if (act === 'more') moreSheet(ctx);
    else if (act === 'acc') pickAccount(s.accountId, (id) => { s.accountId = id; store.setConfig({ lastAccount: id }); ctx.rerender(); });
    else if (act === 'note') {
      s.noteOpen = !s.noteOpen;
      ctx.rerender();
      if (s.noteOpen) document.getElementById('noteIn')?.focus();
    } else if (act === 'new-acc') accountSheet();
  },
  onInput(el) {
    if (el.id === 'noteIn') s.note = el.value;
  },
  onChange(el, ctx) {
    if (el.dataset.act === 'date' && el.value) { s.date = el.value; ctx.rerender(); }
    if (el.id === 'noteIn') { s.note = el.value; }
  },
  // teclado físico (computador)
  onKey(e) {
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === ',' || e.key === '.') press(',');
    else if (e.key === 'Backspace') press('del');
    else return false;
    return true;
  },
};
