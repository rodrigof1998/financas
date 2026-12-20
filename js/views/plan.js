// Planear: orçamentos por categoria, despesas/receitas fixas e objetivos de poupança.
import { store } from '../store.js';
import { esc, ym, addMonths, eur, eurS, r2, parseInput, inputNum, fmtDate, monthLabel } from '../util.js';
import * as F from '../finance.js';
import { toast } from '../ui.js';
import { recurringSheet, goalSheet, contributeSheet } from '../sheets.js';

const s = { tab: 'orcamento' };

function setBudget(id, v) {
  const c = F.cat(id);
  if (!c) return;
  store.put('categories', { ...c, budget: v > 0 ? r2(v) : 0 });
}

function budgets() {
  const cats = F.categories().filter((c) => c.kind === 'out');
  const { avg, months } = F.averages(3);
  const cur = F.stats(ym());
  const total = F.sum(cats, (c) => c.budget);
  const avgIn = (() => {
    let t = 0, n = 0;
    for (let i = 1; i <= 3; i++) {
      const st = F.stats(addMonths(ym(), -i));
      if (st.count) { t += st.in; n++; }
    }
    return n ? t / n : 0;
  })();
  return `
    <section class="card hint"><p class="small">Quanto querem gastar por mês em cada categoria. Ao registar, a app avisa quando passam dos 80%.</p>
      ${months ? '<button type="button" class="btn small secondary" data-act="suggest">Preencher com a média dos últimos meses</button>' : ''}</section>
    <section class="card list-card">
      ${cats.map((c) => `<div class="row">
        <span class="emoji">${c.emoji}</span>
        <span class="grow">${esc(c.name)}<br><span class="small muted">${avg[c.id] ? `média ${eur(avg[c.id], true)}` : 'sem histórico'} · este mês ${eur(cur.byCat[c.id] || 0, true)}</span></span>
        <input class="budget-in" inputmode="decimal" data-budget="${c.id}" value="${c.budget ? inputNum(c.budget) : ''}" placeholder="—" aria-label="Orçamento ${esc(c.name)}">
      </div>`).join('')}
    </section>
    <p class="small center">Total orçamentado: <b>${eur(total, true)}</b>${avgIn ? ` · entradas médias ${eur(avgIn, true)}` : ''}</p>`;
}

function fixed() {
  const list = store.list('recurring').sort((a, b) => a.amount - b.amount);
  const sugg = F.detectRecurring();
  const tot = (arr) => F.sum(arr.filter((r) => r.active !== false), (r) => (r.freq === 'y' ? r.amount / 12 : r.amount));
  const row = (r) => {
    const c = F.catOrUncat(r.categoryId);
    const next = F.nextRecurringDate(r);
    return `<button type="button" class="row" data-act="rec" data-id="${r.id}">
      <span class="emoji">${c.emoji}</span>
      <span class="grow">${esc(r.name)}<br><span class="small muted">${r.freq === 'y' ? `anual (${monthLabel(`2026-${String(r.month).padStart(2, '0')}`, true)})` : 'mensal'}, dia ${r.day} · ${esc(F.account(r.accountId)?.name || '?')}${r.active === false ? ' · pausada' : next ? ` · próxima ${fmtDate(next)}` : ''}</span></span>
      <b class="${r.amount > 0 ? 'ok-text' : ''}">${eurS(r.amount)}</b></button>`;
  };
  const outs = list.filter((r) => r.amount < 0);
  const ins = list.filter((r) => r.amount > 0);
  return `
    <section class="card hint"><p class="small">Renda, contas, subscrições, salário… São lançadas sozinhas todos os meses — não têm de as registar.</p></section>
    ${ins.length ? `<section class="card list-card"><h3>Receitas fixas <span class="muted">${eur(tot(ins), true)}/mês</span></h3>${ins.map(row).join('')}</section>` : ''}
    ${outs.length ? `<section class="card list-card"><h3>Despesas fixas <span class="muted">${eur(-tot(outs), true)}/mês</span></h3>${outs.map(row).join('')}</section>` : ''}
    <button type="button" class="btn block" data-act="new-rec">＋ Nova fixa</button>
    ${sugg.length ? `<section class="card list-card"><h3>Parecem fixas (detetadas nos extratos)</h3>${sugg.map((x, i) => `<div class="row">
        <span class="emoji">${F.catOrUncat(x.categoryId).emoji}</span>
        <span class="grow ellip">${esc(x.name)}<br><span class="small muted">~dia ${x.day} · ${x.months} meses</span></span>
        <b>${eurS(x.amount)}</b><button type="button" class="btn small secondary" data-act="add-sugg" data-i="${i}">＋</button></div>`).join('')}</section>` : ''}`;
}

