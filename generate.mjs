#!/usr/bin/env node
// Builds README.md and assets/*.svg from profile.config.json.  Usage: node generate.mjs
// Zero dependencies. All animations live behind prefers-reduced-motion: no-preference,
// so the un-animated SVG is always the final, readable state.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Font } from './lib/font.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const cfg = JSON.parse(readFileSync(root + 'profile.config.json', 'utf8'));
const load = (file, key) => new Font(`${root}source/fonts/${file}.ttf`, key);
const F = {
  sans: load('Geist-Regular', 's'),
  bold: load('Geist-SemiBold', 'b'),
  mono: load('GeistMono-Regular', 'm'),
  monoBold: load('GeistMono-Bold', 'n'),
  serif: load('InstrumentSerif-Regular', 'r'),
  italic: load('InstrumentSerif-Italic', 'i'),
};
const logoSvg = readFileSync(root + cfg.logo, 'utf8');
// Keep the whole drawing (the "x" relies on a mask); only the two colours change.
const logoBody = logoSvg.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, '').replace(/\n\s*/g, '');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v) => Math.round(v * 100) / 100;

/** One SVG document: collects glyph definitions so each letter is stored once. */
class Svg {
  constructor(w, h, theme) {
    Object.assign(this, { w, h, c: cfg.themes[theme], theme, glyphs: new Map(), body: [], css: [] });
  }
  add(s) { this.body.push(s); }
  glyph(font, ch) {
    const g = font.glyphId(ch), id = font.key + g;
    if (!this.glyphs.has(id)) this.glyphs.set(id, font.path(g));
    return this.glyphs.get(id) ? id : null;
  }
  /** Returns the markup of a line of text set in real font outlines. */
  run(str, x, y, { font = F.sans, size = 16, fill = this.c.fg, anchor = 'start', spacing = 0, cls = '', style = '' } = {}) {
    const width = font.width(str, size, spacing);
    if (anchor === 'middle') x -= width / 2;
    if (anchor === 'end') x -= width;
    const s = size / font.upm;
    let adv = 0, uses = '';
    for (const ch of str) {
      const id = this.glyph(font, ch);
      if (id) uses += `<use href="#${id}" x="${Math.round(adv)}"/>`;
      adv += font.advance(font.glyphId(ch)) + spacing / s;
    }
    const inner = `<g transform="translate(${n(x)} ${n(y)}) scale(${+s.toFixed(5)} ${-s.toFixed(5)})" fill="${fill}">${uses}</g>`;
    return cls ? `<g class="${cls}" style="${style}">${inner}</g>` : inner;
  }
  text(str, x, y, o = {}) { this.add(this.run(str, x, y, o)); return (o.font || F.sans).width(str, o.size || 16, o.spacing || 0); }
  wrap(str, width, font, size) {
    const lines = [''];
    for (const word of str.split(' ')) {
      const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
      if (font.width(next, size) > width && lines.at(-1)) lines.push(word);
      else lines[lines.length - 1] = next;
    }
    return lines;
  }
  logo(x, y, height, fill = this.c.fg) {
    const s = height / 65;
    const body = logoBody.replace(/fill="black"/g, `fill="${fill}"`).replace(/fill="#3C8BE5"/gi, `fill="${this.c.accent}"`);
    return `<g transform="translate(${n(x)} ${n(y)}) scale(${+s.toFixed(4)})">${body}</g>`;
  }
  card(radius = 14, height = this.h) {
    this.add(`<rect x=".5" y=".5" width="${this.w - 1}" height="${height - 1}" rx="${radius}" fill="${this.c.bg}" stroke="${this.c.border}"/>`);
  }
  toString(label) {
    const defs = [...this.glyphs].filter(([, d]) => d).map(([id, d]) => `<path id="${id}" d="${d}"/>`).join('');
    const css = this.css.length ? `<style>@media (prefers-reduced-motion: no-preference){${this.css.join('')}}</style>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img" aria-label="${esc(label)}">` +
      `<title>${esc(label)}</title>${css}<defs>${defs}</defs>${this.body.join('')}</svg>\n`;
  }
}

