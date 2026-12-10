// Halphy web art generator (TASK-266). Zero deps: draws char-grid pixel art and
// writes PNG/SVG with node:zlib + a minimal PNG encoder.  Run: node scripts/web-art/make-art.mjs
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "docs");
mkdirSync(join(root, "assets", "halphy"), { recursive: true });

// palette letters -> color ('.' = transparent)
const PAL = {
  o: "#ff9a1f", d: "#7a3d00", l: "#ffd39a", p: "#b07fff", q: "#3a1a6e",
  t: "#cfe3ff", c: "#8bd6ff", k: "#05060a", x: "#2a1500", g: "#0d1220",
};
const rgba = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(255);

// ---- PNG encoder -----------------------------------------------------------
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const t = Buffer.from(type), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
};
function png(w, h, px) { // px: Uint8Array RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(px.buffer, px.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// ---- sprite grid helpers ---------------------------------------------------
const W = 40, H = 40;
const blank = (w = W, h = H) => Array.from({ length: h }, () => Array(w).fill("."));
const rect = (g, x0, y0, x1, y1, ch) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (g[y] && x >= 0 && x < g[0].length) g[y][x] = ch; };
const box = (g, x0, y0, x1, y1, fill, edge = "x") => { rect(g, x0, y0, x1, y1, edge); rect(g, x0 + 1, y0 + 1, x1 - 1, y1 - 1, fill); };

function frame(i) {
  const g = blank();
  const bob = [0, 0, 1, 1, 1, 1, 0, 0][i];             // gentle body bob
  const dy = bob;
  const scanX = 12 + Math.round((i / 7) * 15);          // visor scan column sweeps L->R
  const blink = i === 5;                                // eyes blink
  const tip = i % 4 < 2 ? "c" : "p";                    // antenna light alternates
  const wave = [0, 1, 2, 1, 0, 1, 2, 1][i];             // right arm wave height

  // antenna
  rect(g, 19, 3 + dy, 20, 7 + dy, "x"); rect(g, 19, 4 + dy, 20, 7 + dy, "d");
  box(g, 17, 0 + dy, 22, 3 + dy, tip, "x");
  // ears
  box(g, 5, 13 + dy, 8, 19 + dy, "p", "x"); box(g, 31, 13 + dy, 34, 19 + dy, "p", "x");
  // head
  box(g, 7, 8 + dy, 32, 23 + dy, "o");
  rect(g, 8, 9 + dy, 31, 9 + dy, "l"); rect(g, 8, 22 + dy, 31, 22 + dy, "d");
  rect(g, 8, 10 + dy, 8, 21 + dy, "l"); rect(g, 31, 10 + dy, 31, 21 + dy, "d");
  // visor
  box(g, 10, 12 + dy, 29, 20 + dy, "k", "q"); rect(g, 11, 13 + dy, 28, 13 + dy, "g");
  // eyes
  const eyeY = blink ? 16 : 15, eyeH = blink ? 0 : 3;
  rect(g, 14, eyeY + dy, 17, eyeY + eyeH + dy, "t"); rect(g, 22, eyeY + dy, 25, eyeY + eyeH + dy, "t");
  // scan line sweeping the visor
  for (let y = 14; y <= 19; y++) g[y + dy][scanX] = "c";
  // mouth/vent
  rect(g, 16, 21 + dy, 23, 21 + dy, "x");
  // neck + body
  rect(g, 17, 24 + dy, 22, 25 + dy, "x");
  box(g, 11, 26 + dy, 28, 36, "o");
  rect(g, 12, 27 + dy, 27, 27 + dy, "l"); rect(g, 12, 35, 27, 35, "d");
  // chest panel
  box(g, 15, 29 + dy, 24, 33 + dy, "q", "x");
  rect(g, 16, 30 + dy, 18, 32 + dy, i % 2 ? "p" : "c"); rect(g, 21, 30 + dy, 23, 32 + dy, i % 2 ? "c" : "p");
  // left arm (static), right arm waves up
  box(g, 6, 27 + dy, 10, 35, "o"); rect(g, 7, 36, 9, 37, "x"); rect(g, 7, 36, 9, 36, "l");
  const ay = 27 + dy - wave * 3;
  box(g, 29, ay, 33, 35, "o");
  rect(g, 30, ay - 2, 32, ay - 1, "l"); rect(g, 29, ay - 3, 33, ay - 3, "x"); rect(g, 29, ay - 2, 29, ay - 1, "x"); rect(g, 33, ay - 2, 33, ay - 1, "x");
  // feet
  box(g, 12, 37, 18, 39, "d"); box(g, 21, 37, 27, 39, "d");
  return g;
}

