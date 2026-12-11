// Halphy web art generator (TASK-266, Direction C "friendly crow").
// Emits the vector robot-crow SVGs under docs/assets/halphy/ and docs/favicon.svg,
// then rasterises docs/favicon.png and docs/assets/halphy/og.png (1200x630) with
// headless Chrome/Edge (set BROWSER=<path> to override). Run: node scripts/web-art/make-art.cjs
// The crow()/head() functions are the approved parametric design (Fable 5), copied verbatim.
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const DOCS = path.join(__dirname, '..', '..', 'docs');
const ART = path.join(DOCS, 'assets', 'halphy');
fs.mkdirSync(ART, { recursive: true });

const THEMES = {
  light:  { B:'#3B3FB8', D:'#2A2D8C', S:'#6C70E6', K:'#1E1B2E', K2:'#3A3650', SC:'#1E1B2E' },
  indigo: { B:'#1E1B2E', D:'#15131F', S:'#3A3650', K:'#1E1B2E', K2:'#2E2A45', SC:'#34304F' },
  dark:   { B:'#4A4ED0', D:'#3236A8', S:'#7E82F0', K:'#EEEAF9', K2:'#CFC8EE', SC:'#1E1B2E' },
};
const Y = '#FFC93C', Y2 = '#E8A90C', M = '#7BD3C4';