const RISE = '@keyframes rise{from{opacity:0;transform:translateY(8px)}}.rise{animation:rise .7s cubic-bezier(.2,.7,.2,1) both}';
const FADE = '@keyframes fade{from{opacity:0}}.fade{animation:fade .45s ease-out both}';
const delay = (s) => `animation-delay:${n(s)}s`;
const TIDE = '@keyframes tide{to{transform:translateX(-240px)}}.tide{animation:tide linear infinite}';

/** Sea horizon: three seamless waves (period 240) drifting at different speeds, clipped to "#clip". */
function tides(svg, base) {
  const { c, w } = svg;
  const wave = (yy, amp) => {
    let d = `M0 ${yy}q60 ${-amp} 120 0`;
    for (let x = 120; x < w + 360; x += 120) d += 't120 0';
    return d;
  };
  svg.add(`<g clip-path="url(#clip)" fill="none" stroke="${c.accent}" stroke-linecap="round">` +
    [[0, 9, 1, 1.6, 11], [14, 12, 0.55, 1.4, 17], [28, 8, 0.25, 1.2, 23]]
      .map(([dy, amp, op, sw, dur]) => `<path class="tide" style="animation-duration:${dur}s" d="${wave(base + dy, amp * 2)}" stroke-opacity="${op}" stroke-width="${sw}"/>`)
      .join('') + '</g>');
}

/** Clipped dot grid and coral glow shared by the hero and the footer. */
function backdrop(svg, glowX) {
  const { c, w, h, theme } = svg;
  svg.add(`<defs><clipPath id="clip"><rect width="${w}" height="${h}" rx="14"/></clipPath>` +
    `<pattern id="dots" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="${c.border}"/></pattern>` +
    `<radialGradient id="glow"><stop offset="0" stop-color="${c.accent}" stop-opacity="${theme === 'dark' ? 0.22 : 0.18}"/><stop offset="1" stop-color="${c.accent}" stop-opacity="0"/></radialGradient></defs>`);
  svg.card();
  svg.add(`<g clip-path="url(#clip)"><rect width="${w}" height="${h}" fill="url(#dots)"/>` +
    `<ellipse cx="${w * glowX}" cy="${h}" rx="${w * 0.6}" ry="${h * 0.7}" fill="url(#glow)"/></g>`);
}

// ---------------------------------------------------------------- hero
function hero(theme, mobile) {
  const h = cfg.hero;
  const svg = new Svg(mobile ? 360 : 846, mobile ? 404 : 340, theme);
  const { c, w } = svg;
  const pad = mobile ? 24 : 40;
  svg.css.push(RISE, TIDE);
  backdrop(svg, 0.82);

  svg.add(svg.logo(pad, 26, mobile ? 30 : 32));
  svg.text(h.location.toUpperCase(), w - pad, mobile ? 40 : 43, { font: F.mono, size: mobile ? 10.5 : 12, fill: c.muted, anchor: 'end', spacing: 1 });

  let y;
  if (mobile) {
    svg.text(h.name[0], pad - 2, 132, { font: F.serif, size: 72, cls: 'rise', style: delay(0.1) });
    svg.text(h.name[1], pad - 2, 196, { font: F.serif, size: 72, cls: 'rise', style: delay(0.2) });
    y = 232;
  } else {
    svg.text(h.name.join(' '), pad - 3, 152, { font: F.serif, size: 82, cls: 'rise', style: delay(0.1) });
    y = 190;
  }
  svg.add(`<rect x="${pad}" y="${y - 11}" width="8" height="8" rx="2" fill="${c.accent}"/>`);
  svg.text(h.role, pad + 18, y, { font: F.bold, size: mobile ? 17 : 19, cls: 'rise', style: delay(0.35) });

  const size = mobile ? 25 : 27;
  const full = `${h.headline} ${h.headlineAccent}`;
  const lines = svg.wrap(full, w - pad * 2, F.italic, size);
  let ly = y + (mobile ? 40 : 42);
  const accentWords = h.headlineAccent.split(' ').length, total = full.split(' ').length;
  let seen = 0;
  let line = '';
  for (const text of lines) {
    const words = text.split(' ');
    const cut = Math.max(0, Math.min(words.length, total - accentWords - seen));
    const head = words.slice(0, cut).join(' '), tail = words.slice(cut).join(' ');
    const headWidth = head ? F.italic.width(head + (tail ? ' ' : ''), size) : 0;
    line += (head ? svg.run(head, pad, ly, { font: F.italic, size, fill: c.muted }) : '') +
      (tail ? svg.run(tail, pad + headWidth, ly, { font: F.italic, size, fill: c.accentText }) : '');
    seen += words.length;
    ly += size * 1.15;
  }
  svg.add(`<g class="rise" style="${delay(0.5)}">${line}</g>`);

  tides(svg, svg.h - (mobile ? 46 : 48));
  return svg.toString(`${h.name.join(' ')}, ${h.role}, ${h.location}. ${full}`);
}

