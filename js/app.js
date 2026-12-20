import { store } from './store.js';
import * as sync from './sync.js';
import { toast } from './ui.js';
import { runRecurring, needsReview } from './finance.js';
import register from './views/register.js';
import movements from './views/movements.js';
import summary from './views/summary.js';
import accounts from './views/accounts.js';
import plan from './views/plan.js';
import settings from './views/settings.js';

const routes = { registar: register, movimentos: movements, resumo: summary, contas: accounts, planear: plan, definicoes: settings };
const root = document.getElementById('view');
const actionsEl = document.getElementById('viewActions');
const titleEl = document.getElementById('title');

const routeName = () => location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || 'registar';
const view = () => routes[routeName()] || register;

const ctx = { root, rerender: (scrollTop) => render(scrollTop) };

function render(scrollTop = false) {
  const v = view();
  const active = document.activeElement;
  const focusId = active && root.contains(active) ? active.id : null;
  const sel = focusId && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
  titleEl.textContent = v.title;
  document.body.dataset.view = routeName() in routes ? routeName() : 'registar';
  actionsEl.innerHTML = v.actions ? v.actions() : '';
  root.innerHTML = v.render(ctx);
  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) {
      el.focus({ preventScroll: true });
      try { if (sel) el.setSelectionRange(...sel); } catch {}
    }
  }
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === routeName()));
  const n = needsReview().length;
  const badge = document.getElementById('revBadge');
  badge.textContent = n > 99 ? '99+' : n;
  badge.hidden = !n;
  if (scrollTop) window.scrollTo(0, 0);
}

// Delegação de eventos para o ecrã atual
function delegate(type, handlerName) {
  for (const el of [root, actionsEl]) {
    el.addEventListener(type, (e) => {
      const v = view();
      if (type === 'click') {
        const a = e.target.closest('[data-act]');
        if (a && v.onClick && !(a.tagName === 'INPUT' && a.type !== 'checkbox')) v.onClick(a.dataset.act, a, ctx, e);
      } else if (type === 'submit') {
        e.preventDefault();
        v.onSubmit?.(e.target, ctx, e);
      } else v[handlerName]?.(e.target, ctx, e);
    });
  }
}
delegate('click');
delegate('submit');
delegate('input', 'onInput');
delegate('change', 'onChange');

// Teclado físico (registo rápido no computador)
document.addEventListener('keydown', (e) => {
  const v = view();
  if (!v.onKey || e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.querySelector('.sheet-wrap') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  if (v.onKey(e, ctx)) e.preventDefault();
});

// Atualizações vindas do outro dispositivo não estragam o que se está a escrever
let deferred = false;
store.subscribe((src) => {
  const a = document.activeElement;
  if (src === 'remote' && a && root.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.value) {
    deferred = true;
    return;
  }
  render();
});
root.addEventListener('focusout', () => {
  if (deferred) { deferred = false; setTimeout(() => render(), 0); }
});

window.addEventListener('hashchange', () => {
  // ao mudar de ecrã, fecha as janelas abertas
  document.querySelectorAll('.sheet-wrap.open .sheet-backdrop').forEach((b) => b.click());
  render(true);
});

// Indicador de sincronização
const syncBtn = document.getElementById('syncBtn');
sync.onStatus((s) => {
  syncBtn.dataset.state = s.state;
  syncBtn.title = { off: 'Sincronização desligada', ok: 'Sincronizado', syncing: 'A sincronizar…', pending: 'Por enviar', error: s.msg }[s.state] || '';
  if (routeName() === 'definicoes' && !root.contains(document.activeElement)) render();
});
syncBtn.addEventListener('click', async () => {
  if (!sync.configured()) { location.hash = '#/definicoes'; return; }
  await sync.syncNow();
  const s = sync.getStatus();
  toast(s.state === 'error' ? s.msg : 'Sincronizado');
});

// Mudança de dia com a app aberta: lança as fixas do dia
let day = new Date().toDateString();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && new Date().toDateString() !== day) {
    day = new Date().toDateString();
    runRecurring();
    render();
  }
});

render();
sync.start();
// as fixas são lançadas depois da primeira sincronização (evita duplicar o que o outro telemóvel já lançou)
sync.syncNow().finally(() => runRecurring());

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) toast('App atualizada — a recarregar…', 1500), setTimeout(() => location.reload(), 1200);
  });
}
