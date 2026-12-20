import { store, mergeData, normalizeData, LS_KEYS } from '../store.js';
import { esc, fd, ymd } from '../util.js';
import * as sync from '../sync.js';
import * as AI from '../ai.js';
import * as F from '../finance.js';
import { toast, options } from '../ui.js';
import { categorySheet } from '../sheets.js';

export const APP_VERSION = '1.0.0';
let models = [];

function syncLine() {
  const s = sync.getStatus();
  const last = store.meta.lastSync ? new Date(store.meta.lastSync).toLocaleString('pt-PT') : 'nunca';
  const label = { off: 'Desligada', ok: 'Sincronizado', syncing: 'A sincronizar…', pending: 'Alterações por enviar', error: 'Erro' }[s.state];
  return `<p class="small"><span class="dot ${s.state}"></span> <b>${label}</b> · última: ${last}${s.msg ? `<br><span class="danger-text">${esc(s.msg)}</span>` : ''}</p>`;
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export default {
  title: 'Definições',
  render() {
    const c = store.config;
    const ppl = F.people();
    return `
    <section class="card"><h3>Pessoas</h3>
      <form data-form="people">
        <div class="grid2">
          <label class="field"><span>Pessoa 1</span><input name="p0" value="${esc(ppl[0])}"></label>
          <label class="field"><span>Pessoa 2</span><input name="p1" value="${esc(ppl[1])}"></label>
        </div>
        <button class="btn small">Guardar</button>
      </form>
      <label class="field"><span>Este telemóvel é de</span><select data-cfg="me">${options([[0, ppl[0]], [1, ppl[1]]], c.me)}</select></label>
      <p class="small muted">Serve para escolher a conta por omissão ao registar.</p>
    </section>

    <section class="card list-card"><h3>Categorias</h3>
      ${F.categories(true).map((x) => `<button type="button" class="row" data-act="cat" data-id="${x.id}"><span class="emoji">${x.emoji}</span><span class="grow ${x.hidden ? 'muted' : ''}">${esc(x.name)}${x.hidden ? ' (escondida)' : ''}</span><span class="small muted">${esc(F.KIND_LABEL[x.kind])}</span></button>`).join('')}
      <button type="button" class="btn small secondary block" data-act="new-cat">＋ Nova categoria</button>
      <p class="small muted">${store.list('rules').length} regras aprendidas (comerciante → categoria).</p>
    </section>

    <section class="card"><h3>Sincronização (GitHub)</h3>
      ${syncLine()}
      <form data-form="gh">
        <div class="grid2">
          <label class="field"><span>Utilizador GitHub</span><input name="ghOwner" value="${esc(c.ghOwner)}" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="o-teu-user"></label>
          <label class="field"><span>Repositório privado</span><input name="ghRepo" value="${esc(c.ghRepo)}" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="financas-dados"></label>
        </div>
        <label class="field"><span>Ficheiro</span><input name="ghPath" value="${esc(c.ghPath || 'data.json')}" autocapitalize="off"></label>
        <label class="field"><span>Token (fine-grained)</span><input name="ghToken" type="password" autocomplete="off" placeholder="${c.ghToken ? '•••••••• guardado (deixa vazio para manter)' : 'github_pat_…'}"></label>
        <div class="btn-row"><button class="btn">Guardar e testar</button><button type="button" class="btn secondary" data-act="sync">Sincronizar agora</button></div>
      </form>
      <details class="small"><summary>Como criar o token</summary>
        <ol>
          <li>No GitHub: <b>Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token</b>.</li>
          <li>Repository access: <b>Only select repositories</b> → escolhe o repositório privado dos dados (<b>financas-dados</b>).</li>
          <li>Permissions → Repository permissions → <b>Contents: Read and write</b>. Mais nada.</li>
          <li>Copia o token e cola aqui. Faz o mesmo em cada telemóvel (o token fica guardado só no dispositivo).</li>
        </ol></details>
      ${c.ghToken ? '<button type="button" class="btn ghost small" data-act="gh-off">Desligar sincronização neste dispositivo</button>' : ''}
    </section>

    <section class="card"><h3>IA (Gemini, gratuito)</h3>
      <p class="small muted">Categoriza os movimentos importados que a app ainda não conhece e lê extratos em PDF ou capturas de ecrã.</p>
      <form data-form="ai">
        <label class="field"><span>Chave API do Google AI Studio</span><input name="geminiKey" type="password" autocomplete="off" placeholder="${c.geminiKey ? '•••••••• guardada (deixa vazio para manter)' : 'AIza…'}"></label>
        <label class="field"><span>Modelo</span><input name="geminiModel" list="models" value="${esc(c.geminiModel || 'gemini-flash-latest')}" autocapitalize="off" spellcheck="false">
          <datalist id="models">${models.map((m) => `<option value="${esc(m)}">`).join('')}</datalist></label>
        <div class="btn-row"><button class="btn">Guardar</button><button type="button" class="btn secondary" data-act="ai-test">Testar chave</button></div>
      </form>
      <details class="small"><summary>Como obter a chave e que dados são enviados</summary>
        <ol><li>Abre <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> (podes usar a mesma chave da app Refeições).</li>
        <li>Para categorizar, só são enviados o descritivo e o valor dos movimentos (sem nomes de contas nem saldos).</li>
        <li>Ao ler um PDF/imagem, o ficheiro inteiro é enviado. No plano gratuito, a Google pode usar os dados para melhorar os seus serviços.</li></ol></details>
      ${c.geminiKey ? '<button type="button" class="btn ghost small" data-act="ai-off">Remover chave</button>' : ''}
    </section>

    <section class="card"><h3>Dados</h3>
      <p class="small muted">${store.list('tx').length} movimentos · ${store.list('accounts').length} contas · ${store.list('recurring').length} fixas · ${store.list('goals').length} objetivos</p>
      <div class="btn-row"><button type="button" class="btn secondary" data-act="export">Cópia (JSON)</button><button type="button" class="btn secondary" data-act="csv">Movimentos (CSV)</button></div>
      <label class="btn secondary block file-btn">Importar cópia<input type="file" accept="application/json,.json" data-act="import" hidden></label>
      <button type="button" class="btn danger block" data-act="reset">Apagar dados deste dispositivo</button>
    </section>

    <section class="card"><h3>Instalar no iPhone</h3>
      <p class="small">No Safari, abre a app → botão <b>Partilhar</b> → <b>Adicionar ao ecrã principal</b>. Depois abre pelo ícone e configura a sincronização (a app instalada tem armazenamento próprio).</p>
      <details class="small"><summary>Abrir com o valor já preenchido (avançado)</summary>
        <p>A app aceita links como <code>#/registar?valor=12,50&amp;desc=Continente</code>. Um Atalho do iPhone (ex.: automação “Transação” da Carteira) pode abrir este link. Atenção: os atalhos abrem o Safari e não a app instalada, por isso só é útil se também configurares a sincronização no Safari.</p></details>
      <p class="small muted">Versão ${APP_VERSION}</p>
    </section>`;
  },
  async onSubmit(form, ctx) {
    const v = fd(form);
    if (form.dataset.form === 'people') {
      store.setSettings({ people: [v.p0.trim() || 'Pessoa 1', v.p1.trim() || 'Pessoa 2'] });
      toast('Guardado');
    } else if (form.dataset.form === 'gh') {
      const patch = { ghOwner: v.ghOwner.trim(), ghRepo: v.ghRepo.trim(), ghPath: v.ghPath.trim() || 'data.json' };
      if (v.ghToken.trim()) patch.ghToken = v.ghToken.trim();
      store.setConfig(patch);
      if (!sync.configured()) return toast('Preenche utilizador, repositório e token.');
      try {
        const r = await sync.testConnection();
        toast(r.msg, r.warn ? 7000 : 3000);
        await sync.syncNow();
        F.runRecurring();
      } catch (e) {
        toast(e.message, 6000);
      }
      ctx.rerender();
    } else if (form.dataset.form === 'ai') {
      const patch = { geminiModel: v.geminiModel.trim() || 'gemini-flash-latest' };
      if (v.geminiKey.trim()) patch.geminiKey = v.geminiKey.trim();
      store.setConfig(patch);
      toast('Guardado');
      ctx.rerender();
    }
  },
  async onClick(act, el, ctx) {
    if (act === 'cat') categorySheet(F.cat(el.dataset.id));
    else if (act === 'new-cat') categorySheet();
    else if (act === 'sync') {
      if (!sync.configured()) return toast('Configura primeiro o GitHub.');
      await sync.syncNow();
      toast(sync.getStatus().state === 'error' ? sync.getStatus().msg : 'Sincronizado');
      ctx.rerender();
    } else if (act === 'gh-off') {
      if (confirm('Remover o token deste dispositivo? Os dados locais ficam.')) { store.setConfig({ ghToken: '' }); sync.syncNow(); ctx.rerender(); }
    } else if (act === 'ai-off') {
      store.setConfig({ geminiKey: '' }); ctx.rerender();
    } else if (act === 'ai-test') {
      if (!AI.aiEnabled()) return toast('Guarda primeiro a chave.');
      try {
        models = await AI.listModels();
        toast(`Chave válida. ${models.length} modelos disponíveis.`);
        ctx.rerender();
      } catch (e) { toast(e.message, 5000); }
    } else if (act === 'export') {
      download(`financas-${ymd()}.json`, JSON.stringify(store.data, null, 1), 'application/json');
    } else if (act === 'csv') {
      const q = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
      const lines = [['Data', 'Conta', 'Titular', 'Categoria', 'Valor', 'Nota', 'Descritivo', 'Confirmado'].join(';')];
      for (const t of F.txList({}).reverse()) {
        const a = F.account(t.accountId);
        lines.push([t.date, q(a?.name), q(F.ownerName(a?.owner)), q(F.catOrUncat(t.categoryId).name), String(t.amount).replace('.', ','), q(t.note), q(t.desc), t.confirmed ? 'sim' : 'não'].join(';'));
      }
      download(`movimentos-${ymd()}.csv`, '\uFEFF' + lines.join('\r\n'), 'text/csv');
    } else if (act === 'reset') {
      if (confirm('Apagar todos os dados guardados neste dispositivo? (O que já está no GitHub volta na próxima sincronização.)')) {
        LS_KEYS.forEach((k) => localStorage.removeItem(k));
        location.reload();
      }
    }
  },
  onChange(el, ctx) {
    if (el.dataset.cfg === 'me') {
      store.setConfig({ me: Number(el.value), lastAccount: '' });
      toast('Guardado');
      return;
    }
    if (el.dataset.act !== 'import' || !el.files?.[0]) return;
    el.files[0].text().then((txt) => {
      try {
        const d = normalizeData(JSON.parse(txt));
        store.replaceData(mergeData(store.data, d), { local: true });
        toast('Cópia importada e junta aos dados atuais');
      } catch {
        toast('Ficheiro inválido.');
      }
      el.value = '';
    });
  },
};