// ---------------------------------------------------------------- terminal
// Two commands side by side (stacked on mobile): who I am, then the stack by use.
function terminal(theme, mobile) {
  const t = cfg.terminal;
  const w = mobile ? 360 : 846, pad = mobile ? 18 : 28;
  const size = mobile ? 14 : 16, lh = mobile ? 24 : 28;
  const keyW = mobile ? 70 : 78, split = 372;
  const boxes = mobile
    ? [{ x: pad, width: w - pad * 2 }, { x: pad, width: w - pad * 2 }]
    : [{ x: pad, width: split - pad - 16 }, { x: split + 28, width: w - split - 28 - pad }];

  // Lay out first to know the height.
  const probe = new Svg(1, 1, theme);
  const columns = t.columns.map((col, i) => {
    const rows = col.rows.map(([k, v]) => [k, probe.wrap(v, boxes[i].width - keyW, F.mono, size)]);
    return { ...col, ...boxes[i], rows, lines: rows.reduce((a, [, v]) => a + v.length, 0) };
  });
  const top = 74;
  columns[0].y = top;
  columns[1].y = mobile ? top + (columns[0].lines + 1) * lh + 22 : top;
  const bottom = Math.max(...columns.map((c) => c.y + (c.lines + 1) * lh));
  const h = Math.round(bottom + 24);

  const svg = new Svg(w, h, theme);
  const { c } = svg;
  svg.css.push(FADE, '@keyframes type{from{clip-path:inset(0 100% 0 0)}}.type{animation:type .6s steps(12,end) both}',
    '@keyframes blink{50%{opacity:0}}.cursor{animation:blink 1.1s step-end infinite}');
  svg.card(12);
  svg.add(`<path d="M0 40.5H${w}" stroke="${c.border}"/>`);
  [c.accent, c.border, c.border].forEach((fill, i) => svg.add(`<circle cx="${pad + i * 18}" cy="20.5" r="5.5" fill="${fill}"/>`));
  svg.text(t.title, w / 2, 25, { font: F.mono, size: 12.5, fill: c.muted, anchor: 'middle' });

  let at = 0.2;
  for (const col of columns) {
    let y = col.y;
    svg.text('$', col.x, y, { font: F.monoBold, size, fill: c.accentText });
    svg.add(`<g class="type" style="${delay(at)}">${svg.run(col.command, col.x + size * 1.2, y, { font: F.monoBold, size })}</g>`);
    at += 0.5;
    y += lh + 6;
    for (const [key, lines] of col.rows) {
      let g = svg.run(key, col.x, y, { font: F.mono, size, fill: c.accentText });
      for (const line of lines) { g += svg.run(line, col.x + keyW, y, { font: F.mono, size }); y += lh; }
      svg.add(`<g class="fade" style="${delay(at)}">${g}</g>`);
      at += 0.14;
    }
  }
  const rule = mobile ? `M${pad} ${columns[1].y - 30}H${w - pad}` : `M${split}.5 ${top - 14}V${h - 22}`;
  svg.add(`<path d="${rule}" stroke="${c.border}" stroke-dasharray="2 5"/>`);
  // The cursor closes the shorter column on desktop, the whole session on mobile.
  const last = mobile ? columns[1] : columns.reduce((a, b) => (b.lines < a.lines ? b : a));
  const cy = last.y + lh + 6 + last.lines * lh;
  svg.add(`<g class="fade" style="${delay(at)}">${svg.run('$', last.x, cy, { font: F.monoBold, size, fill: c.accentText })}` +
    `<rect class="cursor" x="${last.x + size * 1.2}" y="${cy - size + 3}" width="${size * 0.6}" height="${size + 2}" fill="${c.fg}"/></g>`);
  return svg.toString(terminalAlt());
}
const terminalAlt = () => `Terminal window. ${cfg.terminal.columns.map((col) => `${col.command}: ${col.rows.map(([k, v]) => `${k}: ${v}`).join('; ')}`).join('. ')}.`;

