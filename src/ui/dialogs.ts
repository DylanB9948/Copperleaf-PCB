// Tiny DOM helpers for modals, prompts, menus and toasts (no framework needed).

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'style') el.setAttribute('style', String(v));
    else if (k === 'html') el.innerHTML = String(v);
    else if (k in el && typeof v !== 'string') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export interface ModalButton {
  label: string;
  value: string;
  primary?: boolean;
  danger?: boolean;
}

let openModals = 0;
export function modalOpen() {
  return openModals > 0;
}

/** Show a modal. Resolves to the clicked button's value, or null when dismissed. */
export function modal(title: string, body: Node, buttons: ModalButton[] = [{ label: 'OK', value: 'ok', primary: true }], opts: { wide?: boolean; onOpen?: () => void } = {}): Promise<string | null> {
  return new Promise((resolve) => {
    openModals++;
    const close = (v: string | null) => {
      openModals--;
      backdrop.remove();
      document.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close(null);
      } else if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) {
        const prim = buttons.find((b) => b.primary);
        if (prim) {
          e.preventDefault();
          e.stopPropagation();
          close(prim.value);
        }
      }
    };
    const dialog = h(
      'div',
      { class: 'modal' + (opts.wide ? ' wide' : ''), role: 'dialog', 'aria-label': title },
      h('div', { class: 'modal-head' }, h('h2', {}, title), h('button', { class: 'icon-btn', title: 'Close', onclick: () => close(null), html: '&times;' })),
      h('div', { class: 'modal-body' }, body),
      h('div', { class: 'modal-foot' }, ...buttons.map((b) => h('button', { class: 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : ''), onclick: () => close(b.value) }, b.label))),
    );
    const backdrop = h('div', { class: 'backdrop', onmousedown: (e: MouseEvent) => e.target === backdrop && close(null) }, dialog);
    document.body.append(backdrop);
    document.addEventListener('keydown', onKey, true);
    const first = dialog.querySelector<HTMLElement>('input, select, textarea') ?? dialog.querySelector<HTMLElement>('.btn.primary');
    setTimeout(() => {
      first?.focus();
      if (first instanceof HTMLInputElement) first.select();
      opts.onOpen?.();
    }, 0);
  });
}

export async function prompt(title: string, value = '', label = ''): Promise<string | null> {
  const input = h('input', { type: 'text', value, class: 'wide-input' });
  const body = h('div', { class: 'form' }, label ? h('label', {}, label) : null, input);
  const r = await modal(title, body, [
    { label: 'Cancel', value: 'cancel' },
    { label: 'OK', value: 'ok', primary: true },
  ]);
  return r === 'ok' ? input.value : null;
}

export async function confirm(title: string, message: string, ok = 'OK', danger = false): Promise<boolean> {
  const r = await modal(title, h('p', {}, message), [
    { label: 'Cancel', value: 'cancel' },
    { label: ok, value: 'ok', primary: true, danger },
  ]);
  return r === 'ok';
}

export function alertBox(title: string, message: string | Node) {
  return modal(title, typeof message === 'string' ? h('p', {}, message) : message);
}

let menuEl: HTMLElement | null = null;
export function closeMenu() {
  menuEl?.remove();
  menuEl = null;
}

export function contextMenu(x: number, y: number, items: { label: string; action?: () => void; disabled?: boolean; sep?: boolean }[]) {
  closeMenu();
  if (!items.length) return;
  menuEl = h(
    'div',
    { class: 'ctx-menu' },
    ...items.map((it) =>
      it.sep
        ? h('div', { class: 'sep' })
        : h(
            'button',
            {
              disabled: it.disabled,
              onclick: () => {
                closeMenu();
                it.action?.();
              },
            },
            ...it.label.split(/\s{3}/).map((part, i) => h('span', { class: i ? 'kbd' : '' }, part)),
          ),
    ),
  );
  document.body.append(menuEl);
  const r = menuEl.getBoundingClientRect();
  menuEl.style.left = Math.min(x, window.innerWidth - r.width - 4) + 'px';
  menuEl.style.top = Math.min(y, window.innerHeight - r.height - 4) + 'px';
  setTimeout(() => document.addEventListener('mousedown', (e) => !menuEl?.contains(e.target as Node) && closeMenu(), { once: true }), 0);
}

let toastTimer = 0;
export function toast(msg: string) {
  let el = document.getElementById('toast');
  if (!el) {
    el = h('div', { id: 'toast' });
    document.body.append(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('show'), 2600);
}
