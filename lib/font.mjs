// Minimal TrueType reader: text -> SVG glyph paths, so the cards look identical on every
// machine and never load a font at view time. Zero dependencies. No kerning.
import { readFileSync } from 'node:fs';

export class Font {
  constructor(path, key) {
    const b = (this.b = readFileSync(path));
    this.key = key;
    const tables = {};
    for (let i = 0; i < b.readUInt16BE(4); i++) {
      const r = 12 + i * 16;
      tables[b.toString('ascii', r, r + 4)] = b.readUInt32BE(r + 8);
    }
    this.t = tables;
    this.upm = b.readUInt16BE(tables.head + 18);
    this.longLoca = b.readInt16BE(tables.head + 50) === 1;
    this.numH = b.readUInt16BE(tables.hhea + 34);
    this.cmap = this.readCmap();
  }

  readCmap() {
    const b = this.b, base = this.t.cmap, map = new Map();
    for (let i = 0; i < b.readUInt16BE(base + 2); i++) {
      const s = base + b.readUInt32BE(base + 8 + i * 8);
      if (b.readUInt16BE(s) !== 4) continue;
      const n = b.readUInt16BE(s + 6) / 2;
      const ends = s + 14, starts = ends + n * 2 + 2, deltas = starts + n * 2, offsets = deltas + n * 2;
      for (let seg = 0; seg < n; seg++) {
        const start = b.readUInt16BE(starts + seg * 2), end = b.readUInt16BE(ends + seg * 2);
        const delta = b.readInt16BE(deltas + seg * 2), ro = b.readUInt16BE(offsets + seg * 2);
        for (let c = start; c <= end && c !== 0xffff; c++) {
          let g = ro ? b.readUInt16BE(offsets + seg * 2 + ro + (c - start) * 2) : c;
          if (!ro || g) g = (g + delta) & 0xffff;
          if (g) map.set(c, g);
        }
      }
      return map;
    }
    throw new Error('no format 4 cmap');
  }

  glyphId(ch) {
    const id = this.cmap.get(ch.codePointAt(0));
    if (id === undefined) throw new Error(`Font ${this.key} has no glyph for "${ch}"`);
    return id;
  }

  advance(id) {
    return this.b.readUInt16BE(this.t.hmtx + Math.min(id, this.numH - 1) * 4);
  }

  width(text, size, spacing = 0) {
    let w = 0;
    for (const ch of text) w += this.advance(this.glyphId(ch)) * (size / this.upm) + spacing;
    return text ? w - spacing : 0;
  }

  contours(id) {
    const b = this.b, loca = this.t.loca;
    const at = (i) => (this.longLoca ? b.readUInt32BE(loca + i * 4) : b.readUInt16BE(loca + i * 2) * 2);
    if (at(id) === at(id + 1)) return [];
    let p = this.t.glyf + at(id);
    const n = b.readInt16BE(p);
    p += 10;
    if (n < 0) return this.composite(p);
    const ends = [];
    for (let i = 0; i < n; i++, p += 2) ends.push(b.readUInt16BE(p));
    p += 2 + b.readUInt16BE(p);
    const total = ends[n - 1] + 1, flags = [];
    while (flags.length < total) {
      const f = b[p++];
      flags.push(f);
      if (f & 8) for (let r = b[p++]; r > 0; r--) flags.push(f);
    }
    const coords = (short, same) => {
      let v = 0;
      return flags.map((f) => {
        if (f & short) v += f & same ? b[p++] : -b[p++];
        else if (!(f & same)) { v += b.readInt16BE(p); p += 2; }
        return v;
      });
    };
    const xs = coords(2, 16), ys = coords(4, 32);
    let start = 0;
    return ends.map((end) => {
      const c = [];
      for (let i = start; i <= end; i++) c.push({ x: xs[i], y: ys[i], on: !!(flags[i] & 1) });
      start = end + 1;
      return c;
    });
  }

  composite(p) {
    const b = this.b, out = [];
    let flags;
    do {
      flags = b.readUInt16BE(p);
      const id = b.readUInt16BE(p + 2);
      p += 4;
      let dx, dy, a = 1, sb = 0, c = 0, d = 1;
      if (flags & 1) { dx = b.readInt16BE(p); dy = b.readInt16BE(p + 2); p += 4; }
      else { dx = b.readInt8(p); dy = b.readInt8(p + 1); p += 2; }
      const f2 = () => { const v = b.readInt16BE(p) / 16384; p += 2; return v; };
      if (flags & 8) a = d = f2();
      else if (flags & 64) { a = f2(); d = f2(); }
      else if (flags & 128) { a = f2(); sb = f2(); c = f2(); d = f2(); }
      for (const contour of this.contours(id)) {
        out.push(contour.map((q) => ({
          x: Math.round(a * q.x + c * q.y + dx), y: Math.round(sb * q.x + d * q.y + dy), on: q.on,
        })));
      }
    } while (flags & 32);
    return out;
  }

  path(id) {
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true });
    let d = '';
    for (const c of this.contours(id)) {
      let pts = c;
      const first = pts.findIndex((q) => q.on);
      pts = first < 0 ? [mid(pts[0], pts.at(-1)), ...pts] : [...pts.slice(first), ...pts.slice(0, first)];
      d += `M${pts[0].x} ${pts[0].y}`;
      for (let i = 1; i <= pts.length; i++) {
        const q = pts[i % pts.length];
        if (q.on) { d += `L${q.x} ${q.y}`; continue; }
        const next = pts[(i + 1) % pts.length];
        const end = next.on ? next : mid(q, next);
        d += `Q${q.x} ${q.y} ${end.x} ${end.y}`;
        if (next.on) i++;
      }
      d += 'Z';
    }
    return d;
  }
}