// ---------------------------------------------------------------- journey
function journey(theme, mobile) {
  const j = cfg.journey, count = j.steps.length;
  const w = mobile ? 360 : 846;
  const probe = new Svg(1, 1, theme);
  const caption = probe.wrap(j.caption, w - 56, F.italic, 21);
  const h = (mobile ? 30 + count * 82 : 164) + caption.length * 26 + 14;
  const svg = new Svg(w, h, theme);
  const { c } = svg;
  svg.css.push(FADE, '@keyframes draw{from{stroke-dashoffset:1}}.draw{animation:draw 1.6s ease-in-out both}',
    '@keyframes pulse{from{r:6px;opacity:.7}to{r:17px;opacity:0}}.pulse{animation:pulse 2.4s ease-out infinite}');
  svg.card();
  const col = (w - 56) / count;
  const pos = (i) => (mobile ? [34, 46 + i * 82] : [34 + i * col, 40]);
  const [ax, ay] = pos(0), [bx, by] = pos(count - 1);
  svg.add(`<path class="draw" d="M${ax} ${ay}L${bx} ${by}" pathLength="1" stroke-dasharray="1" stroke="${c.border}" stroke-width="2" fill="none"/>`);
  j.steps.forEach((step, i) => {
    const [x, y] = pos(i), last = i === count - 1;
    if (last) svg.add(`<circle class="pulse" cx="${x}" cy="${y}" r="6" fill="none" stroke="${c.accent}" stroke-width="1.5" opacity="0"/>`);
    svg.add(`<circle cx="${x}" cy="${y}" r="6" fill="${last ? c.accent : c.bg}" stroke="${last ? c.accent : c.muted}" stroke-width="2"/>`);
    const tx = mobile ? x + 26 : x - 6, ty = mobile ? y + 7 : y + 40;
    const g = svg.run(step.place, tx, ty, { font: F.serif, size: mobile ? 24 : 23, fill: last ? c.accentText : c.fg }) +
      svg.run(step.title, tx, ty + 24, { font: F.bold, size: mobile ? 14 : 16 }) +
      svg.run(step.note, tx, ty + 45, { size: mobile ? 14 : 15.5, fill: c.muted });
    svg.add(`<g class="fade" style="${delay(0.25 + i * 0.35)}">${g}</g>`);
  });
  const top = h - 14 - caption.length * 26;
  svg.add(`<path d="M28 ${top - 6}H${w - 28}" stroke="${c.border}"/>`);
  caption.forEach((line, i) => svg.text(line, 28, top + 20 + i * 26, { font: F.italic, size: 21, fill: c.muted }));
  return svg.toString(journeyAlt());
}
const journeyAlt = () => `Journey: ${cfg.journey.steps.map((s) => `${s.place} (${s.title}, ${s.note})`).join(', then ')}. ${cfg.journey.caption}`;

