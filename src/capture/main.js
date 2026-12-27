/**
 * =============================================================================
 * Capture lab (capture.html): the selective DOM capture engine on its own
 * =============================================================================
 * Draggable "windows" are capture targets. Each one draws what the engine
 * captured behind it back inside itself: a correct capture makes the window
 * invisible except for its outline (x-ray shows the capture in grey).
 *
 * ?auto=1   runs the checks on load (pixel probes: solid colour, z-order,
 *           shadow DOM, text, image, video frames, live canvas, scroll,
 *           CSS animation) and shows pass / fail.
 * ?report=1 also POSTs the result to the dev server (/__report), so headless
 *           browsers and the iOS simulator can be tested from the command line.
 * =============================================================================
 */
import { createCapture, scan } from '../../library/v2/capture/index.js';

const PARAMS = new URLSearchParams(location.search);
const AUTO = PARAMS.get('auto') === '1';
const REPORT = PARAMS.get('report') === '1';
const dpr = () => Math.min(window.devicePixelRatio || 1, 2);

// --- Live media on the page (all generated here: same origin, no network) --------------------
function startVideo() {
  const src = document.createElement('canvas');
  src.width = 480;
  src.height = 270;
  const c = src.getContext('2d');
  let t = 0;
  const draw = () => {
    t += 1 / 30;
    const g = c.createLinearGradient(0, 0, 480, 270);
    g.addColorStop(0, `hsl(${(t * 40) % 360} 80% 45%)`);
    g.addColorStop(1, `hsl(${(t * 40 + 120) % 360} 80% 35%)`);
    c.fillStyle = g;
    c.fillRect(0, 0, 480, 270);
    for (let i = 0; i < 6; i++) {
      c.fillStyle = `hsl(${i * 60} 90% 60%)`;
      c.beginPath();
      c.arc(240 + Math.cos(t * 1.5 + i) * 160, 135 + Math.sin(t * 2 + i) * 80, 26, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#fff';
    c.font = 'bold 28px system-ui, sans-serif';
    c.fillText(`VIDEO ${t.toFixed(1)}s`, 20, 44);
  };
  draw();
  setInterval(draw, 1000 / 30);
  const video = document.getElementById('video');
  if (src.captureStream) {
    video.srcObject = src.captureStream(30);
    video.play().catch(() => {});
  }
}

function startCanvas() {
  const cv = document.getElementById('live');
  const c = cv.getContext('2d');
  let t = 0;
  const loop = () => {
    t += 0.016;
    c.fillStyle = '#111';
    c.fillRect(0, 0, cv.width, cv.height);
    for (let i = 0; i < 12; i++) {
      c.fillStyle = `hsl(${(i * 30 + t * 60) % 360} 85% 60%)`;
      c.fillRect(20 + ((i * 53 + t * 90) % (cv.width - 60)), 20 + (i % 4) * 48, 36, 36);
    }
    requestAnimationFrame(loop);
  };
  loop();
}

customElements.define(
  'cap-shadow',
  class extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = `<style>.box{display:grid;place-items:center;width:150px;height:90px;border-radius:16px;background:#6b5cff;color:#fff;font-weight:700;padding:8px;text-align:center}</style><div class="box" part="box"><slot name="label"></slot></div>`;
    }
  },
);

startVideo();
startCanvas();
let ticks = 0;
setInterval(() => (document.getElementById('ticker').textContent = String(++ticks)), 1000);

// --- The engine and its targets ---------------------------------------------------------------
const cap = createCapture({ root: document.getElementById('page'), pad: 48 });
window.__capture = cap;

const wins = [];
function addWindow(name, over, w = 220, h = 140) {
  const el = document.createElement('div');
  el.className = 'win';
  el.dataset.name = name;
  el.innerHTML = `<canvas></canvas><div class="win-label"></div>`;
  document.body.appendChild(el);
  const win = { name, el, canvas: el.querySelector('canvas'), label: el.querySelector('.win-label'), region: null, key: '', box: '' };
  sizeWindow(win, w, h);
  place(win, over);
  win.region = cap.add(el, { pad: 48 });
  drag(win);
  wins.push(win);
  return win;
}
function sizeWindow(win, w, h) {
  win.el.style.width = `${w}px`;
  win.el.style.height = `${h}px`;
  win.el.style.borderRadius = `${Math.min(28, h / 2)}px`;
}
function place(win, over, dx = 0, dy = 0) {
  const r = typeof over === 'string' ? document.querySelector(over).getBoundingClientRect() : over;
  const w = win.el.offsetWidth;
  const h = win.el.offsetHeight;
  win.el.style.left = `${Math.round(r.left + r.width / 2 - w / 2 + dx)}px`;
  win.el.style.top = `${Math.round(r.top + r.height / 2 - h / 2 + dy)}px`;
}
function drag(win) {
  let start = null;
  win.el.addEventListener('pointerdown', (e) => {
    win.el.setPointerCapture(e.pointerId);
    start = { x: e.clientX, y: e.clientY, l: win.el.offsetLeft, t: win.el.offsetTop };
  });
  win.el.addEventListener('pointermove', (e) => {
    if (!start) return;
    win.el.style.left = `${start.l + e.clientX - start.x}px`;
    win.el.style.top = `${start.t + e.clientY - start.y}px`;
  });
  const end = () => (start = null);
  win.el.addEventListener('pointerup', end);
  win.el.addEventListener('pointercancel', end);
}

