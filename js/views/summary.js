// Resumo do mês: entradas/saídas, categorias com orçamento, evolução de 6 meses e por pessoa.
import { esc, ym, addMonths, monthLabel, eur, eurS, r2 } from '../util.js';
import * as F from '../finance.js';
import { filterTo } from './movements.js';

const s = { month: ym(), person: 'all' };

const kfmt = (v) => (v >= 1000 ? `${r2(v / 1000).toLocaleString('pt-PT', { maximumFractionDigits: 1 })}k` : String(Math.round(v)));
// barra com cantos de 4px só no topo, assente na linha de base
const bar = (x, y, w, h) => {
  if (h <= 0) return '';
  const r = Math.min(4, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};

function trendChart() {
  const months = Array.from({ length: 6 }, (_, i) => addMonths(ym(), i - 5));
  const data = months.map((m) => ({ m, ...F.stats(m, s.person) }));
  const max = Math.max(100, ...data.map((d) => Math.max(d.in, d.out)));
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / step) * step;
  const W = 340, H = 150, L = 34, B = 128, T = 10;
  const ph = B - T;
  const gw = (W - L) / 6;
  const bw = Math.min(16, gw / 2 - 6);
  const y = (v) => B - (v / top) * ph;
  const grid = [0.5, 1].map((p) => `<line x1="${L}" x2="${W}" y1="${y(top * p)}" y2="${y(top * p)}" class="grid"/><text x="${L - 6}" y="${y(top * p) + 4}" class="tick" text-anchor="end">${kfmt(top * p)}</text>`).join('');
  const groups = data
    .map((d, i) => {
      const cx = L + gw * i + gw / 2;
      const hi = B - y(d.in);
      const ho = B - y(d.out);
      return `<g class="grp ${d.m === s.month ? 'sel' : ''}" data-act="month" data-m="${d.m}">
        <title>${monthLabel(d.m)}: entradas ${eur(d.in)}, saídas ${eur(d.out)}</title>
        <rect x="${cx - gw / 2}" y="0" width="${gw}" height="${H}" class="hit"/>
        <path d="${bar(cx - bw - 1, B - hi, bw, hi)}" class="s-in"/>
        <path d="${bar(cx + 1, B - ho, bw, ho)}" class="s-out"/>
        <text x="${cx}" y="${B + 16}" text-anchor="middle" class="tick ${d.m === s.month ? 'strong' : ''}">${monthLabel(d.m, true).replace('.', '')}</text>
      </g>`;
    })
    .join('');
  return `<div class="legend"><span><i class="s-in"></i>Entradas</span><span><i class="s-out"></i>Saídas</span></div>
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Entradas e saídas dos últimos 6 meses">${grid}<line x1="${L}" x2="${W}" y1="${B}" y2="${B}" class="axis"/>${groups}</svg>
    <details class="small"><summary>Ver valores</summary><table class="data-table"><tr><th></th>${data.map((d) => `<th>${monthLabel(d.m, true).replace('.', '')}</th>`).join('')}</tr>
      <tr><td>Entradas</td>${data.map((d) => `<td>${kfmt(d.in)}</td>`).join('')}</tr>
      <tr><td>Saídas</td>${data.map((d) => `<td>${kfmt(d.out)}</td>`).join('')}</tr></table></details>`;
}