// ---------------------------------------------------------------- project cards
const ICONS = {
  bars: ['M4 36H36', 'M9 36V22', 'M20 36V10', 'M31 36V17'],
  hive: ['M13 3l8 4.600v9.200l-8 4.600-8-4.600V7.600Z', 'M29 3l8 4.600v9.200l-8 4.600-8-4.600V7.600Z', 'M21 16.800l8 4.600v9.200l-8 4.600-8-4.600v-9.200Z'],
  books: ['M5 36V7h8v29Z', 'M16 36V11h7v25Z', 'M26 36l5-27 7 1.300-5 27Z'],
  tabs: ['M3 36V14h34v22Z', 'M6 14V6h10v8', 'M19 14V6h10v8', 'M10 23h20', 'M10 29h13'],
};
function project(item, index, theme, mobile) {
  const w = mobile ? 340 : 400, pad = 22, size = 15, small = 14, gap = 10;
  const probe = new Svg(1, 1, theme);
  const layout = (p) => ({
    lines: probe.wrap(p.description, w - pad * 2, F.sans, size),
    points: p.points.map((text) => probe.wrap(text, w - pad * 2 - 16, F.sans, small)),
  });
  // Every card of one layout shares the same height so rows stay aligned.
  const count = (l) => [l.lines.length, l.points.reduce((a, v) => a + v.length, 0)];
  const all = cfg.projects.items.map((p) => count(layout(p)));
  const [most, mostPoints] = [0, 1].map((i) => Math.max(...all.map((a) => a[i])));
  const h = 166 + most * 22 + mostPoints * 21;
  const { lines, points } = layout(item);
  // The transparent strip under the card keeps stacked cards apart.
  const svg = new Svg(w, h + gap, theme);
  const { c } = svg;
  svg.css.push('@keyframes draw{from{stroke-dashoffset:1}}.draw{animation:draw 1.4s ease-in-out both}');
  svg.card(14, h);
  svg.text(item.kind.toUpperCase(), pad, 36, { font: F.mono, size: 11.5, fill: c.accentText, spacing: 1.2 });
  svg.text(item.name, pad, 76, { font: F.serif, size: 34 });
  svg.add(`<g transform="translate(${w - pad - 40} 22)" fill="none" stroke="${c.accent}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">` +
    ICONS[item.icon].map((d, i) => `<path class="draw" style="${delay(0.2 + i * 0.15)}" pathLength="1" stroke-dasharray="1" d="${d}"/>`).join('') + '</g>');
  lines.forEach((line, i) => svg.text(line, pad, 108 + i * 22, { size }));
  let y = 108 + most * 22 + 10;
  for (const point of points) {
    svg.add(`<rect x="${pad}" y="${y - 7}" width="5" height="5" rx="1.5" fill="${c.accent}"/>`);
    for (const line of point) { svg.text(line, pad + 16, y, { size: small, fill: c.muted }); y += 21; }
  }
  svg.add(`<path d="M${pad} ${h - 46}H${w - pad}" stroke="${c.border}"/>`);
  svg.text(item.stack, pad, h - 19, { font: F.mono, size: 11.5, fill: c.faint });
  svg.text('↗', w - pad, h - 18, { font: F.bold, size: 18, fill: c.accentText, anchor: 'end' });
  return svg.toString(projectAlt(item));
}
const projectAlt = (p) => `${p.name} (${p.kind}): ${p.description} ${p.points.join('. ')}. Built with ${p.stack}. ${p.linkLabel}.`;

