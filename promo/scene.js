'use strict';
// Promo timeline. seek(t) sets every moving part for time t (seconds) — a pure function of t,
// so render.js can step through frames at an exact 60 fps.

const DURATION = 13;
const VIDEO = {
  title: 'Joji - SLOW DANCING IN THE DARK',
  duration: 217,
  url: 'https://www.youtube.com/watch?v=K3Qzzggn--s',
  folder: 'D:\\Videos',
  cover: 'assets/cover.jpg',
  clip: [85, 130],                 // the fragment picked with the slider: 01:25 → 02:10
};

// ---------- math ----------
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, p) => a + (b - a) * p;
const seg = (t, a, b) => clamp((t - a) / (b - a));
const ease = {
  inOut: p => (p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
  out: p => 1 - Math.pow(1 - p, 3),
  outQuint: p => 1 - Math.pow(1 - p, 5),
  outBack: p => { const c = 1.9; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); },
};
/** 0→1 ramp in over [a, a+inDur], 1→0 ramp out over [b, b+outDur]. */
const window01 = (t, a, b, inDur = .35, outDur = .35) => ease.inOut(seg(t, a, a + inDur)) * (1 - ease.inOut(seg(t, b, b + outDur)));
const pad = n => String(n).padStart(2, '0');
const fmt = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s) % 60].map(pad).join(':');
const shortTime = s => fmt(s).slice(3);

// ---------- timeline (seconds) ----------
const T = {
  appIn: [.25, 1.45],
  cursorIn: 1.25,
  paste: 3.0,
  coverIn: 3.5,
  unfold: [3.7, 4.55],
  dragEnd: [4.95, 5.85],
  dragStart: [6.3, 7.15],
  hover: [7.78, 11.2],
  click: 8.3,
  download: [8.42, 10.4],
  done: 10.42,
  fadeOut: [12.15, 13],
};

let $, app, shell, layout, cursorPath, presses;

function mountApp(html) {
  app = document.getElementById('app');
  app.insertAdjacentHTML('afterbegin', html);
  $ = id => document.getElementById(id);
  shell = $('shell');
  $('folder').value = VIDEO.folder;
  $('url').value = VIDEO.url;
  $('videoTitle').textContent = VIDEO.title;
  $('coverImage').src = VIDEO.cover;
  setupRefraction($('panel'), $('refract'), $('refractMap'), { bezel: 26 });
  setupRefraction($('windowGlass'), $('edgeRefract'), $('edgeRefractMap'), { bezel: 24, top: 110 });

  // Measure the final layout (video loaded, clip section open) to aim the cursor.
  shell.classList.add('has-video');
  shell.style.setProperty('--clipH', 'auto');
  $('resetRange').hidden = false;
  const clipH = document.querySelector('.clip').offsetHeight;   // .clip contains its children's margins
  const range = box($('range')), paste = box($('paste')), download = box($('download'));
  layout = { clipH, range, paste, download };
  shell.classList.remove('has-video');
  return new Promise(resolve => $('coverImage').decode().then(resolve, resolve)).then(buildCursorPath);
}

/** Layout box relative to .app, ignoring the 3D transform (offset chain). */
function box(el) {
  let x = 0, y = 0, node = el;
  while (node && node !== app) { x += node.offsetLeft; y += node.offsetTop; node = node.offsetParent; }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight, cx: x + el.offsetWidth / 2, cy: y + el.offsetHeight / 2 };
}
const thumbX = seconds => layout.range.x + layout.range.w * seconds / Math.ceil(VIDEO.duration);

function buildCursorPath() {
  const { paste, download, range } = layout;
  const ty = range.cy;
  const [clipStart, clipEnd] = VIDEO.clip;
  // [time, x, y, arc] — arc bends the path a little, like a real hand movement.
  cursorPath = [
    [1.25, 380, 560, 0],
    [2.15, 300, 250, 30],
    [2.95, paste.cx - 4, paste.cy + 2, 26],
    [3.3, paste.cx - 4, paste.cy + 2, 0],
    [4.75, thumbX(VIDEO.duration), ty, 34],
    [4.95, thumbX(VIDEO.duration), ty, 0],
    [5.85, thumbX(clipEnd), ty, 0],           // drag the end thumb
    [6.05, thumbX(clipEnd), ty, 0],
    [6.3, thumbX(0), ty, 18],
    [7.15, thumbX(clipStart), ty, 0],         // drag the start thumb
    [7.3, thumbX(clipStart), ty, 0],
    [7.95, download.cx + 10, download.cy + 6, 30],
    [10.95, download.cx + 10, download.cy + 6, 0],
    [11.7, download.cx + 150, download.cy + 120, 20],
    [13, download.cx + 170, download.cy + 136, 0],
  ];
  presses = [T.paste, 4.95, 6.3, T.click];
  return true;
}

