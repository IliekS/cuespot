// Looks at video frames away from the page, so the video keeps playing smoothly.
// The same ?… as this file was loaded with, so that no old copy of one is mixed with new
// ones, and all of them know which game it is.
importScripts(...['camera.js', 'button.js', 'detect.js', 'detect9.js', 'tracker.js'].map(f => f + self.location.search));
const watcher = Snooker.createWatcher();
let rev = 0, canvas = null, pen = null;
function pixelsOf({ pixels, picture, from, width, height }) {
  if (pixels) return new Uint8ClampedArray(pixels);
  if (!canvas) { canvas = new OffscreenCanvas(width, height); pen = canvas.getContext('2d', { willReadFrequently: true }); }
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  pen.drawImage(picture, ...from, 0, 0, width, height);
  picture.close();
  return pen.getImageData(0, 0, width, height).data;
}
onmessage = ({ data }) => {
  // Corners set by hand, or null to look for the table again.
  if ('corners' in data) { rev = data.rev; watcher.setCorners(data.corners); return; }
  if (data.restart) { rev = data.rev; watcher.restart(); return; }
  if (data.scan) {      // where in a shared page or window is the table?
    const img = { data: pixelsOf(data), width: data.width, height: data.height };
    let part = null;
    try { part = Snooker.tablePart((Snooker.findTop && Snooker.findTop(img)) || Snooker.findTable(img, 0.015), img.width, img.height); } catch { /* none, then */ }
    postMessage({ scan: true, part, rev });
    return;
  }
  const t = performance.now(), img = { data: pixelsOf(data), width: data.width, height: data.height };
  let result;
  try { result = watcher.look(img, data.time, data.paused); } catch (e) { result = { failed: String(e) }; }
  postMessage({ ...result, id: data.id, time: data.time, rev, ms: Math.round(performance.now() - t) });
};