export default {
  title: 'Resumo',
  render() {
    const st = F.stats(s.month, s.person);
    const prev = F.stats(addMonths(s.month, -1), s.person);
    const isCur = s.month === ym();
    const pend = isCur ? F.pendingRecurring(s.month).filter((r) => s.person === 'all' || String(F.account(r.accountId)?.owner) === String(s.person)) : [];
    const pendOut = -F.sum(pend.filter((r) => r.amount < 0), (r) => r.amount);
    const pendIn = F.sum(pend.filter((r) => r.amount > 0), (r) => r.amount);
    const net = r2(st.in - st.out);
    const cats = F.categories(true).filter((c) => c.kind === 'out');
    const rows = [...cats, F.UNCAT]
      .map((c) => ({ c, v: r2(st.byCat[c.id] || 0), p: r2(prev.byCat[c.id] || 0), b: Number(c.budget) || 0 }))
      .filter((x) => x.v || x.b)
      .sort((a, b) => b.v - a.v);
    const maxV = Math.max(1, ...rows.map((x) => Math.max(x.v, x.b)));
    const totalBudget = F.sum(cats, (c) => c.budget);
    const ppl = F.people();
    const inRows = Object.entries(st.inByCat).sort((a, b) => b[1] - a[1]);
    let byPerson = '';
    if (s.person === 'all') {
      const own = [0, 1, 'both'].map((o) => {
        const ids = new Set(F.accounts().filter((a) => String(a.owner) === String(o)).map((a) => a.id));
        const list = F.txList({ month: s.month }).filter((t) => ids.has(t.accountId));
        return { o, out: -F.sum(list.filter((t) => F.txKind(t) === 'out'), (t) => t.amount), in: F.sum(list.filter((t) => F.txKind(t) === 'in'), (t) => t.amount), n: ids.size };
      }).filter((x) => x.n);
      if (own.length > 1) byPerson = `<section class="card"><h3>Por pessoa</h3>${own.map((x) => `<div class="row"><span class="grow">${esc(F.ownerName(x.o))}</span><span class="small muted">entrou ${eur(x.in, true)}</span>&nbsp;<b>gastou ${eur(x.out, true)}</b></div>`).join('')}</section>`;
    }
    return `
      <div class="month-nav">
        <button type="button" class="icon-btn" data-act="prev" aria-label="Mês anterior">‹</button>
        <b>${monthLabel(s.month)}</b>
        <button type="button" class="icon-btn" data-act="next" aria-label="Mês seguinte" ${isCur ? 'disabled' : ''}>›</button>
      </div>
      <div class="chips">${[['all', 'Casa'], [0, ppl[0]], [1, ppl[1]]].map(([v, l]) => `<button type="button" class="chip ${String(s.person) === String(v) ? 'on' : ''}" data-act="person" data-v="${v}">${esc(l)}</button>`).join('')}</div>

      <section class="card hero">
        <div class="hero-main"><span class="small muted">Sobra do mês</span><b class="${net >= 0 ? 'ok-text' : 'danger-text'}">${eurS(net)}</b></div>
        <div class="hero-row">
          <div><span class="small muted">Entradas</span><b>${eur(st.in)}</b></div>
          <div><span class="small muted">Saídas</span><b>${eur(st.out)}</b></div>
          ${st.save ? `<div><span class="small muted">Poupado</span><b>${eur(st.save)}</b></div>` : ''}
        </div>
        ${isCur && pend.length ? `<p class="small">↻ Fixas ainda por cair: <b>${eur(pendOut)}</b>${pendIn ? ` · a receber ${eur(pendIn)}` : ''}<br>Previsão no fim do mês: <b>${eurS(r2(net + pendIn - pendOut))}</b></p>` : ''}
        ${totalBudget ? `<p class="small muted">Orçamento total ${eur(totalBudget, true)} · ${st.out > totalBudget ? `<span class="danger-text">⚠ excedido em ${eur(st.out - totalBudget, true)}</span>` : `restam ${eur(totalBudget - st.out, true)}`}</p>` : ''}
      </section>

      <section class="card"><h3>Despesas por categoria</h3>
        ${rows.length ? rows.map(({ c, v, p, b }) => {
          const lvl = F.budgetLevel(v, b);
          const pct = b ? Math.round((v / b) * 100) : 0;
          const delta = p ? Math.round(((v - p) / p) * 100) : null;
          const w = b ? Math.min(100, (v / b) * 100) : (v / maxV) * 100;
          return `<button type="button" class="row catrow" data-act="cat" data-id="${c.id || '-'}">
            <span class="emoji">${c.emoji}</span>
            <span class="grow">
              <span class="catline"><span>${esc(c.name)}</span><b>${eur(v)}</b></span>
              <span class="track ${b ? 'budget' : ''}" style="${b ? '' : `width:${Math.max(2, (Math.max(v, 1) / maxV) * 100)}%`}"><span class="fill ${lvl === 'danger' ? 'over' : ''}" style="width:${b ? w : 100}%"></span></span>
              <span class="small muted">${b ? `${lvl === 'danger' || lvl === 'warn' ? '⚠ ' : ''}${pct}% de ${eur(b, true)}${lvl === 'danger' ? ' · excedido' : ''}` : 'sem orçamento'}${delta != null ?` · ${delta > 0 ? '▲' : delta < 0 ? '▼' : '='} ${Math.abs(delta)}% vs mês anterior` : ''}</span>
            </span>
          </button>`;
        }).join('') : '<p class="small muted">Sem despesas neste mês.</p>'}
        <a class="small" href="#/planear">Definir orçamentos ›</a>
      </section>

      ${inRows.length ? `<section class="card"><h3>Entradas</h3>${inRows.map(([id, v]) => { const c = F.catOrUncat(id); return `<div class="row"><span class="emoji">${c.emoji}</span><span class="grow">${esc(c.name)}</span><b class="ok-text">${eur(v)}</b></div>`; }).join('')}</section>` : ''}

      <section class="card"><h3>Últimos 6 meses</h3>${trendChart()}<p class="small muted">Toca num mês para o ver.</p></section>
      ${byPerson}`;
  },
  onClick(act, el, ctx) {
    if (act === 'prev') { s.month = addMonths(s.month, -1); ctx.rerender(); }
    else if (act === 'next') { s.month = addMonths(s.month, 1); ctx.rerender(); }
    else if (act === 'month') { s.month = el.dataset.m; ctx.rerender(true); }
    else if (act === 'person') { s.person = el.dataset.v === 'all' ? 'all' : Number(el.dataset.v); ctx.rerender(); }
    else if (act === 'cat') {
      filterTo({ month: s.month, person: s.person, categoryId: el.dataset.id });
      location.hash = '#/movimentos';
    }
  },
};