function render(g, scale) {
  const w = g[0].length * scale, h = g.length * scale, px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = g[(y / scale) | 0][(x / scale) | 0]; if (ch === ".") continue;
    px.set(rgba(PAL[ch]), (y * w + x) * 4);
  }
  return { w, h, px };
}
const save = (p, g, s) => { const { w, h, px } = render(g, s); writeFileSync(join(root, p), png(w, h, px)); };
const crop = (g, x0, y0, x1, y1) => g.slice(y0, y1 + 1).map((r) => r.slice(x0, x1 + 1));

const frames = Array.from({ length: 8 }, (_, i) => frame(i));
frames.forEach((g, i) => save(`assets/halphy/${i}.png`, g, 6));

// logo = head (antenna + head + ears), 32 wide x 24 tall
const head = crop(frames[0], 4, 0, 35, 23);
save("assets/halphy/logo.png", head, 6);
{ // square 32x32 favicon: head padded & centred, as PNG (x2 = 64px) and crisp SVG rects
  const sq = blank(32, 32); head.forEach((r, y) => r.forEach((c, x) => { sq[y + 4][x] = c; }));
  save("favicon.png", sq, 2);
  const rects = [];
  sq.forEach((r, y) => { let x = 0; while (x < 32) { const c = r[x]; if (c === ".") { x++; continue; } let e = x; while (e + 1 < 32 && r[e + 1] === c) e++; rects.push(`<rect x="${x}" y="${y}" width="${e - x + 1}" height="1" fill="${PAL[c]}"/>`); x = e + 1; } });
  writeFileSync(join(root, "favicon.svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" shape-rendering="crispEdges">${rects.join("")}</svg>\n`);
}

// og card 1200x630: dark bg, logo + HALPHY in a 5x7 block font, scanlines
const FONT = {
  H: ["X...X", "X...X", "X...X", "XXXXX", "X...X", "X...X", "X...X"], A: [".XXX.", "X...X", "X...X", "XXXXX", "X...X", "X...X", "X...X"],
  L: ["X....", "X....", "X....", "X....", "X....", "X....", "XXXXX"], P: ["XXXX.", "X...X", "X...X", "XXXX.", "X....", "X....", "X...."],
  Y: ["X...X", "X...X", ".X.X.", ".X.X.", "..X..", "..X..", "..X.."],
};
{
  const OW = 1200, OH = 630, px = new Uint8Array(OW * OH * 4); const bg = rgba("#05060a");
  for (let i = 0; i < OW * OH; i++) px.set(bg, i * 4);
  const fill = (x0, y0, w, h, c) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x >= 0 && x < OW && y >= 0 && y < OH) px.set(rgba(c), (y * OW + x) * 4); };
  const lg = render(head, 10); // 320x260
  const lx = 90, ly = 195;
  for (let y = 0; y < lg.h; y++) for (let x = 0; x < lg.w; x++) { const o = (y * lg.w + x) * 4; if (lg.px[o + 3]) px.set(lg.px.subarray(o, o + 4), ((ly + y) * OW + lx + x) * 4); }
  const word = (txt, x0, y0, s, c) => { let x = x0; for (const ch of txt) { FONT[ch].forEach((row, ry) => [...row].forEach((v, rx) => v === "X" && fill(x + rx * s, y0 + ry * s, s, s, c))); x += 6 * s; } };
  word("HALPHY", 466, 238, 12, "#7a3d00"); word("HALPHY", 462, 232, 12, "#ff9a1f");
  fill(462, 372, 6 * 12 * 6 - 12, 8, "#b07fff");
  for (let y = 0; y < OH; y += 3) for (let x = 0; x < OW; x++) { const o = (y * OW + x) * 4; px[o] *= 0.7; px[o + 1] *= 0.7; px[o + 2] *= 0.7; }
  writeFileSync(join(root, "assets/halphy/og.png"), png(OW, OH, px));
}
console.log("halphy art written to docs/");
