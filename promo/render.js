// Renders the promo video frame by frame in Electron's Chromium and encodes it with the bundled ffmpeg.
// Needs promo/assets/cover.jpg (not in git: a YouTube cover, e.g. i.ytimg.com/vi/K3Qzzggn--s/maxresdefault.jpg).
// Run from the repo root:
//   desktop/node_modules/electron/dist/electron.exe promo/render.js                  -> promo/out/simpletube-promo.mp4
//   desktop/node_modules/electron/dist/electron.exe promo/render.js --stills 2,4.5,9 -> PNG stills for quick review
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SIZE = 1080, FPS = 60;
const root = path.resolve(__dirname, '..');
const out = path.join(__dirname, 'out');
const ffmpeg = path.join(root, 'tools', 'ffmpeg.exe');
const stillsArg = process.argv.find(a => a.startsWith('--stills'));
const stills = stillsArg ? process.argv[process.argv.indexOf(stillsArg) + 1].split(',').map(Number) : null;

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); // keep painting while hidden

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const win = new BrowserWindow({
    width: SIZE, height: SIZE + 2, show: false, useContentSize: true, // +2 px rows hold the frame-id marker
    paintWhenInitiallyHidden: true,
    webPreferences: { backgroundThrottling: false, contextIsolation: false },
  });
  await win.loadFile(path.join(__dirname, 'scene.html'));

  // Mount the real app markup (minus its script) so the video matches the program.
  const index = fs.readFileSync(path.join(root, 'desktop', 'ui', 'index.html'), 'utf8');
  const body = index.slice(index.indexOf('<body>') + 6, index.indexOf('<script'));
  await win.webContents.executeJavaScript(`document.fonts.ready.then(() => mountApp(${JSON.stringify(body)}))`);
  const duration = await win.webContents.executeJavaScript('DURATION');

  // A capture can return a frame painted before seek() took effect. seek() paints the frame id
  // into a marker below the frame; we capture until the marker matches, then crop it off.
  const wc = win.webContents;
  const markerOf = image => {
    const bgra = image.toBitmap(), width = image.getSize().width, i = ((SIZE + 1) * width + 2) * 4;
    const level = v => Math.max(0, Math.min(7, Math.round((v - 16) / 32)));
    return level(bgra[i + 2]) + level(bgra[i + 1]) * 8 + level(bgra[i]) * 64; // BGRA: R, G, B
  };
  let frameId = 0;
  const capture = async t => {
    const id = ++frameId % 512;
    await wc.executeJavaScript(`seek(${t}, ${id})`);
    for (let tries = 0; tries < 400; tries++) {
      const image = await wc.capturePage();
      if (image.getSize().height >= SIZE + 2 && markerOf(image) === id) return image.crop({ x: 0, y: 0, width: SIZE, height: SIZE });
      if (tries % 20 === 19) await wc.executeJavaScript(`seek(${t}, ${id})`); // nudge a repaint
      await new Promise(r => setTimeout(r, 10));
    }
    const last = await wc.capturePage(), b = last.toBitmap(), j = ((SIZE + 1) * last.getSize().width + 2) * 4;
    fs.writeFileSync(path.join(out, "stuck.png"), last.toPNG());
    throw Error(`Frame at ${t}s never painted (want ${id}, got ${markerOf(last)}; BGR ${b[j]},${b[j + 1]},${b[j + 2]}; ${last.getSize().width}x${last.getSize().height})`);
  };

  if (stills) {
    for (const t of stills) {
      const image = await capture(t);
      fs.writeFileSync(path.join(out, `still-${t.toFixed(2)}.png`), image.toPNG());
    }
    console.log(`Saved ${stills.length} stills to ${out}`);
    return app.quit();
  }

  const file = path.join(out, 'simpletube-promo.mp4');
  const encoder = spawn(ffmpeg, ['-v', 'error', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${SIZE}x${SIZE}`, '-r', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
    '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((resolve, reject) => encoder.on('close', code => (code ? reject(Error('ffmpeg exited ' + code)) : resolve())));

  const frames = Math.round(duration * FPS);
  const started = Date.now();
  for (let i = 0; i < frames; i++) {
    const image = await capture(i / FPS);
    const { width, height } = image.getSize();
    if (width !== SIZE || height !== SIZE) throw Error(`Frame is ${width}×${height}, expected ${SIZE}×${SIZE}`);
    if (!encoder.stdin.write(image.toBitmap())) await new Promise(r => encoder.stdin.once('drain', r));
    if (i % 60 === 0) process.stdout.write(`frame ${i}/${frames} (${((Date.now() - started) / 1000).toFixed(0)}s)\n`);
  }
  encoder.stdin.end();
  await done;
  console.log(`Saved ${file} (${(fs.statSync(file).size / 1048576).toFixed(1)} MB, ${frames} frames)`);
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