function cursorAt(t) {
  const k = cursorPath;
  if (t <= k[0][0]) return { x: k[0][1], y: k[0][2] };
  for (let i = 1; i < k.length; i++) {
    if (t > k[i][0]) continue;
    const [t0, x0, y0] = k[i - 1], [t1, x1, y1, arc] = k[i];
    const p = ease.inOut(seg(t, t0, t1));
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
    const bend = Math.sin(Math.PI * p) * arc;
    return { x: lerp(x0, x1, p) - dy / len * bend, y: lerp(y0, y1, p) + dx / len * bend };
  }
  const last = k.at(-1);
  return { x: last[1], y: last[2] };
}

/** Value under a dragged thumb: follows the cursor between the drag's start and end. */
function dragValue(t, [a, b], from, to) {
  if (t <= a) return from;
  if (t >= b) return to;
  const x = cursorAt(t).x;
  return Math.round(clamp((x - layout.range.x) / layout.range.w) * Math.ceil(VIDEO.duration));
}

// ---------- seek ----------
function seek(t, id = 0) {
  // Paint the frame id into the marker so render.js can tell this frame from a stale one.
  // 3 bits per channel, 32 apart: survives small colour drift in the captured frame.
  document.getElementById('marker').style.background = `rgb(${(id & 7) * 32 + 16}, ${((id >> 3) & 7) * 32 + 16}, ${((id >> 6) & 7) * 32 + 16})`;
  const css = (el, name, value) => el.style.setProperty(name, value);

  // Background: fade in, grid travels, ambient light warms then cools to the cover's teal.
  const loaded = ease.out(seg(t, T.coverIn, T.coverIn + 1.2));
  const sway = { y: 5 * Math.sin(2 * Math.PI * t / 8), x: 3 * Math.sin(2 * Math.PI * t / 6.5 + .8), lift: 7 * Math.sin(2 * Math.PI * t / 5.2) };
  $('grid').style.backgroundPosition = `${-sway.y * 3}px ${(t * 34) % 72}px`;
  css($('gridWrap'), '--gx', `${-sway.y * 4}px`);
  css($('gridWrap'), '--gy', `${sway.x * 4}px`);
  $('gridWrap').style.transform = `translate(${-sway.y * 5}px, ${sway.x * 4}px)`;
  const amb = $('ambient');
  css(amb, '--ax', `${30 + sway.y}%`); css(amb, '--ay', `${78 - sway.x}%`);
  css(amb, '--bx', `${74 - sway.y}%`); css(amb, '--by', `${22 + sway.x}%`);
  css(amb, '--wa', lerp(.3, .12, loaded) + .08 * window01(t, T.download[0], T.done, .4, .8));
  css(amb, '--ca', lerp(.06, .3, loaded));
  const g = Math.floor(t * 24);
  $('filmGrain').style.transform = `translate(${(g * 37) % 40 - 20}px, ${(g * 61) % 40 - 20}px)`;

  // App: rises in, then floats with a slow 3D sway (parallax against the grid).
  const enter = ease.outQuint(seg(t, ...T.appIn));
  const scale = 1.36 * lerp(.9, 1, enter);
  app.style.opacity = enter;
  app.style.transform = `translateY(${lerp(90, 0, enter) + sway.lift}px) scale(${scale}) rotateX(${sway.x}deg) rotateY(${sway.y}deg)`;

  // Cursor + clicks.
  const c = cursorAt(t);
  const cur = $('cursor');
  let press = 0, ring = 0, ringP = 0;
  for (const p of presses) {
    press = Math.max(press, window01(t, p - .06, p + .08, .06, .12));
    const r = seg(t, p, p + .5);
    if (r > 0 && r < 1) { ring = 1 - r; ringP = ease.out(r); }
  }
  cur.style.opacity = ease.inOut(seg(t, T.cursorIn, T.cursorIn + .35)) * (1 - seg(t, T.fadeOut[0], T.fadeOut[0] + .4));
  cur.style.transform = `translate(${c.x - 4}px, ${c.y - 3}px) scale(${1 - .14 * press})`;
  $('clickRing').style.opacity = ring * .7;
  $('clickRing').style.transform = `scale(${lerp(.3, 1.5, ringP)})`;

  // Empty screen: cursor-following glow (lagging behind like a soft trail), headline.
  const trail = cursorAt(t - .28);
  const glow = $('glow');
  css(glow, '--x', `${trail.x - 12}px`); css(glow, '--y', `${trail.y - 12}px`);
  css(glow, '--glow-opacity', ease.inOut(seg(t, T.cursorIn + .1, T.cursorIn + .8)));
  $('intro').style.opacity = 1 - loaded;
  document.querySelector('.grain').style.transform = `translate(${[0, -18, 14, -10, 20][Math.floor(t * 6) % 5]}px, ${[0, 12, -20, -8, 16][Math.floor(t * 6) % 5]}px)`;
  const head = seg(t, T.coverIn, T.coverIn + .5);
  $('headline').style.opacity = 1 - head;
  $('headline').style.transform = `translateY(${-12 * ease.inOut(head)}px)`;

  // Paste: button press, link slides in.
  $('paste').style.transform = `scale(${1 - .05 * window01(t, T.paste - .06, T.paste + .1, .06, .12)})`;
  const typed = ease.out(seg(t, T.paste + .06, T.paste + .4));
  $('url').style.opacity = typed > 0 ? 1 : 0;
  $('url').style.clipPath = `inset(0 ${100 - typed * 100}% 0 0)`;
  $('url').parentElement.style.boxShadow = window01(t, T.paste + .05, T.coverIn + .3) > 0
    ? `inset 0 0 0 1px rgba(230, 120, 50, ${.45 * window01(t, T.paste + .05, T.coverIn + .3)})` : '';

  // Video loaded: cover, edge glass, clip section unfolds.
  shell.classList.toggle('has-video', t >= T.coverIn);
  $('cover').style.opacity = loaded;
  $('coverImage').style.scale = lerp(1.26, 1.12, ease.out(seg(t, T.coverIn, T.coverIn + 1.6)));
  $('windowGlass').style.opacity = loaded;
  const unfold = ease.inOut(seg(t, ...T.unfold));
  css(shell, '--clipH', `${unfold * layout.clipH}px`);
  css(shell, '--clipO', seg(t, T.unfold[0] + .2, T.unfold[1]));
  // Chromium keeps the slider's first (fully clipped) paint while the section unfolds; an invisible
  // per-frame nudge forces the section to repaint so the track and thumbs show from the start.
  document.querySelector('.clip-inner').style.transform = `translateX(${(id % 2) * .001}px)`;

  // Range: drag end, then start.
  const end = dragValue(t, T.dragEnd, VIDEO.duration, VIDEO.clip[1]);
  const start = dragValue(t, T.dragStart, 0, VIDEO.clip[0]);
  $('start').value = fmt(start); $('end').value = fmt(end);
  const total = Math.ceil(VIDEO.duration);
  css($('range'), '--a', `${start / total * 100}%`); css($('range'), '--b', `${end / total * 100}%`);
  $('thumbEnd').classList.toggle('dragging', t > T.dragEnd[0] - .05 && t < T.dragEnd[1] + .15);
  $('thumbStart').classList.toggle('dragging', t > T.dragStart[0] - .05 && t < T.dragStart[1] + .15);
  const partial = start > 0 || end < VIDEO.duration;
  $('rangeSummary').textContent = partial ? `Clip · ${shortTime(end - start)} of ${shortTime(VIDEO.duration)}` : `Full video · ${shortTime(VIDEO.duration)}`;
  $('resetRange').hidden = !partial;

  // Download button: hover gradient, click, Downloading, Open in folder.
  const dl = $('download');
  const working = t >= T.click + .1 && t < T.done;
  const done = t >= T.done;
  dl.disabled = t < T.coverIn + .4;
  dl.classList.toggle('working', working);
  const hov = Math.max(window01(t, T.hover[0], T.hover[1], .45, .5), working ? 1 : 0);
  css(dl, '--hov', hov);
  css(dl, '--flow', `${-(t / 8) * 250}%`);
  const ch = Math.round(lerp(23, 255, hov)), cg = Math.round(lerp(18, 255, hov)), cb = Math.round(lerp(15, 255, hov));
  dl.style.color = dl.disabled ? '' : `rgb(${ch}, ${cg}, ${cb})`;
  dl.style.boxShadow = dl.disabled ? '' : `0 6px ${lerp(20, 22, hov)}px rgba(${lerp(0, 216, hov)}, ${lerp(0, 82, hov)}, ${lerp(0, 29, hov)}, ${lerp(.25, .18, hov)})`;
  dl.style.scale = 1 - .03 * window01(t, T.click - .06, T.click + .08, .06, .12);
  dl.querySelector('span').textContent = done ? 'Open in folder' : working ? 'Downloading' : 'Download';
  dl.querySelector('use').setAttribute('href', done ? '#i-folder' : '#i-download');
  $('cancel').disabled = !working;
  for (const id of ['url', 'folder', 'paste', 'chooseFolder', 'start', 'end']) $(id).disabled = working;
  document.querySelectorAll('.mode').forEach(m => { m.disabled = working; });

  // Progress ring + window sweep.
  const ringEl = $('ring');
  const showRing = t >= T.download[0];
  ringEl.hidden = !showRing;
  const rise = ease.out(seg(t, T.download[0], T.download[0] + .45));
  ringEl.style.opacity = rise;
  ringEl.style.scale = lerp(.85, 1, rise);
  const p = done ? 100 : 100 * ease.inOut(seg(t, T.download[0] + .15, T.download[1]));
  css(ringEl, '--p', p);
  $('percent').textContent = Math.floor(p) + '%';
  document.querySelector('.ring-fill').style.setProperty('--spin', `${t * 150}deg`);
  ringEl.classList.toggle('done', done);
  const pop = ease.outBack(seg(t, T.done, T.done + .5));
  const check = document.querySelector('.ring-check');
  check.style.scale = done ? lerp(.4, 1, pop) : 1;
  check.style.opacity = done ? clamp(pop * 1.5) : 0;
  css(shell, '--sweep', window01(t, T.download[0], T.done + .1, .35, .6));
  css(shell, '--sweepSpin', `${t * 80}deg`);

  // Fade in from black, fade out to black (Telegram loops the clip).
  $('fade').style.opacity = Math.max(1 - ease.inOut(seg(t, 0, .6)), ease.inOut(seg(t, ...T.fadeOut)));

  return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

// ---------- liquid-glass refraction (same algorithm as desktop/ui/renderer.js) ----------
function setupRefraction(element, filter, map, { bezel, top = 0 }) {
  if (!CSS.supports('backdrop-filter', 'url(#refract) blur(1px)')) return;
  const canvas = document.createElement('canvas');
  let lastW = 0, lastH = 0;
  function build() {
    const w = Math.round(element.offsetWidth), h = Math.round(element.offsetHeight);
    if (!w || !h || (w === lastW && h === lastH)) return;
    lastW = w; lastH = h;
    const radius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d'), image = ctx.createImageData(w, h), data = image.data;
    const hw = w / 2, hh = h / 2;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const px = x + .5 - hw, py = y + .5 - hh;
        const qx = Math.abs(px) - hw + radius, qy = Math.abs(py) - hh + radius;
        let nx, ny, dist;
        if (qx > 0 && qy > 0) { const len = Math.hypot(qx, qy) || 1; dist = len - radius; nx = qx / len * Math.sign(px); ny = qy / len * Math.sign(py); }
        else if (qx > qy) { dist = qx - radius; nx = Math.sign(px); ny = 0; }
        else { dist = qy - radius; nx = 0; ny = Math.sign(py); }
        const depth = -dist, i = (y * w + x) * 4;
        let dx = 0, dy = 0;
        if (depth < bezel) { const k = 1 - Math.max(0, depth) / bezel, s = k * k; dx = -nx * s; dy = -ny * s; }
        if (y < top) { const k = 1 - y / top; dy += k * k * .8; }
        dx = clamp(dx, -1, 1); dy = clamp(dy, -1, 1);
        data[i] = 128 + dx * 127; data[i + 1] = 128 + dy * 127; data[i + 2] = 128; data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    for (const el of [filter, map]) { el.setAttribute('width', w); el.setAttribute('height', h); }
    filter.setAttribute('x', 0); filter.setAttribute('y', 0);
    map.setAttribute('href', canvas.toDataURL());
    element.classList.add('refract');
  }
  new ResizeObserver(build).observe(element);
}

window.DURATION = DURATION;
window.mountApp = mountApp;
window.seek = seek;
