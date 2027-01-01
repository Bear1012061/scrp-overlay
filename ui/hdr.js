/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* ── HDR ──────────────────────────────────────────────────────────
   With Windows HDR or Auto HDR on, the game is drawn brighter than any
   ordinary app, so an SDR screen next to it looks grey. A WebGPU
   canvas with extended range (values above 1 mean brighter than ordinary
   white) lies over the page and multiplies it: every pixel by the same
   factor, so white gets as bright as the game's and dark text stays dark.
   Only on a screen that says it is HDR; elsewhere the page is untouched. */
let hdrConfirmed = false, hdrBackground = false;
let hdrWanted = 1, hdrCanvas = null, hdrDevice = null;
const hdrScreen = matchMedia('(dynamic-range: high)');
hdrScreen.addEventListener('change', () => setHdr(hdrWanted, hdrConfirmed, hdrBackground));
async function setHdr(boost, capturedHdr = false, backgroundOnly = false) {
  hdrBackground = backgroundOnly === true;
  hdrConfirmed = capturedHdr === true;
  hdrWanted = Number(boost) || 1;
  const level = (hdrScreen.matches || hdrConfirmed) && hdrWanted > 1 ? hdrWanted : 1;
  if (level === 1) { if (hdrBackground) document.body.classList.remove('hdr-background'); if (hdrCanvas) hdrCanvas.style.display = 'none'; return; }
  try { await hdrPaint(level); } catch (e) { console.error('hdr:', e.message); if (hdrCanvas) hdrCanvas.style.display = 'none'; }
}
async function hdrPaint(level) {
  if (!navigator.gpu) throw new Error('no WebGPU');
  if (!hdrDevice) {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error('no GPU adapter');
    hdrDevice = await adapter.requestDevice();
  }
  if (hdrWanted !== level || !(hdrScreen.matches || hdrConfirmed)) return;
  if (!hdrCanvas) {
    hdrCanvas = document.createElement('canvas');
    hdrCanvas.id = 'hdr';
    document.body.append(hdrCanvas);
    new ResizeObserver(() => { if (hdrCanvas.style.display !== 'none') hdrPaint(Number(hdrCanvas.dataset.level)).catch(() => {}); }).observe(document.body);
  }
  hdrCanvas.width = Math.max(1, Math.round(innerWidth * devicePixelRatio / 8));   // one colour: a small canvas, stretched
  hdrCanvas.height = Math.max(1, Math.round(innerHeight * devicePixelRatio / 8));
  hdrCanvas.dataset.level = level;
  const ctx = hdrCanvas.getContext('webgpu');
  ctx.configure({ device: hdrDevice, format: 'rgba16float', alphaMode: 'opaque', toneMapping: { mode: 'extended' } });
  const enc = hdrDevice.createCommandEncoder();
  const v = hdrBackground ? 1.055 * Math.pow(Number(level), 1 / 2.4) - 0.055 : Number(level);
  enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: v, g: v, b: v, a: 1 } }] }).end();
  hdrDevice.queue.submit([enc.finish()]);
  if (hdrBackground) document.body.classList.add('hdr-background');
  hdrCanvas.style.display = (hdrScreen.matches || hdrConfirmed) && hdrWanted > 1 ? '' : 'none';
}
