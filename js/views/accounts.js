// Contas: saldo estimado de cada conta, importação de extratos e correção de saldo.
import { esc, eur, fmtDate } from '../util.js';
import * as F from '../finance.js';
import { accountSheet, balanceSheet, importSheet } from '../sheets.js';

export default {
  title: 'Contas',
  actions: () => '<button type="button" class="icon-btn" data-act="import" aria-label="Importar extrato">⇪</button>',
  render() {
    const accs = F.accounts();
    if (!accs.length) {
      return `<section class="card hint"><h3>Contas</h3><p>Adiciona as contas de cada um. O saldo de cada conta é estimado com o que registam e corrigido sempre que importam um extrato.</p>
        <button type="button" class="btn block" data-act="new">Adicionar conta</button></section>`;
    }
    const bal = new Map(accs.map((a) => [a.id, F.balance(a)]));
    const total = F.sum(accs, (a) => bal.get(a.id));
    const owners = [0, 1, 'both'].map((o) => ({ o, list: accs.filter((a) => String(a.owner) === String(o)) })).filter((x) => x.list.length);
    return `
      <section class="card hero">
        <div class="hero-main"><span class="small muted">Total estimado</span><b>${eur(total)}</b></div>
        <div class="hero-row">${owners.map((x) => `<div><span class="small muted">${esc(F.ownerName(x.o))}</span><b>${eur(F.sum(x.list, (a) => bal.get(a.id)))}</b></div>`).join('')}</div>
      </section>
      ${owners
        .map(
          (x) => `<h4>${esc(F.ownerName(x.o))}</h4>${x.list
            .map((a) => {
              const unc = F.unconfirmed(a).length;
              const anc = a.anchor;
              return `<section class="card acc">
                <div class="acc-head"><span class="emoji big">${F.bankIcon(a.bank)}</span>
                  <span class="grow"><b>${esc(a.name)}</b><br><span class="small muted">${esc(F.bankShort(a.bank))}</span></span>
                  <b class="acc-bal ${bal.get(a.id) < 0 ? 'danger-text' : ''}">${eur(bal.get(a.id))}</b></div>
                <p class="small muted">${a.lastImport ? `Extrato até ${fmtDate(a.lastImport)}` : a.bank === 'Dinheiro' ? 'Dinheiro em mão' : 'Ainda sem extrato importado'}${anc?.date ? ` · saldo ${anc.kind === 'import' ? 'do banco' : 'acertado'} a ${fmtDate(anc.date)}: ${eur(anc.value)}` : ''}${unc ? ` · ${unc} por confirmar` : ''}</p>
                <div class="btn-row">
                  ${a.bank === 'Dinheiro' ? '' : `<button type="button" class="btn small" data-act="imp" data-id="${a.id}">Importar extrato</button>`}
                  <button type="button" class="btn small secondary" data-act="fix" data-id="${a.id}">Corrigir saldo</button>
                  <button type="button" class="btn small ghost" data-act="edit" data-id="${a.id}">Editar</button>
                </div>
              </section>`;
            })
            .join('')}`
        )
        .join('')}
      <button type="button" class="btn secondary block" data-act="new">＋ Adicionar conta</button>
      <p class="small muted center">Dica: importem os extratos uma vez por mês — o que se esqueceram de registar entra sozinho e os saldos ficam certos.</p>`;
  },
  onClick(act, el) {
    const a = F.account(el.dataset.id);
    if (act === 'new') accountSheet();
    else if (act === 'edit' && a) accountSheet(a);
    else if (act === 'fix' && a) balanceSheet(a);
    else if (act === 'imp') importSheet(el.dataset.id);
    else if (act === 'import') importSheet();
  },
};
