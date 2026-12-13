const shapes = {
  workspace:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  history:'M3 11a9 9 0 119 10 9 9 0 01-7-3M3 4v7h6m3-4v5l3 2',
  terminal:'M3 5h18v14H3zM7 9l3 3-3 3m6 0h4',
  plus:'M12 5v14M5 12h14',close:'M6 6l12 12M18 6L6 18',
  settings:'M9 4l1-2h4l1 2 2 1 2-.2 2 3.4L20 10v4l1 1.8-2 3.4-2-.2-2 1-1 2h-4l-1-2-2-1-2 .2-2-3.4L4 14v-4L3 8.2l2-3.4L7 5zM15.5 12a3.5 3.5 0 11-7 0 3.5 3.5 0 017 0',
  upload:'M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 002 2h12a2 2 0 002-2v-4',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 002 2h12a2 2 0 002-2v-4',
  video:'M4 5h10a2 2 0 012 2v10a2 2 0 01-2 2H4a2 2 0 01-2-2V7a2 2 0 012-2M16 10l6-4v12l-6-4',
  file:'M14 2H5v20h14V7zM14 2v6h5M9 12h6m-6 4h4',
  film:'M3 4h18v16H3zM7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4',
  branch:'M6 3v12a3 3 0 100 6 3 3 0 100-6zm12-6a3 3 0 100-6 3 3 0 100 6zm0 0c0 7-9 3-11 7',
  notes:'M12 4H4v16h16v-8m-10 2 1-4 8-8 3 3-8 8z',
  copy:'M10 8h10a1 1 0 011 1v11a1 1 0 01-1 1H10a1 1 0 01-1-1V9a1 1 0 011-1zM5 16H3V3h12v2',
  play:'M6 4l13 8-13 8z', pause:'M6 4h4v16H6zM14 4h4v16h-4z',
  volume:'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m3-11q7 7 0 14',
  muted:'M3 9h4l5-5v16l-5-5H3zM16 9l6 6m-6 0 6-6',
  full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  check:'M21 12a9 9 0 11-18 0 9 9 0 1118 0M8 12l3 3 5-6',
  fail:'M21 12a9 9 0 11-18 0 9 9 0 1118 0M9 9l6 6M15 9l-6 6',
  code:'M8 6l-6 6 6 6m8-12 6 6-6 6m-2-15-4 18',
  bug:'M6 13a6 6 0 0012 0v-3H6zM8 10V8a4 4 0 018 0v2M9 5 7 2m8 3 2-3M6 10 3 7m3 6H2m5 3-4 3m15-9 3-3m-3 6h4m-5 3 4 3m-9-5v5',
  spark:'M10 4c1 7 2 8 9 9-7 1-8 2-9 9-1-7-2-8-9-9 7-1 8-2 9-9zM19 2v6m-3-3h6',
  wrench:'M21 6a6 6 0 01-8 8l-7 7a2.8 2.8 0 01-4-4l7-7a6 6 0 018-8l-4 4 4 4z',
  list:'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  clock:'M21 12a9 9 0 11-18 0 9 9 0 1118 0M12 7v5l3 2',
  mic:'M9 5a3 3 0 016 0v7a3 3 0 01-6 0zM5 11a7 7 0 0014 0M12 18v4m-4 0h8',
  screen:'M3 4h18v13H3zM12 17v4m-4 0h8',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 018 0v3m-4 5v2',
};

export function icon(name, size = 17) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const path = document.createElementNS(svg.namespaceURI,'path');
  const fill = ['play','pause'].includes(name);
  for (const [key,value] of Object.entries({
    viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true, stroke: 'currentColor',
    'stroke-width': fill ? 1 : 1.8, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
    fill: fill ? 'currentColor' : 'none',
  })) svg.setAttribute(key, value);
  path.setAttribute('d', shapes[name]);
  svg.append(path);
  return svg;
}

export function element(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

export function button(name, label, fn, cls = 'plain') {
  const btn = element('button', cls);
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.append(icon(name));
  btn.onclick = fn;
  return btn;
}