// ---------------------------------------------------------------- how I work
function practices(theme, mobile) {
  const items = cfg.practices.items;
  const w = mobile ? 360 : 846, pad = mobile ? 22 : 28, cols = mobile ? 1 : 2;
  const cellW = (w - pad * 2) / cols, textX = 34;
  const titleSize = mobile ? 23 : 25, noteSize = mobile ? 14 : 15;
  const probe = new Svg(1, 1, theme);
  const cells = items.map((p) => ({
    title: probe.wrap(p.title, cellW - textX - 8, F.serif, titleSize),
    note: probe.wrap(p.note, cellW - textX - 8, F.sans, noteSize),
  }));
  const rows = [];
  for (let i = 0; i < cells.length; i += cols) {
    rows.push(Math.max(...cells.slice(i, i + cols).map((x) => x.title.length * 26 + x.note.length * 21)) + 30);
  }
  const h = rows.reduce((a, b) => a + b, 0) + 12;
  const svg = new Svg(w, h, theme);
  const { c } = svg;
  svg.css.push(FADE);
  svg.card();
  let top = 6;
  rows.forEach((rowH, r) => {
    if (r) svg.add(`<path d="M${pad} ${top}.5H${w - pad}" stroke="${c.border}"/>`);
    cells.slice(r * cols, r * cols + cols).forEach((cell, k) => {
      const i = r * cols + k, x = pad + k * cellW;
      let y = top + 34;
      let g = svg.run(String(i + 1).padStart(2, '0'), x, y - 2, { font: F.monoBold, size: 13, fill: c.accentText });
      for (const line of cell.title) { g += svg.run(line, x + textX, y, { font: F.serif, size: titleSize }); y += 26; }
      y -= 2;
      for (const line of cell.note) { g += svg.run(line, x + textX, y, { size: noteSize, fill: c.muted }); y += 21; }
      svg.add(`<g class="fade" style="${delay(0.2 + i * 0.2)}">${g}</g>`);
    });
    top += rowH;
  });
  return svg.toString(practicesAlt());
}
const practicesAlt = () => `${cfg.practices.heading}: ${cfg.practices.items.map((p) => `${p.title} ${p.note}`).join(' ')}`;

// ---------------------------------------------------------------- footer
function footer(theme, mobile) {
  const f = cfg.footer;
  const w = mobile ? 360 : 846, h = mobile ? 318 : 290;
  const svg = new Svg(w, h, theme);
  const { c } = svg;
  svg.css.push(RISE, TIDE);
  backdrop(svg, 0.5);
  const mid = w / 2, size = mobile ? 34 : 44;
  const o = { anchor: 'middle' };
  let y = mobile ? 58 : 66;
  svg.text(f.title, mid, y, { ...o, font: F.serif, size, cls: 'rise', style: delay(0.1) });
  y += size + 2;
  svg.text(f.accent, mid, y, { ...o, font: F.italic, size, fill: c.accentText, cls: 'rise', style: delay(0.25) });
  y += 34;
  svg.text(f.note, mid, y, { ...o, size: mobile ? 14 : 16, fill: c.muted });
  y += 18;
  const bw = F.bold.width(f.button, 15) + 62;
  svg.add(`<rect x="${n(mid - bw / 2)}" y="${y}" width="${n(bw)}" height="42" rx="21" fill="${c.accent}"/>`);
  svg.text(`${f.button}  ↗`, mid, y + 26, { ...o, font: F.bold, size: 15, fill: '#0a0a0a' });
  y += 68;
  svg.text(f.mail, mid, y, { ...o, font: F.mono, size: mobile ? 13 : 14 });
  tides(svg, h - (mobile ? 38 : 34));
  return svg.toString(footerAlt());
}
const footerAlt = () => `${cfg.footer.title} ${cfg.footer.accent} ${cfg.footer.note} ${cfg.footer.button}: ${cfg.footer.mail}`;

