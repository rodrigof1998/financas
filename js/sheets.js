// Janelas (bottom sheets): movimento, conta, saldo, importação, revisão, fixas, objetivos, categorias.
import { store } from './store.js';
import { esc, fd, ymd, ym, addMonths, eur, eurS, r2, parseInput, inputNum, relDay, fmtDate, monthLabel } from './util.js';
import { openSheet, toast, options } from './ui.js';
import * as F from './finance.js';
import * as I from './importer.js';
import * as AI from './ai.js';

// ---------- Peças comuns ----------
export const catKindsFor = (type) => (type === 'in' ? ['in', 'transfer', 'save'] : ['out', 'save', 'transfer']);
export function catButtons(type, selected, act = 'pick-cat', extra = '') {
  const kinds = catKindsFor(type);
  return F.categories()
    .filter((c) => kinds.includes(c.kind))
    .sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.order - b.order)
    .map((c) => `<button type="button" class="cat ${c.id === selected ? 'on' : ''}" data-act="${act}" data-id="${c.id}" ${extra}><span class="emoji">${c.emoji}</span><span class="cname">${esc(c.name)}</span></button>`)
    .join('');
}
export function accountOptions(sel, withNone = false) {
  const list = F.accounts().map((a) => [a.id, `${a.name} · ${F.ownerName(a.owner)}`]);
  return options(withNone ? [['', withNone], ...list] : list, sel);
}
const ownerOptions = (sel) => options([[0, F.people()[0]], [1, F.people()[1]], ['both', 'Conjunta']], sel);

// Aplica uma categoria e aprende a regra; estende aos movimentos iguais ainda sem categoria (ou sugeridos pela IA)
export function applyCategory(t, categoryId) {
  let more = 0;
  store.batch(() => {
    store.put('tx', { ...t, categoryId, aiCat: false });
    const text = t.desc || '';
    if (!text) return;
    F.learnRule(text, categoryId);
    const key = F.merchantKey(text);
    if (!key) return;
    for (const o of store.list('tx')) {
      if (o.id === t.id || (o.categoryId && !o.aiCat) || F.merchantKey(o.desc) !== key) continue;
      store.put('tx', { ...o, categoryId, aiCat: false });
      more++;
    }
  });
  return more;
}

// ---------- Movimento ----------
export function txSheet(t = null) {
  const isNew = !t;
  const acc = F.defaultAccount();
  const s = {
    amount: t ? inputNum(Math.abs(t.amount)) : '',
    type: t ? (t.amount < 0 ? 'out' : 'in') : 'out',
    categoryId: t?.categoryId || '',
    accountId: t?.accountId || acc?.id || '',
    date: t?.date || ymd(),
    note: t?.note || '',
  };
  openSheet({
    title: isNew ? 'Novo movimento' : 'Movimento',
    body: () => `
      <form data-form="tx">
        <div class="seg">${['out', 'in'].map((k) => `<button type="button" data-act="type" data-k="${k}" class="${s.type === k ? 'on' : ''}">${k === 'out' ? 'Despesa' : 'Receita'}</button>`).join('')}</div>
        <label class="field"><span>Valor (€)</span><input name="amount" class="big-input" inputmode="decimal" value="${esc(s.amount)}" placeholder="0,00" autocomplete="off"></label>
        <div class="cat-grid compact">${catButtons(s.type, s.categoryId)}</div>
        <div class="grid2">
          <label class="field"><span>Conta</span><select name="accountId">${accountOptions(s.accountId)}</select></label>
          <label class="field"><span>Data</span><input type="date" name="date" value="${s.date}"></label>
        </div>
        <label class="field"><span>Nota</span><input name="note" value="${esc(s.note)}" placeholder="opcional"></label>
        ${t?.desc ? `<p class="small muted">No extrato: ${esc(t.desc)}</p>` : ''}
        ${t ? `<p class="small muted">${t.confirmed ? '✓ Confirmado pelo extrato' : t.source === 'recurring' ? '↻ Lançado automaticamente (fixa) · por confirmar' : 'Registado à mão · por confirmar no extrato'}${t.aiCat ? ' · categoria sugerida pela IA' : ''}</p>` : ''}
        <div class="btn-row"><button class="btn">Guardar</button>${t ? '<button type="button" class="btn danger" data-act="del">Apagar</button>' : ''}</div>
      </form>`,
    onInput(el) {
      if (el.name) s[el.name] = el.value;
    },
    onChange(el) {
      if (el.name) s[el.name] = el.value;
    },
    onClick(act, el, e, api) {
      if (act === 'type') {
        s.type = el.dataset.k;
        if (!catKindsFor(s.type).includes(F.cat(s.categoryId)?.kind)) s.categoryId = '';
        api.refresh();
      }
      else if (act === 'pick-cat') { s.categoryId = el.dataset.id; api.refresh(); }
      else if (act === 'del') {
        if (!confirm('Apagar este movimento?')) return;
        store.remove('tx', t.id);
        api.close();
        toast('Apagado');
      }
    },
    onSubmit(form, api) {
      const v = parseInput(s.amount);
      if (!(v > 0)) return toast('Indica o valor.');
      if (!s.accountId) return toast('Cria primeiro uma conta (separador Contas).');
      const amount = r2(s.type === 'out' ? -v : v);
      const base = t ? { ...t } : { source: 'manual', confirmed: false, by: store.config.me, createdAt: Date.now() };
      const changedCat = (t?.categoryId || '') !== s.categoryId || t?.aiCat;
      const saved = store.put('tx', { ...base, amount, accountId: s.accountId, date: s.date || ymd(), note: s.note.trim(), categoryId: s.categoryId, aiCat: false });
      let more = 0;
      if (changedCat && s.categoryId && saved.desc) more = applyCategory(saved, s.categoryId);
      store.setConfig({ lastAccount: s.accountId });
      api.close();
      toast(more ? `Guardado · aplicado a mais ${more} iguais` : 'Guardado');
    },
  });
}