function wing(x, y, rot, fill) {
  return `<g transform="translate(${x} ${y}) rotate(${rot})" fill="${fill}"><rect x="-21" y="32" width="15" height="42" rx="7.5" transform="rotate(10 -13 32)"></rect><rect x="-7.5" y="36" width="15" height="48" rx="7.5"></rect><rect x="6" y="32" width="15" height="42" rx="7.5" transform="rotate(-10 13 32)"></rect><ellipse cx="0" cy="28" rx="22" ry="32"></ellipse></g>`;
}
function eyes(happy, big) {
  if (happy) return `<path d="M143 124q7.5 -13 15 0M177 124q7.5 -13 15 0" fill="none" stroke="${M}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"></path>`;
  const w = big ? 16 : 13, h = big ? 27 : 24, y = big ? 104.5 : 106;
  return `<rect x="${152.5 - w / 2}" y="${y}" width="${w}" height="${h}" rx="${w / 2}" fill="${M}"></rect><rect x="${186.5 - w / 2}" y="${y}" width="${w}" height="${h}" rx="${w / 2}" fill="${M}"></rect>` +
    (big ? '' : `<circle cx="150.5" cy="112" r="2.2" fill="#FFFFFF"></circle><circle cx="184.5" cy="112" r="2.2" fill="#FFFFFF"></circle>`);
}
function headParts(t, o = {}) {
  return `<circle cx="150" cy="116" r="72" fill="${t.B}"></circle>` +
    `<path d="M92 148Q83 123 92 100" fill="none" stroke="${t.S}" stroke-width="6" stroke-linecap="round"></path>` +
    `<path d="M88 82C88 12 222 12 222 82Z" fill="${Y}"></path>` +
    `<rect x="150" y="27" width="13" height="50" rx="6.5" fill="${Y2}"></rect>` +
    `<path d="M104 62C107 48 117 39 130 35" fill="none" stroke="#FFE7A0" stroke-width="5" stroke-linecap="round"></path>` +
    `<rect x="80" y="74" width="168" height="15" rx="7.5" fill="${Y}"></rect>` +
    `<rect x="94" y="86" width="140" height="3" rx="1.5" fill="${Y2}"></rect>` +
    `<rect x="122" y="96" width="92" height="44" rx="22" fill="${t.SC}"></rect>` +
    eyes(o.happy, o.big) +
    `<path d="M192 144C228 138 262 148 282 168L204 167Z" fill="${t.K}"></path>` +
    `<path d="M200 167L263 167.6C247 179 222 183 198 179Z" fill="${t.K2}"></path>`;
}
function wrench(x, y, rot) {
  return `<g transform="translate(${x} ${y}) rotate(${rot})"><rect x="-6" y="-38" width="12" height="72" rx="6" fill="${Y}"></rect><path d="M-9 -58.7A14 14 0 1 0 9 -58.7" fill="none" stroke="${Y}" stroke-width="11" stroke-linecap="round"></path><circle cx="0" cy="40" r="9" fill="none" stroke="${Y}" stroke-width="6"></circle><rect x="-2" y="-26" width="4" height="40" rx="2" fill="${Y2}"></rect></g>`;
}
function crow({ pose = 'build', theme = 'light', style = '', label = true }) {
  const t = THEMES[theme];
  const happy = pose === 'celebrate' || pose === 'wave';
  let back = '', front = '', extra = '';
  if (pose === 'build') {
    front = wrench(55, 174, -20) + wing(112, 216, 122, t.D);
  } else if (pose === 'wave') {
    front = wing(112, 216, 140, t.D);
    extra = `<path d="M36 170Q22 150 31 128M19 180Q2 151 14 120" fill="none" stroke="${t.S}" stroke-width="5" stroke-linecap="round"></path>`;
  } else if (pose === 'review') {
    front = `<path d="M251 223L238 247" fill="none" stroke="${Y}" stroke-width="9" stroke-linecap="round"></path><circle cx="259" cy="208" r="19" fill="#D5F2EC" stroke="${Y}" stroke-width="7"></circle>` + wing(160, 228, -80, t.D);
    extra = `<circle cx="266" cy="108" r="16" fill="${M}"></circle><path d="M258.5 108.5l5.5 5.5 9.5 -11" fill="none" stroke="#1E1B2E" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></path>`;
  } else if (pose === 'celebrate') {
    back = wing(180, 226, -97, t.D);
    front = wing(112, 216, 140, t.D);
    extra = `<rect x="30" y="92" width="14" height="8" rx="3" fill="${Y}" transform="rotate(-25 37 96)"></rect><circle cx="262" cy="52" r="6" fill="${M}"></circle><rect x="268" y="110" width="14" height="8" rx="3" fill="${Y}" transform="rotate(30 275 114)"></rect><circle cx="22" cy="150" r="5" fill="${M}"></circle><rect x="232" y="16" width="12" height="7" rx="3" fill="${t.S}" transform="rotate(-20 238 19)"></rect><circle cx="50" cy="40" r="5" fill="${t.S}"></circle>`;
  }
  const inner =
    `<path d="M100 64L85 32" fill="none" stroke="${t.D}" stroke-width="5" stroke-linecap="round"></path><circle cx="83" cy="27" r="7" fill="${M}"></circle>` +
    `<g fill="${t.D}"><rect x="18" y="259" width="80" height="22" rx="11" transform="rotate(-8 98 270)"></rect><rect x="26" y="259" width="72" height="22" rx="11" transform="rotate(-27 98 270)"></rect><rect x="38" y="259" width="60" height="22" rx="11" transform="rotate(-46 98 270)"></rect></g>` +
    back +
    `<g fill="${t.K}"><rect x="124" y="290" width="8" height="24" rx="4"></rect><rect x="120" y="306" width="30" height="10" rx="5"></rect><rect x="158" y="290" width="8" height="24" rx="4"></rect><rect x="154" y="306" width="30" height="10" rx="5"></rect></g>` +
    `<ellipse cx="142" cy="236" rx="60" ry="64" fill="${t.B}"></ellipse>` +
    `<ellipse cx="162" cy="244" rx="32" ry="40" fill="${t.S}"></ellipse>` +
    `<circle cx="162" cy="224" r="6" fill="${M}"></circle><rect x="148" y="242" width="28" height="5" rx="2.5" fill="${t.B}"></rect><rect x="148" y="254" width="28" height="5" rx="2.5" fill="${t.B}"></rect>` +
    headParts(t, { happy }) + front + extra;
  const a11y = label ? 'role="img" aria-label="Halphy, robot crow"' : 'aria-hidden="true"';
  return `<svg ${a11y} viewBox="0 0 300 330" xmlns="http://www.w3.org/2000/svg" style="${style}">${inner}</svg>`;
}
function head({ theme = 'light', style = '', label = true }) {
  const a11y = label ? 'role="img" aria-label="Halphy, robot crow"' : 'aria-hidden="true"';
  return `<svg ${a11y} viewBox="70 -2 220 220" xmlns="http://www.w3.org/2000/svg" style="${style}">${headParts(THEMES[theme], { big: true })}</svg>`;
}