// ---------------------------------------------------------------- contact buttons
function button(link, theme) {
  const svg = new Svg(140, 48, theme);
  const { c } = svg;
  const fg = link.primary ? '#0a0a0a' : c.fg;
  svg.add(`<rect x=".5" y="4.5" width="139" height="39" rx="19.5" fill="${link.primary ? c.accent : c.bg}" stroke="${link.primary ? c.accent : c.border}"/>`);
  const width = F.bold.width(link.label, 14) + 8 + F.bold.width('↗', 14);
  const x = 70 - width / 2;
  svg.text(link.label, x, 29, { font: F.bold, size: 14, fill: fg });
  svg.text('↗', x + width, 29, { font: F.bold, size: 14, fill: link.primary ? fg : c.accentText, anchor: 'end' });
  return svg.toString(link.label);
}

// ---------------------------------------------------------------- write everything
mkdirSync(root + 'assets', { recursive: true });
for (const f of readdirSync(root + 'assets')) if (f.endsWith('.svg')) rmSync(root + 'assets/' + f);

const write = (name, content) => writeFileSync(`${root}assets/${name}.svg`, content);
for (const theme of ['dark', 'light']) {
  for (const mobile of [false, true]) {
    const suffix = `-${theme}${mobile ? '-mobile' : ''}`;
    write('hero' + suffix, hero(theme, mobile));
    write('terminal' + suffix, terminal(theme, mobile));
    write('journey' + suffix, journey(theme, mobile));
    write('practices' + suffix, practices(theme, mobile));
    write('footer' + suffix, footer(theme, mobile));
    cfg.projects.items.forEach((p, i) => write(`project-${p.id}${suffix}`, project(p, i, theme, mobile)));
  }
  for (const link of cfg.links) write(`link-${link.id}-${theme}`, button(link, theme));
}

/** <picture> with theme and layout variants. The <img> fallback is the dark mobile one. */
function picture(name, alt, width) {
  const small = `(max-width: ${cfg.breakpoint - 1}px)`;
  const big = `(min-width: ${cfg.breakpoint}px)`;
  return `<picture>` +
    `<source media="(prefers-color-scheme: light) and ${small}" srcset="assets/${name}-light-mobile.svg">` +
    `<source media="(prefers-color-scheme: light) and ${big}" srcset="assets/${name}-light.svg">` +
    `<source media="${big}" srcset="assets/${name}-dark.svg">` +
    `<img src="assets/${name}-dark-mobile.svg" width="${width}" alt="${esc(alt)}">` +
    `</picture>`;
}
const link = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
const h = cfg.hero;

const readme = `<!-- Generated by generate.mjs from profile.config.json: edit the config, then run "node generate.mjs". -->

<p>${link(h.url, picture('hero', `${h.name.join(' ')}, ${h.role}, ${h.location}. ${h.headline} ${h.headlineAccent}`, '100%'))}</p>

<p align="center">
${cfg.links.map((l) => link(l.url, `<picture><source media="(prefers-color-scheme: light)" srcset="assets/link-${l.id}-light.svg"><img src="assets/link-${l.id}-dark.svg" width="140" alt="${esc(l.label)}"></picture>`)).join('\n')}
</p>

<p>${picture('terminal', terminalAlt(), '100%')}</p>

<h3>${esc(cfg.journey.heading)}</h3>

<p>${picture('journey', journeyAlt(), '100%')}</p>

<h3>${esc(cfg.projects.heading)}</h3>

<p align="center">
${cfg.projects.items.map((p) => link(p.url, picture('project-' + p.id, projectAlt(p), '408'))).join('\n')}
</p>

<p align="center">
Also: ${cfg.projects.more.map((m) => link(m.url, esc(m.label).replace(/ /g, '&nbsp;'))).join(' · ')}
</p>

<h3>${esc(cfg.practices.heading)}</h3>

<p>${picture('practices', practicesAlt(), '100%')}</p>

<p>${link(cfg.footer.url, picture('footer', footerAlt(), '100%'))}</p>
`;
writeFileSync(root + 'README.md', readme);
console.log(`README.md + ${readdirSync(root + 'assets').length} SVG files written`);