// ---------- Conta ----------
export function accountSheet(a = null) {
  openSheet({
    title: a ? 'Editar conta' : 'Nova conta',
    body: () => `
      <form data-form="acc">
        <label class="field"><span>Nome</span><input name="name" value="${esc(a?.name || '')}" placeholder="ex.: CGD Rodrigo" required></label>
        <div class="grid2">
          <label class="field"><span>Banco</span><select name="bank">${options(F.BANKS.map((b) => [b, b]), a?.bank || 'Caixa Geral de Depósitos')}</select></label>
          <label class="field"><span>Titular</span><select name="owner">${ownerOptions(a ? a.owner : store.config.me)}</select></label>
        </div>
        ${a ? '' : `<label class="field"><span>Saldo atual (€)</span><input name="balance" inputmode="decimal" placeholder="0,00"></label>
          <p class="small muted">Não precisa de ser exato: ao importar um extrato com saldo, a app corrige-o.</p>`}
        <div class="btn-row"><button class="btn">Guardar</button>${a ? '<button type="button" class="btn danger" data-act="del">Apagar</button>' : ''}</div>
      </form>`,
    onClick(act, el, e, api) {
      if (act !== 'del') return;
      const n = F.txOf(a.id).length;
      if (!confirm(n ? `Apagar a conta e os seus ${n} movimentos?` : 'Apagar esta conta?')) return;
      store.batch(() => {
        F.txOf(a.id).forEach((t) => store.remove('tx', t.id));
        store.remove('accounts', a.id);
      });
      api.close();
    },
    onSubmit(form, api) {
      const v = fd(form);
      const owner = v.owner === 'both' ? 'both' : Number(v.owner);
      const o = { ...(a || {}), name: v.name.trim() || v.bank, bank: v.bank, owner };
      if (!a) {
        const b = parseInput(v.balance);
        o.anchor = { value: isNaN(b) ? 0 : r2(b), date: ymd(), ts: Date.now(), kind: 'manual' };
      }
      store.put('accounts', o);
      api.close();
    },
  });
}

