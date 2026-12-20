// Lista de movimentos por mês, com filtros e revisão de categorias.
import { esc, ym, addMonths, monthLabel, eur, eurS, relDay } from '../util.js';
import * as F from '../finance.js';
import { options } from '../ui.js';
import { txSheet, reviewSheet } from '../sheets.js';

const f = { month: ym(), person: 'all', accountId: '', categoryId: '', q: '' };
export function filterTo(p) {
  Object.assign(f, { accountId: '', categoryId: '', q: '' }, p);
}

export default {
  title: 'Movimentos',
  actions: () => '<button type="button" class="icon-btn" data-act="new" aria-label="Novo movimento">＋</button>',
  render() {
    const review = F.needsReview().length;
    const list = F.txList(f);
    const st = { in: 0, out: 0 };
    for (const t of list) {
      const k = F.txKind(t);
      if (k === 'out') st.out -= t.amount;
      else if (k === 'in') st.in += t.amount;
    }
    const days = {};
    for (const t of list) (days[t.date] ||= []).push(t);
    const accs = new Map(F.accounts().map((a) => [a.id, a]));
    const ppl = F.people();
    return `
      ${review ? `<button type="button" class="card banner" data-act="review"><span class="grow">❔ <b>${review}</b> movimento${review > 1 ? 's' : ''} por categorizar/rever</span><span>Rever ›</span></button>` : ''}
      <div class="month-nav">
        <button type="button" class="icon-btn" data-act="prev" aria-label="Mês anterior">‹</button>
        <b>${monthLabel(f.month)}</b>
        <button type="button" class="icon-btn" data-act="next" aria-label="Mês seguinte" ${f.month >= ym() ? 'disabled' : ''}>›</button>
      </div>
      <div class="chips">${[['all', 'Todos'], [0, ppl[0]], [1, ppl[1]]].map(([v, l]) => `<button type="button" class="chip ${String(f.person) === String(v) ? 'on' : ''}" data-act="person" data-v="${v}">${esc(l)}</button>`).join('')}</div>
      <div class="grid2 filters">
        <select data-f="accountId">${options([['', 'Todas as contas'], ...F.accounts().map((a) => [a.id, a.name])], f.accountId)}</select>
        <select data-f="categoryId">${options([['', 'Todas as categorias'], ['-', '❔ Por categorizar'], ...F.categories(true).map((c) => [c.id, `${c.emoji} ${c.name}`])], f.categoryId)}</select>
      </div>
      <input type="search" class="search" id="mq" data-f="q" placeholder="Procurar" value="${esc(f.q)}">
      <p class="small muted totals">Entradas <b class="ok-text">${eur(st.in)}</b> · Saídas <b>${eur(st.out)}</b> · ${list.length} movimentos</p>
      ${
        list.length
          ? Object.entries(days)
              .map(([d, txs]) => {
                const tot = F.sum(txs.filter((t) => F.txKind(t) === 'out' || F.txKind(t) === 'in'), (t) => t.amount);
                return `<section class="card list-card"><h3>${relDay(d)} <span class="muted">${eurS(tot)}</span></h3>${txs
                  .map((t) => {
                    const c = F.catOrUncat(t.categoryId);
                    const a = accs.get(t.accountId);
                    const pend = !t.confirmed && a?.lastImport;
                    return `<button type="button" class="row tx" data-act="edit" data-id="${t.id}">
                      <span class="emoji">${c.emoji}</span>
                      <span class="grow"><span class="ellip block">${esc(t.note || (t.desc ? F.prettyDesc(t.desc) : c.name))}</span>
                        <span class="small muted">${esc(c.name)}${t.aiCat ? ' <span class="badge ai">IA</span>' : ''} · ${esc(a?.name || '?')}${t.source === 'recurring' ? ' · ↻' : ''}${pend ? ' · <span title="Ainda não confirmado pelo extrato">◌</span>' : ''}</span></span>
                      <b class="amt ${t.amount > 0 ? 'ok-text' : ''} ${['transfer', 'save'].includes(c.kind) ? 'muted' : ''}">${eurS(t.amount)}</b>
                    </button>`;
                  })
                  .join('')}</section>`;
              })
              .join('')
          : '<div class="empty"><p>Sem movimentos.</p><a class="btn secondary" href="#/registar">Registar</a></div>'
      }
      <p class="small muted center">◌ registado à mão, ainda não visto no extrato · ↻ despesa fixa</p>`;
  },
  onClick(act, el, ctx) {
    if (act === 'new') txSheet();
    else if (act === 'review') reviewSheet();
    else if (act === 'edit') {
      const t = F.txList({}).find((x) => x.id === el.dataset.id);
      if (t) txSheet(t);
    } else if (act === 'prev') { f.month = addMonths(f.month, -1); ctx.rerender(true); }
    else if (act === 'next') { f.month = addMonths(f.month, 1); ctx.rerender(true); }
    else if (act === 'person') { f.person = el.dataset.v === 'all' ? 'all' : Number(el.dataset.v); ctx.rerender(); }
  },
  onChange(el, ctx) {
    if (el.dataset.f && el.tagName === 'SELECT') { f[el.dataset.f] = el.value; ctx.rerender(); }
  },
  onInput(el, ctx) {
    if (el.dataset.f === 'q') { f.q = el.value; ctx.rerender(); }
  },
};
