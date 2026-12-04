// Printing via a hidden frame: works in browsers and in the desktop app.

/** Print an SVG. `fit` scales it to the page; otherwise it prints at its true size (1:1). */
export function printSvg(svg: string, title: string, fit: boolean, landscape = false) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.append(frame);
  const doc = frame.contentDocument!;
  const body = svg.replace(/^<\?xml[^>]*>\s*/, '');
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title><style>
    @page { size: ${landscape ? 'landscape' : 'auto'}; margin: 10mm; }
    html, body { margin: 0; padding: 0; background: #fff; }
    svg { display: block; ${fit ? 'width: 100%; height: auto; max-height: 100vh;' : ''} }
  </style></head><body>${body}</body></html>`);
  doc.close();
  const go = () => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    setTimeout(() => frame.remove(), 60_000);
  };
  setTimeout(go, 100);
}