export function balanceSheet(a) {
  const est = F.balance(a);
  openSheet({
    title: 'Corrigir saldo',
    body: () => `
      <form data-form="bal">
        <p class="small">${esc(a.name)} — a app estima <b>${eur(est)}</b>.</p>
        <label class="field"><span>Saldo real agora (€)</span><input name="value" class="big-input" inputmode="decimal" value="${inputNum(est)}" autocomplete="off"></label>
        <p class="small muted">Os movimentos que registares a partir de agora somam-se a este valor. Na próxima importação de extrato com saldo, o valor é substituído pelo do banco.</p>
        <button class="btn block">Guardar</button>
      </form>`,
    onSubmit(form, api) {
      const v = parseInput(fd(form).value);
      if (isNaN(v)) return toast('Valor inválido.');
      store.put('accounts', { ...a, anchor: { value: r2(v), date: ymd(), ts: Date.now(), kind: 'manual' } });
      api.close();
      toast('Saldo atualizado');
    },
  });
}

export function pickAccount(current, onPick) {
  const api = openSheet({
    title: 'Conta',
    body: () => `<div class="list">${F.accounts()
      .map((a) => `<button type="button" class="pick" data-act="pick" data-id="${a.id}"><span>${F.bankIcon(a.bank)}</span><span class="grow">${esc(a.name)}<br><span class="small muted">${esc(F.ownerName(a.owner))} · ${esc(F.bankShort(a.bank))}</span></span>${a.id === current ? '<b class="ok-text">✓</b>' : ''}</button>`)
      .join('')}</div>`,
    onClick(act, el) {
      if (act === 'pick') { onPick(el.dataset.id); api.close(); }
    },
  });
}