/** Draws one window's capture into its canvas (only when it would change). */
function paintWindow(win, force = false) {
  const r = win.el.getBoundingClientRect();
  const k = dpr();
  const box = `${r.left}|${r.top}|${r.width}|${r.height}|${k}`;
  const key = win.region.key();
  if (!force && key === win.key && box === win.box) return false;
  const cw = Math.round(r.width * k);
  const ch = Math.round(r.height * k);
  if (win.canvas.width !== cw || win.canvas.height !== ch) {
    win.canvas.width = cw;
    win.canvas.height = ch;
  }
  const ctx = win.canvas.getContext('2d', { willReadFrequently: true });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  ctx.setTransform(k, 0, 0, k, 0, 0);
  win.region.draw(ctx, { left: r.left, top: r.top });
  win.key = win.region.key();
  win.box = box;
  const rg = win.region;
  win.label.textContent = `${win.name}: ${[...rg.kinds].join('+') || '—'}${rg.direct ? ` · direct ${rg.direct.kind}` : ''}${rg.live ? ' · live' : ''}${rg.animated ? ' · animated' : ''}`;
  return true;
}

let frames = 0;
let painted = 0;
function loop() {
  frames++;
  cap.flush();
  for (const w of wins) if (paintWindow(w)) painted++;
  requestAnimationFrame(loop);
}

addWindow('solid', '#solid', 120, 70);
addWindow('video', '#video-wrap', 240, 160);
addWindow('photo', '#photo');
addWindow('text', '#prose', 300, 120);
addWindow('canvas', '#live', 200, 120);
requestAnimationFrame(loop);

// --- Panel ------------------------------------------------------------------------------------
const panel = document.createElement('div');
panel.className = 'panel';
panel.setAttribute('data-capture-ignore', '');
panel.innerHTML = `<div><b>Capture lab</b> <button data-a="xray">x-ray</button><button data-a="hide">hide captures</button><button data-a="run">run checks</button><button data-a="fold">–</button></div><div class="body"><div id="stats"></div><div id="checks"></div></div>`;
document.body.appendChild(panel);
panel.addEventListener('click', (e) => {
  const a = e.target.dataset?.a;
  if (a === 'xray') wins.forEach((w) => w.el.classList.toggle('xray'));
  if (a === 'hide') wins.forEach((w) => (w.canvas.style.visibility = w.canvas.style.visibility === 'hidden' ? '' : 'hidden'));
  if (a === 'run') runChecks();
  if (a === 'fold') panel.classList.toggle('collapsed');
});
let lastFrames = 0;
setInterval(() => {
  const s = cap.stats;
  const l = s.last || {};
  const fps = (frames - lastFrames) * 2;
  lastFrames = frames;
  document.getElementById('stats').innerHTML = `
    <div>${fps} fps · walks ${s.scans} · tainted ${s.tainted}</div>
    <div>last walk: ${l.regions ?? 0} regions · ${(l.ms ?? 0).toFixed(2)} ms</div>
    <div class="muted">visited ${l.visited ?? 0} · styled ${l.styled ?? 0} · pruned ${l.pruned ?? 0} · texts ${l.texts ?? 0} · items ${l.items ?? 0}</div>
    ${wins.map((w) => `<div>${w.name}: v${w.region.version} f${w.region.frame} · ${w.region.stats.items ?? 0} items · ${w.region.stats.segments ?? 0} layers · paint ${(w.region.stats.paintMs ?? 0).toFixed(1)} ms</div>`).join('')}`;
}, 500);

// --- Checks -----------------------------------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

