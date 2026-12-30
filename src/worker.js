// Looks at video frames away from the page, so the video keeps playing smoothly.
// The same ?… as this file was loaded with, so that no old copy of one is mixed with new ones.
importScripts(...['camera.js', 'button.js', 'detect.js', 'tracker.js'].map(f => f + self.location.search));
const watcher = Snooker.createWatcher();
let rev = 0;
onmessage = ({ data }) => {
  // Corners set by hand, or null to look for the table again.
  if ('corners' in data) { rev = data.rev; watcher.setCorners(data.corners); return; }
  if (data.restart) { rev = data.rev; watcher.restart(); return; }
  if (data.scan) {      // where in a shared page or window is the table?
    const img = { data: new Uint8ClampedArray(data.pixels), width: data.width, height: data.height };
    let part = null;
    try { part = Snooker.tablePart(Snooker.findTable(img, 0.015), img.width, img.height); } catch { /* none, then */ }
    postMessage({ scan: true, part, rev });
    return;
  }
  const t = performance.now(), img = { data: new Uint8ClampedArray(data.pixels), width: data.width, height: data.height };
  let result;
  try { result = watcher.look(img, data.time, data.paused); } catch (e) { result = { failed: String(e) }; }
  postMessage({ ...result, id: data.id, time: data.time, rev, ms: Math.round(performance.now() - t) });
};
