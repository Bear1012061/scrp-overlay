/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* Following the game, fast. Instead of taking a screenshot for every check,
   this hidden page keeps one live stream of the display open (the way OBS
   does) and, on each new frame (up to 30 a second), measures only the few
   small landmark areas. Main gets the readings and decides what's open.
   Our own windows are left out of the stream, the same as screenshots. */

/* Windows only sends a frame when something on screen changes. Once the
   game's phone has closed the view can sit still, and main, which wants three
   readings in a row before it hides ours, would wait for the next change.
   A still screen reads the same as its last frame, so that reading is sent
   again until a new frame comes (a few times, then it rests). */
const REPEAT_MS = 40, REPEATS = 3;
let lastOut = null, lastAt = 0, repeated = 0;
setInterval(() => {
  if (!lastOut || repeated >= REPEATS || performance.now() - lastAt < REPEAT_MS) return;
  repeated++;
  lastAt = performance.now();
  window.watch.readings(lastOut);
}, REPEAT_MS / 2);

const canvas = new OffscreenCanvas(1, 1);
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const tracks = new Set();
let run = 0;            // bumps on every new config, which stops the old streams
let landmarks = {};     // name → {display, rects (fractions), sig}

window.watch.onConfig(cfg => {
  const mine = ++run;
  for (const track of tracks) track.stop();
  tracks.clear();
  landmarks = cfg.landmarks || {};
  lastOut = null;
  for (const d of cfg.displays || []) start(d, mine).catch(e => { if (mine === run) window.watch.failed(e.message || e); });
});

async function start(d, mine) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: d.sourceId,
      minWidth: d.width, maxWidth: d.width, minHeight: d.height, maxHeight: d.height, maxFrameRate: 30 } },
  });
  const track = stream.getVideoTracks()[0];
  if (mine !== run) { track.stop(); return; }
  tracks.add(track);
  try {
    track.addEventListener('ended', () => { if (mine === run) window.watch.failed('stream ended'); });
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    let failures = 0;
    for (;;) {
      const { value: frame, done } = await reader.read();
      if (done) { if (mine === run) window.watch.failed('stream stopped'); return; }
      try {
        if (mine !== run) { track.stop(); return; }
        // Every frame counts: a skipped one may be the last before the screen goes still.
        await measure(d.id, frame, mine);
        failures = 0;
      } catch (e) {
        if (++failures >= 3) throw e;
      } finally {
        frame.close();
      }
    }
  } finally { tracks.delete(track); track.stop(); }
}

/* Each landmark's areas at full size, as the grey grids main learned them. */
async function measure(display, frame, mine) {
  const W = frame.displayWidth, H = frame.displayHeight, out = {};
  for (const [name, l] of Object.entries(landmarks)) {
    if (l.display !== display) continue;
    const sig = [];
    for (const r of l.rects) {
      // Match the calibration pixels exactly. Even-align only the video
      // buffer, then skip its padding when computing the signature.
      const x = Math.floor(r.x * W), y = Math.floor(r.y * H);
      const w = Math.min(W - x, Math.max(1, Math.floor(r.w * W)));
      const h = Math.min(H - y, Math.max(1, Math.floor(r.h * H)));
      if (w <= 0 || h <= 0) { sig.length = 0; break; }
      sig.push(...await grey(frame, x, y, w, h));
    }
    if (name === 'phoneOpen') out.earpiece = landmarkDifference(name, sig, l.sig, true);
    out[name] = landmarkDifference(name, sig, l.sig);
  }
  if (mine !== run || !Object.keys(out).length) return;
  lastOut = { ...lastOut, ...out }; lastAt = performance.now(); repeated = 0;
  window.watch.readings(out);
}

/* The grey grid of one area. Video frames (I420, NV12) already carry a grey
   (luma) plane, so only those bytes are copied; anything else is drawn. */
async function grey(frame, x, y, w, h) {
  if (/^(I420|I422|I444|NV12)$/.test(frame.format || '') && !(frame.displayWidth % 2 || frame.displayHeight % 2)) {
    const dx = x % 2, dy = y % 2, width = w, height = h;
    x -= dx; y -= dy;
    w = (width + dx + 1) & ~1;
    h = (height + dy + 1) & ~1;
    const rect = { x, y, width: w, height: h };
    const buf = new Uint8Array(frame.allocationSize({ rect }));
    const [plane] = await frame.copyTo(buf, { rect });
    // Limited-range luma (16-235) back to 0-255, as the learned grids are.
    const full = frame.colorSpace && frame.colorSpace.fullRange;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let j = 0; j < height; j++) {
      for (let i = 0; i < width; i++) {
        const v = buf[plane.offset + (j + dy) * plane.stride + i + dx];
        const g = full ? v : (v - 16) * 255 / 219;
        const k = (j * width + i) * 4;
        rgba[k] = rgba[k + 1] = rgba[k + 2] = g;
      }
    }
    return signature(rgba, width, height, { x: 0, y: 0, w: 1, h: 1 }, true);
  }
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.drawImage(frame, x, y, w, h, 0, 0, w, h);
  return signature(ctx.getImageData(0, 0, w, h).data, w, h, { x: 0, y: 0, w: 1, h: 1 }, true);
}