// ---------- Importação de extratos ----------
const ACCEPT = '.csv,.txt,.xls,.xlsx,.ods,.pdf,image/*,text/csv,application/pdf,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export function importSheet(accountId = '') {
  const s = { step: 'pick', accountId: accountId || F.accounts()[0]?.id || '', msg: '', table: null, det: null, built: null, plan: null, remove: new Set(), isDoc: false };

  const rebuild = () => {
    s.built = I.buildRows(s.table, s.det);
    return s.built.rows.length;
  };
  const makePlan = (rows, anchor) => {
    s.plan = I.planImport(s.accountId, rows, anchor);
    s.remove = new Set();
    s.step = 'confirm';
  };

  const pickView = () => {
    const acc = F.account(s.accountId);
    return `
      <label class="field"><span>Conta</span><select name="accountId">${accountOptions(s.accountId)}</select></label>
      <label class="btn block file-btn">📄 Escolher extrato<input type="file" accept="${ACCEPT}" data-act="file" hidden></label>
      <div class="note small">
        <b>Como tirar o extrato:</b>
        <ul>
          <li><b>CGD</b> (Caixadirecta, no computador): Contas → Consultar saldos e movimentos → Exportar (CSV/Excel).</li>
          <li><b>ActivoBank</b>: Movimentos da conta → Exportar para Excel.</li>
          <li><b>Revolut</b>: Conta → ⋯ → Extrato → formato Excel/CSV.</li>
          <li><b>Trade Republic</b>: Perfil → Atividade/Documentos → exportar transações ou o extrato em PDF${AI.aiEnabled() ? ' (o PDF é lido pela IA)' : ' (PDF precisa da chave Gemini)'}.</li>
          <li>Também dá para uma <b>captura de ecrã</b> da app do banco${AI.aiEnabled() ? '' : ' (precisa da chave Gemini)'}.</li>
        </ul>
        ${acc?.lastImport ? `Último extrato desta conta até <b>${fmtDate(acc.lastImport)}</b>. Podes importar períodos repetidos: os duplicados são ignorados.` : 'Podes importar períodos repetidos: os duplicados são ignorados.'}
      </div>`;
  };

  const mapView = () => {
    const header = s.table[s.det.headerIdx] || [];
    const cols = header.map((h, i) => [i, `${String.fromCharCode(65 + (i % 26))} · ${String(h).slice(0, 28) || '(vazio)'}`]);
    const sel = (role) => `<label class="field"><span>${I.ROLE_LABEL[role]}</span><select data-role="${role}">${options([['', '—'], ...cols], s.det.map[role] ?? '')}</select></label>`;
    const rows = s.built.rows;
    return `
      <p class="small">Confirma que colunas correspondem a quê. A app lembra-se para a próxima vez.</p>
      <label class="field"><span>Linha dos títulos</span><input type="number" min="1" data-role="headerIdx" value="${s.det.headerIdx + 1}"></label>
      <div class="grid2">${sel('date')}${sel('desc')}${sel('amount')}${sel('balance')}${sel('debit')}${sel('credit')}</div>
      <div class="grid2">
        <label class="field"><span>Decimais</span><select data-role="decimal">${options([[',', 'vírgula (1.234,56)'], ['.', 'ponto (1,234.56)']], s.det.decimal)}</select></label>
        <label class="toggle"><input type="checkbox" data-role="invert" ${s.det.invert ? 'checked' : ''}><span class="small">Inverter sinal (despesas aparecem positivas)</span></label>
      </div>
      <h4>Pré-visualização · ${rows.length} movimentos</h4>
      <div class="list">${rows.slice(0, 6).map((r) => `<div class="row small"><span>${fmtDate(r.date)}</span><span class="grow ellip">${esc(r.desc)}</span><b class="${r.amount < 0 ? '' : 'ok-text'}">${eurS(r.amount)}</b></div>`).join('') || '<p class="small muted center">Nada reconhecido ainda — escolhe a coluna da data e do valor.</p>'}</div>
      <button type="button" class="btn block" data-act="map-ok" ${rows.length ? '' : 'disabled'}>Continuar</button>`;
  };

  const confirmView = () => {
    const p = s.plan;
    const acc = F.account(s.accountId);
    const est = acc ? F.balance(acc) : 0;
    return `
      <p><b>${esc(acc?.name || '')}</b> · ${p.count} movimentos de ${fmtDate(p.minDate)} a ${fmtDate(p.maxDate)}</p>
      <div class="list">
        <div class="row"><span class="grow">Novos</span><b>${p.news.length}</b></div>
        <div class="row"><span class="grow">Já registados por vocês (ficam confirmados)</span><b>${p.matches.length}</b></div>
        <div class="row"><span class="grow">Já importados antes (ignorados)</span><b>${p.dupes}</b></div>
        ${s.built?.skipped ? `<div class="row"><span class="grow">Pendentes / outra moeda (ignorados)</span><b>${s.built.skipped}</b></div>` : ''}
      </div>
      ${p.anchor ? `<p class="small">Saldo no extrato: <b>${eur(p.anchor.value)}</b> a ${fmtDate(p.anchor.date)}. A app estimava ${eur(est)} — o saldo passa a ser corrigido com base no banco.</p>` : '<p class="small muted">Este ficheiro não traz saldo: o saldo continua estimado. Podes corrigi-lo à mão em Contas.</p>'}
      ${p.unmatched.length ? `<h4>Registos vossos que não aparecem no extrato</h4><p class="small muted">Podem ser duplicados ou ainda estar pendentes no banco. Marca os que queres apagar.</p>
        <div class="list">${p.unmatched.map((t) => `<label class="row small"><input type="checkbox" data-act="rm" value="${t.id}" ${s.remove.has(t.id) ? 'checked' : ''}><span class="grow">${relDay(t.date)} · ${esc(t.note || F.catOrUncat(t.categoryId).name)}</span><b>${eurS(t.amount)}</b></label>`).join('')}</div>` : ''}
      <button type="button" class="btn block" data-act="do-import" ${p.news.length || p.matches.length || p.anchor ? '' : 'disabled'}>Importar</button>
      ${s.isDoc ? '' : '<button type="button" class="btn ghost block" data-act="remap">Ver colunas</button>'}`;
  };

  const api = openSheet({
    title: 'Importar extrato',
    full: true,
    body: () => {
      if (!F.accounts().length) return '<p class="empty">Cria primeiro uma conta no separador Contas.</p>';
      if (s.step === 'busy') return `<div class="empty"><div class="spinner"></div><p>${esc(s.msg)}</p></div>`;
      if (s.step === 'map') return mapView();
      if (s.step === 'confirm') return confirmView();
      return pickView();
    },
    async onChange(el, api) {
      if (el.name === 'accountId') { s.accountId = el.value; return api.refresh(); }
      if (el.dataset.act === 'rm') { el.checked ? s.remove.add(el.value) : s.remove.delete(el.value); return; }
      if (el.dataset.role) {
        const r = el.dataset.role;
        if (r === 'headerIdx') {
          s.det = I.detect(s.table.slice(Math.max(0, Number(el.value) - 1)));
          s.det.headerIdx += Math.max(0, Number(el.value) - 1);
        } else if (r === 'decimal') s.det.decimal = el.value;
        else if (r === 'invert') s.det.invert = el.checked;
        else {
          if (el.value === '') delete s.det.map[r];
          else s.det.map[r] = Number(el.value);
          if (r === 'amount' && el.value !== '') { delete s.det.map.debit; delete s.det.map.credit; }
          if ((r === 'debit' || r === 'credit') && el.value !== '') delete s.det.map.amount;
        }
        rebuild();
        return api.refresh();
      }
      if (el.dataset.act === 'file' && el.files?.[0]) {
        const file = el.files[0];
        el.value = '';
        s.step = 'busy';
        s.msg = 'A ler o ficheiro…';
        api.refresh();
        try {
          const r = await I.readFile(file);
          if (r.kind === 'doc') {
            if (!AI.aiEnabled()) throw new Error('Para ler PDF ou imagens é preciso a chave Gemini (Definições). Em alternativa, exporta em CSV/Excel.');
            if (!store.config.aiDocsOk) {
              if (!confirm('O ficheiro vai ser enviado ao Google Gemini para ler os movimentos. No plano gratuito, a Google pode usar os dados para melhorar os seus serviços. Continuar?')) throw new Error('Importação cancelada.');
              store.setConfig({ aiDocsOk: true });
            }
            s.isDoc = true;
            s.msg = 'A IA está a ler o extrato… (pode demorar até um minuto)';
            api.refresh();
            const x = await AI.extractStatement(r.base64, r.mime);
            if (!x.rows.length) throw new Error('Não encontrei movimentos neste ficheiro.');
            let anchor = I.anchorFrom(x.rows);
            if (x.closingBalance != null) anchor = { value: x.closingBalance, date: x.closingDate || x.rows.reduce((m, t) => (t.date > m ? t.date : m), '') };
            s.built = { rows: x.rows, skipped: 0 };
            makePlan(x.rows, anchor);
          } else {
            s.isDoc = false;
            s.table = r.rows;
            const acc = F.account(s.accountId);
            s.det = I.detect(r.rows);
            const saved = acc?.importMap;
            if (saved && saved.sig === I.headerSig(r.rows, s.det)) Object.assign(s.det, saved.det, { headerIdx: s.det.headerIdx });
            const n = rebuild();
            const ok = n > 0 && s.det.map.date != null && (s.det.map.amount != null || s.det.map.debit != null || s.det.map.credit != null);
            if (ok && (saved || s.det.map.desc != null)) makePlan(s.built.rows, I.anchorFrom(s.built.rows));
            else s.step = 'map';
          }
        } catch (e) {
          console.error(e);
          s.step = 'pick';
          toast(e.message || 'Não foi possível ler o ficheiro.', 6000);
        }
        api.refresh();
      }
    },
    async onClick(act, el, e, api) {
      if (act === 'map-ok') makePlan(s.built.rows, I.anchorFrom(s.built.rows)), api.refresh();
      else if (act === 'remap') { s.step = 'map'; api.refresh(); }
      else if (act === 'do-import') {
        const importMap = s.isDoc ? null : { sig: I.headerSig(s.table, s.det), det: { map: s.det.map, decimal: s.det.decimal, invert: s.det.invert } };
        const ids = I.applyImport(s.plan, { remove: [...s.remove], importMap });
        const todo = ids.map((id) => store.get('tx', id)).filter((t) => t && !t.categoryId);
        if (todo.length && AI.aiEnabled()) {
          s.step = 'busy';
          s.msg = `A categorizar ${todo.length} movimentos com IA…`;
          api.refresh();
          try {
            const cats = await AI.categorize(todo.map((t) => ({ desc: t.desc, amount: t.amount })));
            store.batch(() => todo.forEach((t, i) => cats[i] && store.patch('tx', t.id, { categoryId: cats[i], aiCat: true })));
          } catch (err) {
            toast(`IA: ${err.message}`, 5000);
          }
        }
        api.close();
        const review = ids.map((id) => store.get('tx', id)).filter((t) => t && (!t.categoryId || t.aiCat));
        toast(`Importado: ${s.plan.news.length} novos, ${s.plan.matches.length} confirmados`);
        if (review.length) setTimeout(() => reviewSheet(review.map((t) => t.id)), 350);
      }
    },
  });
  return api;
}

