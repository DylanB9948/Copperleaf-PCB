// Shows docs/MANUAL.md inside the app (one source for the repo and in-app help).
import manualText from '../../docs/MANUAL.md?raw';
import { h, modal } from './dialogs';

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function inline(s: string) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\*([^*]+)\*/g, '<i>$1</i>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
}

/** A deliberately small Markdown renderer covering what the manual uses. */
export function renderMarkdown(md: string): { html: string; toc: { id: string; title: string }[] } {
  const out: string[] = [];
  const toc: { id: string; title: string }[] = [];
  const lines = md.split('\n');
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^#{1,3} /.test(l)) {
      const level = l.indexOf(' ');
      const text = l.slice(level + 1);
      const id = 'm-' + text.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      if (level === 2) toc.push({ id, title: text });
      out.push(`<h${level} id="${id}">${inline(text)}</h${level}>`);
      i++;
    } else if (/^---\s*$/.test(l)) {
      out.push('<hr/>');
      i++;
    } else if (l.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith('|')) {
        if (!/^\|\s*-/.test(lines[i])) rows.push(lines[i].split('|').slice(1, -1).map((c) => c.trim()));
        i++;
      }
      out.push('<table>' + rows.map((r, ri) => '<tr>' + r.map((c) => (ri === 0 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join('') + '</tr>').join('') + '</table>');
    } else if (/^(\d+\.|-) /.test(l)) {
      const ordered = /^\d+\./.test(l);
      const items: string[] = [];
      while (i < lines.length && /^(\s*)(\d+\.|-) /.test(lines[i])) {
        items.push(lines[i].replace(/^\s*(\d+\.|-) /, ''));
        i++;
      }
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
    } else if (l.trim() === '') i++;
    else {
      const para: string[] = [];
      while (i < lines.length && lines[i].trim() !== '' && !/^(#|\||---|\d+\. |- )/.test(lines[i])) para.push(lines[i++]);
      out.push(`<p>${inline(para.join(' '))}</p>`);
    }
  }
  return { html: out.join('\n'), toc };
}

export async function showManual(section?: string) {
  const { html, toc } = renderMarkdown(manualText);
  const content = h('div', { class: 'manual-content', html });
  const nav = h(
    'nav',
    { class: 'manual-toc' },
    ...toc.map((t) =>
      h('button', {
        onclick: () => content.querySelector('#' + t.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      }, t.title.replace(/^\d+\.\s*/, '')),
    ),
  );
  await modal('User manual', h('div', { class: 'manual' }, nav, content), [{ label: 'Close', value: 'close', primary: true }], {
    wide: true,
    onOpen: () => {
      if (section) content.querySelector('#' + section)?.scrollIntoView();
    },
  });
}