/** The window's own canvas pixel at a point in CSS px from its top-left. */
function pixel(win, x, y) {
  const k = win.canvas.width / win.el.offsetWidth;
  const d = win.canvas.getContext('2d', { willReadFrequently: true }).getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data;
  return [d[0], d[1], d[2], d[3]];
}
function stats(win) {
  const c = win.canvas;
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
  let dark = 0;
  let sum = 0;
  let sum2 = 0;
  let opaque = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    const L = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    if (L < 100 && d[i + 3] > 200) dark++;
    if (d[i + 3] > 200) opaque++;
    sum += L;
    sum2 += L * L;
  }
  const mean = sum / n;
  return { dark: dark / n, opaque: opaque / n, std: Math.sqrt(Math.max(0, sum2 / n - mean * mean)), hash: sum };
}
/** The pixel of a window's canvas at a VIEWPORT point. */
function probe(win, vx, vy) {
  const r = win.el.getBoundingClientRect();
  return pixel(win, vx - r.left, vy - r.top);
}
const near = (a, b, tol = 8) => a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) <= tol);

async function settle(win) {
  await frame();
  await frame();
  cap.flush();
  paintWindow(win, true);
}

async function runChecks() {
  const results = [];
  const add = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
  const w = (name) => wins.find((x) => x.name === name);
  window.scrollTo(0, 0);
  await sleep(300);

  // 1. Solid colour at the centre.
  const solid = w('solid');
  sizeWindow(solid, 100, 60);
  place(solid, '#solid');
  await settle(solid);
  // (a corner of the card's face: its label is white text in the middle)
  let sr = document.getElementById('solid').getBoundingClientRect();
  let p = probe(solid, sr.left + 50, sr.top + 34);
  add('solid colour', near(p, [230, 57, 70]), `${p.join(',')} (want 230,57,70)`);

  // 2. z-order: .layer.b (z 3) over .layer.a (z 1) at stack (90, 60).
  const st = document.querySelector('.stack').getBoundingClientRect();
  place(solid, { left: st.left + 90 - 1, top: st.top + 60 - 1, width: 2, height: 2 });
  await settle(solid);
  p = pixel(solid, 50, 30);
  add('z-index order', near(p, [6, 214, 160]), `${p.join(',')} (want z3 layer 6,214,160)`);

  // 3. Opacity: .layer.c (z 2, opacity .6) over the page at a point only it covers.
  place(solid, { left: st.left + 200 - 1, top: st.top + 130 - 1, width: 2, height: 2 });
  await settle(solid);
  p = pixel(solid, 50, 30);
  const page = [243, 241, 236];
  const want = [239, 71, 111].map((v, i) => Math.round(v * 0.6 + page[i] * 0.4));
  add('opacity', near(p, want, 10), `${p.join(',')} (want ${want.join(',')})`);

  // 4. Shadow DOM.
  place(solid, 'cap-shadow', 0, -30);
  await settle(solid);
  p = pixel(solid, 50, 8);
  add('shadow DOM', near(p, [107, 92, 255]), `${p.join(',')} (want 107,92,255)`);

  // 5. Gradient: not flat, and the linear card's corner colours are in range.
  place(solid, '.grad');
  await settle(solid);
  add('linear gradient', stats(solid).std > 4, `std ${stats(solid).std.toFixed(1)}`);

  // 6. Text: dark ink present inside the paragraph.
  const text = w('text');
  place(text, '#prose');
  await settle(text);
  let s = stats(text);
  add('text', s.dark > 0.02 && text.region.kinds.has('html'), `dark ${(s.dark * 100).toFixed(1)} % · kinds ${[...text.region.kinds]}`);

  // 7. Image.
  const photo = w('photo');
  place(photo, '#photo');
  await settle(photo);
  s = stats(photo);
  add('image', photo.region.kinds.has('image') && s.std > 10 && s.opaque > 0.9, `kinds ${[...photo.region.kinds]} · std ${s.std.toFixed(1)} · direct ${photo.region.direct?.kind || 'no'}`);

  // 8. Video: live layer, frames arrive, pixels change, captions stay on top.
  const video = w('video');
  place(video, '#video-wrap');
  await settle(video);
  const f0 = video.region.frame;
  const h0 = stats(video).hash;
  await sleep(800);
  paintWindow(video, true);
  const h1 = stats(video).hash;
  add('video live', video.region.kinds.has('video') && video.region.live && video.region.frame > f0 && h0 !== h1, `kinds ${[...video.region.kinds]} · frames +${video.region.frame - f0} · layers ${video.region.stats.segments}`);
  const cr = document.querySelector('.captions').getBoundingClientRect();
  const vr = video.el.getBoundingClientRect();
  p = probe(video, vr.left + 10, cr.top + 3); // (the pill's top padding, inside the window)
  add('captions over video', p[3] > 200 && p[0] < 90 && p[1] < 90 && p[2] < 90, `${p.join(',')} (want the dark caption pill)`);

  // 9. Live canvas.
  const cv = w('canvas');
  place(cv, '#live');
  await settle(cv);
  const c0 = stats(cv).hash;
  await sleep(300);
  paintWindow(cv, true);
  add('live canvas', cv.region.kinds.has('canvas') && stats(cv).hash !== c0, `kinds ${[...cv.region.kinds]}`);

  // 10. Scroll: the page moves under a fixed window; the capture follows.
  window.scrollTo(0, 40);
  await sleep(100);
  place(solid, '#solid');
  await settle(solid);
  sr = document.getElementById('solid').getBoundingClientRect();
  p = probe(solid, sr.left + 50, sr.top + 34);
  add('after scroll', near(p, [230, 57, 70]), `${p.join(',')} at scroll 40`);
  window.scrollTo(0, 0);
  await sleep(100);

  // 11. CSS animation: the region knows, and its capture changes over time.
  // (the paragraph's left padding, where only its animated background shows)
  const pr = document.getElementById('pulse').getBoundingClientRect();
  place(solid, { left: pr.left, top: pr.top, width: 100, height: pr.height });
  await settle(solid);
  // The capture must show the colour the animation is at NOW (its computed background at capture time).
  const rgb = (c) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
  const a0 = probe(solid, pr.left + 5, pr.top + pr.height / 2);
  const k0 = rgb(getComputedStyle(document.getElementById('pulse')).backgroundColor);
  await sleep(700);
  await settle(solid);
  const a1 = probe(solid, pr.left + 5, pr.top + pr.height / 2);
  const k1 = rgb(getComputedStyle(document.getElementById('pulse')).backgroundColor);
  add('CSS animation', solid.region.animated && near(a0, k0, 14) && near(a1, k1, 14), `animated ${solid.region.animated} · ${a0.slice(0, 3)} vs live ${k0} · ${a1.slice(0, 3)} vs live ${k1}`);

  // 12. Selectivity: a walk for one small area vs one for the whole window.
  const one = scan(document.getElementById('page'), [{ x0: 100, y0: 100, x1: 220, y1: 170 }], { targets: new Map(), ignore: '[data-capture-ignore]', pageBackground: true });
  const all = scan(document.getElementById('page'), [{ x0: 0, y0: 0, x1: innerWidth, y1: innerHeight }], { targets: new Map(), ignore: '[data-capture-ignore]', pageBackground: true });
  add('selective walk', one.stats.items < all.stats.items, `small area: ${one.stats.items} items, ${one.stats.styled} styled, ${one.stats.ms.toFixed(2)} ms · whole window: ${all.stats.items} items, ${all.stats.styled} styled, ${all.stats.ms.toFixed(2)} ms`);

  // --- Rendering gaps ----------------------------------------------------------------------
  const R = (id) => document.getElementById(id).getBoundingClientRect();
  /** The capture's pixel at a viewport point (the small window centred there). */
  const at = async (vx, vy) => {
    sizeWindow(solid, 100, 60);
    place(solid, { left: vx - 1, top: vy - 1, width: 2, height: 2 });
    await settle(solid);
    return probe(solid, vx, vy);
  };
  const pg = [243, 241, 236];
  const isGrey = (p) => Math.abs(p[0] - p[1]) < 6 && Math.abs(p[1] - p[2]) < 6;
  document.getElementById('g-badge').scrollIntoView({ block: 'center' });
  await sleep(150);

  let q = R('g-badge');
  p = await at(q.right + 2, q.top + 2); // the ::before dot sticks out of the top-right corner
  add('::before (absolute)', near(p, [255, 0, 110], 12), `${p.join(',')} (want 255,0,110)`);
  {
    // ::after " →" in #ffbe0b right after the label: some yellow ink just right of the text centre
    const text = solid;
    sizeWindow(text, 170, 110);
    place(text, q);
    await settle(text);
    const c = text.canvas;
    const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
    let yellow = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 220 && d[i + 1] > 160 && d[i + 2] < 60) yellow++;
    add('::after (inline text)', yellow > 10, `${yellow} yellow px`);
  }

  q = R('g-inset');
  const edge = await at(q.left + 6, q.top + q.height / 2);
  const mid = await at(q.left + q.width / 2, q.top + 8 + 14);
  add('inset shadow', near(edge, [29, 53, 87], 10) && !near(mid, [29, 53, 87], 40), `edge ${edge.join(',')} (want 29,53,87) · inside ${mid.join(',')}`);

  q = R('g-rotated');
  const rc = await at(q.left + q.width / 2, q.top + q.height / 2 - 30);
  const rcorner = await at(q.left + 3, q.top + 3); // inside the bounding box, outside the rotated card
  add('rotate()', near(rc, [42, 157, 143], 10) && near(rcorner, pg, 10), `centre ${rc.join(',')} · bbox corner ${rcorner.join(',')} (want page)`);

  q = R('g-scaled');
  const sc0 = await at(q.left + 4, q.top + 4);
  const sc1 = await at(q.left - 4, q.top + q.height / 2);
  add('translate + scale', near(sc0, [244, 162, 97], 12) && near(sc1, pg, 10), `inside ${sc0.join(',')} · just outside ${sc1.join(',')}`);

  q = R('g-masked');
  const m0 = await at(q.left + 20, q.top + q.height / 2);
  const m1 = await at(q.right - 6, q.top + q.height / 2);
  add('mask-image', near(m0, [38, 70, 83], 10) && near(m1, pg, 18), `opaque end ${m0.join(',')} · faded end ${m1.join(',')}`);

  q = R('g-clipped');
  const cc0 = await at(q.left + q.width / 2, q.top + q.height / 2 - 30);
  const cc1 = await at(q.left + 4, q.top + 4);
  add('clip-path circle', near(cc0, [231, 111, 81], 10) && near(cc1, pg, 10), `centre ${cc0.join(",")} · corner ${cc1.join(",")} (want page)`);

  q = R('g-outlined');
  const o0 = await at(q.left - 8, q.top + q.height / 2);
  add('outline', near(o0, [0, 180, 216], 14), `${o0.join(',')} (want 0,180,216)`);

  q = R('g-filtered');
  const gf0 = await at(q.left + 10, q.top + 10);
  add('filter grayscale', isGrey(gf0) && gf0[0] < 200 && gf0[0] > 20, `${gf0.join(',')} (want grey)`);

  q = R('g-blended');
  const b0 = await at(q.left + 8, q.top + 8);
  add('mix-blend-mode multiply', near(b0, [0, 255, 0], 14), `${b0.join(',')} (want 0,255,0 = yellow x cyan)`);

  q = R('g-frame');
  const i0 = await at(q.left + 12, q.top + 12);
  add('same-origin iframe', near(i0, [131, 56, 236], 10), `${i0.join(',')} (want 131,56,236)`);

  {
    const u = document.getElementById('g-under');
    const ur = u.getBoundingClientRect();
    sizeWindow(solid, Math.ceil(ur.width) + 20, 60);
    place(solid, ur);
    await settle(solid);
    const c = solid.canvas;
    const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
    let pink = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 90 && d[i + 2] > 120) pink++;
    add('text-decoration underline', pink > 20, `${pink} pink px`);
  }

  {
    const h = R('g-cliptext');
    sizeWindow(solid, 220, 80);
    place(solid, { left: h.left, top: h.top, width: 220, height: h.height });
    await settle(solid);
    const c = solid.canvas;
    const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
    let ink = 0;
    let page = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] > 200 && d[i + 1] < 80) ink++;
      if (near([d[i], d[i + 1], d[i + 2]], pg, 6)) page++;
    }
    const n = d.length / 4;
    add('background-clip: text', ink > 30 && page / n > 0.4, `${ink} gradient px · ${Math.round((page / n) * 100)} % page`);
  }
  window.scrollTo(0, 0);
  await sleep(100);

  // Back to where they were.
  sizeWindow(solid, 120, 70);
  place(solid, '#solid');

  const report = { ua: navigator.userAgent, dpr: devicePixelRatio, viewport: `${innerWidth}x${innerHeight}`, passed: results.filter((r) => r.pass).length, total: results.length, results, stats: cap.stats };
  window.__captureReport = report;
  document.getElementById('checks').innerHTML =
    `<div style="margin-top:6px"><b>${report.passed} / ${report.total} checks</b></div>` +
    results.map((r) => `<div class="${r.pass ? 'ok' : 'bad'}">${r.pass ? '✔' : '✘'} ${r.name} <span class="muted">${r.detail}</span></div>`).join('');
  document.title = `capture ${report.passed}/${report.total}`;
  if (REPORT) fetch('/__report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(report) }).catch(() => {});
  return report;
}
window.__runCaptureChecks = runChecks;
if (AUTO) setTimeout(runChecks, 1500);