// ---------- Rever categorias ----------
export function reviewSheet(ids = null) {
  const s = { ids: ids || F.needsReview().sort((a, b) => b.date.localeCompare(a.date)).map((t) => t.id), open: null };
  // abre logo o primeiro sem categoria (poupa um toque)
  s.open = s.ids.map((id) => store.get('tx', id)).find((t) => t && !t.categoryId)?.id || null;
  openSheet({
    title: 'Rever categorias',
    full: true,
    body: () => {
      const list = s.ids.map((id) => store.get('tx', id)).filter(Boolean);
      const ai = list.filter((t) => t.aiCat).length;
      const left = list.filter((t) => !t.categoryId || t.aiCat).length;
      if (!list.length) return '<p class="empty">Nada para rever 🎉</p>';
      return `
        <p class="small muted">${left ? `${left} por rever. Toca num movimento para mudar a categoria — a app aprende e aplica aos iguais.` : 'Tudo revisto ✓'}</p>
        ${ai ? `<button type="button" class="btn block secondary" data-act="accept-ai">Aceitar as ${ai} sugestões da IA</button>` : ''}
        <div class="list">${list
          .map((t) => {
            const c = F.catOrUncat(t.categoryId);
            const acc = F.account(t.accountId);
            const done = t.categoryId && !t.aiCat;
            return `<div class="rv ${s.open === t.id ? 'open' : ''}">
              <button type="button" class="row link-row" data-act="open" data-id="${t.id}">
                <span class="emoji">${c.emoji}</span>
                <span class="grow"><span class="ellip block">${esc(t.desc ? F.prettyDesc(t.desc) : t.note || '—')}</span><span class="small muted">${fmtDate(t.date)} · ${esc(acc?.name || '')} · ${done ? `<span class="ok-text">${esc(c.name)} ✓</span>` : t.aiCat ? `${esc(c.name)} <span class="badge ai">IA</span>` : 'sem categoria'}</span></span>
                <b class="${t.amount > 0 ? 'ok-text' : ''}">${eurS(t.amount)}</b>
              </button>
              ${s.open === t.id ? `<div class="cat-grid compact">${catButtons(t.amount < 0 ? 'out' : 'in', t.categoryId, 'set-cat', `data-tx="${t.id}"`)}</div>` : ''}
            </div>`;
          })
          .join('')}</div>`;
    },
    onClick(act, el, e, api) {
      if (act === 'open') { s.open = s.open === el.dataset.id ? null : el.dataset.id; api.refresh(); }
      else if (act === 'set-cat') {
        const t = store.get('tx', el.dataset.tx);
        if (!t) return;
        const more = applyCategory(t, el.dataset.id);
        if (more) toast(`Aplicado a mais ${more} iguais`);
        // abre o próximo por rever
        const next = s.ids.map((id) => store.get('tx', id)).find((x) => x && (!x.categoryId || x.aiCat));
        s.open = next ? next.id : null;
        api.refresh();
      } else if (act === 'accept-ai') {
        store.batch(() => {
          for (const id of s.ids) {
            const t = store.get('tx', id);
            if (!t?.aiCat) continue;
            store.put('tx', { ...t, aiCat: false });
            if (t.desc) F.learnRule(t.desc, t.categoryId);
          }
        });
        api.refresh();
      }
    },
  });
}

