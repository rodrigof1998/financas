// Componentes de interface: folhas (bottom sheets) e avisos.
import { esc } from './util.js';

let toastTimer;
// Aviso curto; com action = { label, onClick } mostra um botão (ex.: Desfazer)
export function toast(msg, ms = 2600, action = null) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.toggle('has-action', !!action);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = action.label;
    b.onclick = () => {
      el.classList.remove('show');
      action.onClick();
    };
    el.append(' ', b);
    ms = Math.max(ms, 5000);
  }
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

export function openSheet({ title, body, onClick, onChange, onInput, onSubmit, onClose, full = false }) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-backdrop" data-close></div>
    <div class="sheet ${full ? 'full' : ''}" role="dialog" aria-modal="true">
      <div class="sheet-grip"></div>
      <div class="sheet-head"><button type="button" class="link" data-close>Fechar</button><h2></h2><span></span></div>
      <div class="sheet-body"></div>
    </div>`;
  const titleEl = wrap.querySelector('h2');
  const bodyEl = wrap.querySelector('.sheet-body');
  const api = {
    el: wrap,
    body: bodyEl,
    state: {},
    refresh() {
      const top = bodyEl.scrollTop;
      titleEl.textContent = typeof title === 'function' ? title(api) : title || '';
      bodyEl.innerHTML = typeof body === 'function' ? body(api) : body;
      bodyEl.scrollTop = top;
    },
    close() {
      wrap.classList.remove('open');
      setTimeout(() => wrap.remove(), 260);
      onClose?.(api);
    },
  };
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return api.close();
    const a = e.target.closest('[data-act]');
    if (a && onClick) onClick(a.dataset.act, a, e, api);
  });
  wrap.addEventListener('change', (e) => onChange?.(e.target, api, e));
  wrap.addEventListener('input', (e) => onInput?.(e.target, api, e));
  wrap.addEventListener('submit', (e) => {
    e.preventDefault();
    onSubmit?.(e.target, api, e);
  });
  document.getElementById('sheetRoot').append(wrap);
  enableSwipeToClose(wrap, api);
  api.refresh();
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  return api;
}

// Arrastar a janela para baixo para fechar (pelo topo, ou pelo conteúdo quando já está no início)
function enableSwipeToClose(wrap, api) {
  const sheet = wrap.querySelector('.sheet');
  const body = wrap.querySelector('.sheet-body');
  const backdrop = wrap.querySelector('.sheet-backdrop');
  let tracking = false;
  let dragging = false;
  let fromBody = false;
  let startY = 0;
  let dy = 0;
  let t0 = 0;

  const start = (y, target) => {
    if (target.closest('input, textarea, select')) return;
    fromBody = body.contains(target);
    if (fromBody && body.scrollTop > 0) return; // deixa fazer scroll normal
    tracking = true;
    dragging = false;
    startY = y;
    dy = 0;
    t0 = Date.now();
  };
  const move = (y, e) => {
    if (!tracking) return;
    const d = y - startY;
    if (!dragging) {
      if (d < -4 || (fromBody && body.scrollTop > 0)) { tracking = false; return; }
      if (d < 8) return;
      dragging = true;
      sheet.style.transition = 'none';
      backdrop.style.transition = 'none';
    }
    if (e.cancelable) e.preventDefault();
    dy = Math.max(0, d);
    sheet.style.setProperty('--drag', `${dy}px`);
    backdrop.style.opacity = String(Math.max(0, 1 - dy / (sheet.offsetHeight || 600)));
  };
  const end = () => {
    if (!tracking) return;
    tracking = false;
    if (!dragging) return;
    dragging = false;
    sheet.style.transition = '';
    backdrop.style.transition = '';
    const speed = dy / Math.max(1, Date.now() - t0); // px/ms
    if (dy > 120 || (dy > 40 && speed > 0.6)) {
      backdrop.style.opacity = '';
      api.close();
    } else {
      sheet.style.setProperty('--drag', '0px');
      backdrop.style.opacity = '';
    }
    // evita que o fim do arrasto conte como toque num botão
    const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    wrap.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => wrap.removeEventListener('click', stop, { capture: true }), 50);
  };

  // Toque (iPhone)
  sheet.addEventListener('touchstart', (e) => e.touches.length === 1 && start(e.touches[0].clientY, e.target), { passive: true });
  sheet.addEventListener('touchmove', (e) => move(e.touches[0].clientY, e), { passive: false });
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('touchcancel', end);
  // Rato (computador): arrastar pela barra do topo
  sheet.addEventListener('mousedown', (e) => {
    if (!e.target.closest('.sheet-grip, .sheet-head') || e.target.closest('button')) return;
    start(e.clientY, e.target);
    const mm = (ev) => move(ev.clientY, ev);
    const mu = () => { end(); window.removeEventListener('mousemove', mm); window.removeEventListener('mouseup', mu); };
    window.addEventListener('mousemove', mm);
    window.addEventListener('mouseup', mu);
  });
}

export const empty =(msg, extra = '') => `<div class="empty"><p>${esc(msg)}</p>${extra}</div>`;
export const options = (list, sel) =>
  list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(l)}</option>`).join('');