function goals() {
  const list = store.list('goals');
  return `
    ${list.map((g) => {
      const saved = F.goalSaved(g);
      const p = Math.min(100, (saved / g.target) * 100);
      const left = Math.max(0, g.target - saved);
      let per = '';
      if (g.deadline && left > 0) {
        const now = new Date();
        const d = new Date(g.deadline);
        const months = Math.max(1, (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth());
        per = ` · ${eur(left / months, true)}/mês até ${fmtDate(g.deadline, { month: 'short', year: 'numeric' })}`;
      }
      return `<section class="card goal">
        <div class="acc-head"><span class="emoji big">${esc(g.emoji || '🎯')}</span><span class="grow"><b>${esc(g.name)}</b><br><span class="small muted">${eur(saved, true)} de ${eur(g.target, true)}${g.accountId ? ` · conta ${esc(F.account(g.accountId)?.name || '?')}` : ''}</span></span><b>${Math.round(p)}%</b></div>
        <span class="track budget"><span class="fill ${p >= 100 ? 'done' : ''}" style="width:${p}%"></span></span>
        <p class="small muted">${left > 0 ? `Faltam ${eur(left, true)}${per}` : '✓ Objetivo atingido 🎉'}</p>
        <div class="btn-row">${g.accountId ? '' : `<button type="button" class="btn small" data-act="contrib" data-id="${g.id}">＋ Juntar</button>`}<button type="button" class="btn small ghost" data-act="goal" data-id="${g.id}">Editar</button></div>
      </section>`;
    }).join('') || '<section class="card hint"><p class="small">Definam metas (férias, fundo de emergência, carro…) e acompanhem o progresso.</p></section>'}
    <button type="button" class="btn block" data-act="new-goal">＋ Novo objetivo</button>`;
}

let suggCache = [];
export default {
  title: 'Planear',
  render() {
    suggCache = s.tab === 'fixas' ? F.detectRecurring() : [];
    return `<div class="seg">${[['orcamento', 'Orçamento'], ['fixas', 'Fixas'], ['objetivos', 'Objetivos']].map(([k, l]) => `<button type="button" data-act="tab" data-k="${k}" class="${s.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${s.tab === 'fixas' ? fixed() : s.tab === 'objetivos' ? goals() : budgets()}`;
  },
  onClick(act, el, ctx) {
    if (act === 'tab') { s.tab = el.dataset.k; ctx.rerender(true); }
    else if (act === 'suggest') {
      const { avg } = F.averages(3);
      store.batch(() => {
        for (const c of F.categories().filter((x) => x.kind === 'out')) if (avg[c.id] > 0 && !c.budget) setBudget(c.id, Math.ceil(avg[c.id] / 10) * 10);
      });
      toast('Orçamentos preenchidos (só os vazios)');
    } else if (act === 'rec') recurringSheet(store.get('recurring', el.dataset.id));
    else if (act === 'new-rec') recurringSheet();
    else if (act === 'add-sugg') {
      const x = suggCache[Number(el.dataset.i)];
      if (x) recurringSheet(null, { name: x.name, amount: x.amount, day: x.day, categoryId: x.categoryId, accountId: x.accountId });
    } else if (act === 'goal') goalSheet(store.get('goals', el.dataset.id));
    else if (act === 'new-goal') goalSheet();
    else if (act === 'contrib') contributeSheet(store.get('goals', el.dataset.id));
  },
  onChange(el) {
    if (el.dataset.budget) {
      const v = parseInput(el.value);
      setBudget(el.dataset.budget, isNaN(v) ? 0 : v);
    }
  },
};