// ---------- Despesas / receitas fixas ----------
export function recurringSheet(r = null, prefill = {}) {
  const today = new Date().getDate();
  const s = { type: (r?.amount ?? prefill.amount ?? -1) < 0 ? 'out' : 'in' };
  const src = { ...prefill, ...(r || {}) };
  openSheet({
    title: r ? 'Editar fixa' : 'Nova despesa/receita fixa',
    body: () => `
      <form data-form="rec">
        <div class="seg">${['out', 'in'].map((k) => `<button type="button" data-act="type" data-k="${k}" class="${s.type === k ? 'on' : ''}">${k === 'out' ? 'Despesa' : 'Receita'}</button>`).join('')}</div>
        <label class="field"><span>Nome</span><input name="name" value="${esc(src.name || '')}" placeholder="${s.type === 'out' ? 'ex.: Renda, Luz, Netflix' : 'ex.: Salário'}" required></label>
        <div class="grid2">
          <label class="field"><span>Valor (€)</span><input name="amount" inputmode="decimal" value="${src.amount ? inputNum(Math.abs(src.amount)) : ''}" placeholder="0,00" required></label>
          <label class="field"><span>Dia do mês</span><input name="day" type="number" min="1" max="31" inputmode="numeric" value="${src.day || 1}"></label>
        </div>
        <div class="grid2">
          <label class="field"><span>Categoria</span><select name="categoryId">${options(F.categories().filter((c) => catKindsFor(s.type).includes(c.kind)).map((c) => [c.id, `${c.emoji} ${c.name}`]), src.categoryId || (s.type === 'in' ? 'salario' : 'contas'))}</select></label>
          <label class="field"><span>Conta</span><select name="accountId">${accountOptions(src.accountId || F.defaultAccount()?.id)}</select></label>
        </div>
        <div class="grid2">
          <label class="field"><span>Repete</span><select name="freq">${options([['m', 'Todos os meses'], ['y', 'Uma vez por ano']], src.freq || 'm')}</select></label>
          <label class="field"><span>Mês (se anual)</span><select name="month">${options(Array.from({ length: 12 }, (_, i) => [i + 1, monthLabel(`2026-${String(i + 1).padStart(2, '0')}`, true)]), src.month || new Date().getMonth() + 1)}</select></label>
        </div>
        ${r ? `<label class="toggle"><input type="checkbox" name="active" ${r.active !== false ? 'checked' : ''}><span>Ativa</span></label>` : `
        <label class="field"><span>Começa</span><select name="start">${options([[ym(), 'Este mês (lança já se o dia já passou)'], [addMonths(ym(), 1), 'No próximo mês']], (src.day || 1) >= today ? ym() : addMonths(ym(), 1))}</select></label>`}
        <p class="small muted">É lançada automaticamente no dia indicado. Quando importares o extrato, fica ligada ao movimento real (mesmo que o valor varie um pouco).</p>
        <div class="btn-row"><button class="btn">Guardar</button>${r ? '<button type="button" class="btn danger" data-act="del">Apagar</button>' : ''}</div>
      </form>`,
    onClick(act, el, e, api) {
      if (act === 'type') {
        const form = api.body.querySelector('form');
        Object.assign(src, fd(form));
        src.amount = s.type === 'out' ? -parseInput(src.amount) : parseInput(src.amount);
        s.type = el.dataset.k;
        src.categoryId = '';
        api.refresh();
      } else if (act === 'del') {
        if (!confirm('Apagar esta fixa? Os movimentos já lançados ficam.')) return;
        store.remove('recurring', r.id);
        api.close();
      }
    },
    onSubmit(form, api) {
      const v = fd(form);
      const amt = parseInput(v.amount);
      if (!(amt > 0)) return toast('Indica o valor.');
      if (!v.accountId) return toast('Cria primeiro uma conta.');
      const o = {
        ...(r || {}), name: v.name.trim(), amount: r2(s.type === 'out' ? -amt : amt), day: Math.min(31, Math.max(1, Number(v.day) || 1)),
        categoryId: v.categoryId, accountId: v.accountId, freq: v.freq, month: Number(v.month),
      };
      if (r) o.active = !!v.active;
      else o.start = v.start;
      store.put('recurring', o);
      F.runRecurring();
      api.close();
      toast('Guardado');
    },
  });
}