// ---- Simplified head for the favicon: bigger eyes, fewer details (reads at 32px) ----
function faviconSvg() {
  const t = THEMES.light;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="70 -2 220 220" width="64" height="64">` +
    `<circle cx="150" cy="116" r="72" fill="${t.B}"/>` +
    `<path d="M88 82C88 12 222 12 222 82Z" fill="${Y}"/>` +
    `<rect x="80" y="74" width="168" height="18" rx="9" fill="${Y}"/>` +
    `<rect x="116" y="98" width="104" height="52" rx="26" fill="${t.SC}"/>` +
    `<rect x="138" y="106" width="22" height="36" rx="11" fill="${M}"/>` +
    `<rect x="176" y="106" width="22" height="36" rx="11" fill="${M}"/>` +
    `<path d="M196 150C230 144 262 152 282 170L206 170Z" fill="${t.K}"/>` +
    `</svg>`;
}

const out = (f, s) => fs.writeFileSync(f, s);
const xml = s => s.replace(/ style="[^"]*"/, '');
out(path.join(ART, 'crow-build.svg'), xml(crow({ pose: 'build' })));
out(path.join(ART, 'crow-review.svg'), xml(crow({ pose: 'review', label: false })));
out(path.join(ART, 'crow-celebrate.svg'), xml(crow({ pose: 'celebrate', theme: 'dark', label: false })));
out(path.join(ART, 'head.svg'), xml(head({})));
out(path.join(DOCS, 'favicon.svg'), faviconSvg());

// ---- Rasterise with headless Edge/Chrome ----
function browser() {
  const c = [process.env.BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);
  return c.find(p => fs.existsSync(p));
}
function shot(html, png, w, h, transparent) {
  const b = browser();
  if (!b) { console.warn('no headless browser found; skipped ' + png); return; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'halphy-art-'));
  const f = path.join(tmp, 'a.html');
  fs.writeFileSync(f, html);
  const args = ['--headless', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--user-data-dir=' + path.join(tmp, 'prof'),
    `--window-size=${w},${h}`, '--virtual-time-budget=6000', '--screenshot=' + png.replace(/\\/g, '/'), 'file:///' + f.replace(/\\/g, '/')];
  if (transparent) args.splice(1, 0, '--default-background-color=00000000');
  const r = cp.spawnSync(b, args, { encoding: 'utf8' }); if (!fs.existsSync(png) || fs.statSync(png).mtimeMs < Date.now() - 60000) console.warn('screenshot failed', r.status, (r.stderr || '').slice(0, 300));
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) {}
}
const FONT = '<link href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;800&amp;family=DM+Mono:wght@400;500&amp;display=swap" rel="stylesheet">';
shot(`<!doctype html><body style="margin:0;background:transparent">${faviconSvg().replace('width="64" height="64"', 'width="64" height="64" style="display:block"')}</body>`,
  path.join(DOCS, 'favicon.png'), 64, 64, true);
shot(`<!doctype html><meta charset="utf-8">${FONT}<body style="margin:0;width:1200px;height:630px;background:#FBF8F3;font-family:'Nunito',sans-serif;color:#1E1B2E;display:flex;align-items:center;overflow:hidden">
<div style="flex:1;padding:0 0 0 80px;display:flex;flex-direction:column;gap:20px">
<div style="font-family:'DM Mono',monospace;font-size:24px;letter-spacing:4px;color:#3B3FB8">LET'S BUILD · AGENTIC PLUGIN</div>
<div style="font-size:150px;font-weight:800;line-height:1;letter-spacing:-4px">Halphy</div>
<div style="font-size:36px;line-height:1.35;color:#4E4A63;max-width:560px">A multi-agent development crew that lives inside your repository.</div></div>
<div style="width:470px;height:470px;border-radius:50%;background:#EEEAF9;margin-right:70px;display:flex;align-items:center;justify-content:center">
<div style="width:76%">${crow({ pose: 'build', style: 'width:100%;height:auto;display:block' })}</div></div></body>`,
  path.join(ART, 'og.png'), 1200, 630, false);
console.log('Halphy art written to', DOCS);