// ---------- Objetivos ----------
export function goalSheet(g = null) {
  openSheet({
    title: g ? 'Editar objetivo' : 'Novo objetivo',
    body: () => `
      <form data-form="goal">
        <div class="grid-emoji"><label class="field"><span>Ícone</span><input name="emoji" value="${esc(g?.emoji || '🎯')}" maxlength="4"></label>
          <label class="field"><span>Nome</span><input name="name" value="${esc(g?.name || '')}" placeholder="ex.: Férias, Fundo de emergência" required></label></div>
        <div class="grid2">
          <label class="field"><span>Meta (€)</span><input name="target" inputmode="decimal" value="${inputNum(g?.target)}" required></label>
          <label class="field"><span>Até (opcional)</span><input type="date" name="deadline" value="${g?.deadline || ''}"></label>
        </div>
        <label class="field"><span>Como se acompanha</span><select name="accountId">${accountOptions(g?.accountId || '', 'Vou somando à mão')}</select></label>
        <p class="small muted">Se escolheres uma conta (ex.: poupança ou Trade Republic), o progresso é o saldo dessa conta.</p>
        ${!g?.accountId ? `<label class="field"><span>Já poupado (€)</span><input name="saved" inputmode="decimal" value="${inputNum(g?.saved || 0)}"></label>` : ''}
        <div class="btn-row"><button class="btn">Guardar</button>${g ? '<button type="button" class="btn danger" data-act="del">Apagar</button>' : ''}</div>
      </form>`,
    onClick(act, el, e, api) {
      if (act === 'del' && confirm('Apagar este objetivo?')) { store.remove('goals', g.id); api.close(); }
    },
    onSubmit(form, api) {
      const v = fd(form);
      const target = parseInput(v.target);
      if (!(target > 0)) return toast('Indica a meta.');
      store.put('goals', { ...(g || {}), emoji: v.emoji || '🎯', name: v.name.trim(), target: r2(target), deadline: v.deadline || '', accountId: v.accountId || '', saved: v.saved != null ? r2(parseInput(v.saved) || 0) : g?.saved || 0 });
      api.close();
    },
  });
}
export function contributeSheet(g) {
  openSheet({
    title: g.name,
    body: () => `<form data-form="contrib">
      <label class="field"><span>Valor a juntar (€) — negativo para retirar</span><input name="v" class="big-input" inputmode="decimal" autocomplete="off" placeholder="0,00"></label>
      <button class="btn block">Adicionar</button></form>`,
    onSubmit(form, api) {
      const v = parseInput(fd(form).v);
      if (!v) return toast('Indica o valor.');
      store.put('goals', { ...g, saved: r2((g.saved || 0) + v) });
      api.close();
      toast(`${g.name}: ${eur((g.saved || 0) + v)}`);
    },
  });
}

// ---------- Categorias ----------
export function categorySheet(c = null) {
  openSheet({
    title: c ? 'Categoria' : 'Nova categoria',
    body: () => `
      <form data-form="cat">
        <div class="grid-emoji"><label class="field"><span>Ícone</span><input name="emoji" value="${esc(c?.emoji || '🏷️')}" maxlength="4"></label>
          <label class="field"><span>Nome</span><input name="name" value="${esc(c?.name || '')}" required></label></div>
        <label class="field"><span>Tipo</span><select name="kind" ${c && F.isDefaultCat(c.id) ? 'disabled' : ''}>${options(Object.entries(F.KIND_LABEL), c?.kind || 'out')}</select></label>
        ${c ? `<label class="toggle"><input type="checkbox" name="hidden" ${c.hidden ? 'checked' : ''}><span>Esconder (deixa de aparecer nas escolhas)</span></label>` : ''}
        <div class="btn-row"><button class="btn">Guardar</button>${c && !F.isDefaultCat(c.id) ? '<button type="button" class="btn danger" data-act="del">Apagar</button>' : ''}</div>
      </form>`,
    onClick(act, el, e, api) {
      if (act === 'del' && confirm('Apagar a categoria? Os movimentos ficam "por categorizar".')) { store.remove('categories', c.id); api.close(); }
    },
    onSubmit(form, api) {
      const v = fd(form);
      const base = c ? { ...c } : { order: 60 };
      store.put('categories', { ...base, emoji: v.emoji || '🏷️', name: v.name.trim(), kind: v.kind || c?.kind || 'out', hidden: !!v.hidden });
      api.close();
    },
  });
}
