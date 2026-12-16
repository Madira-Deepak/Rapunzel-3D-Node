// Returns samplers over the photo: colorAt(u,v) -> [r,g,b] 0..1 (full-res, enhanced), depthAt(u,v) -> 0..1 (1 = nearest)
export async function analyse(img, onStatus, focus = [0.6, 0.5]) {
  const w = Math.min(img.naturalWidth, 1600), h = Math.round((w * img.naturalHeight) / img.naturalWidth);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;

  const raw = (x, y) => { // clamp + read pixel
    x = Math.max(0, Math.min(w - 1, x | 0)); y = Math.max(0, Math.min(h - 1, y | 0));
    const i = (y * w + x) * 4; return [px[i], px[i + 1], px[i + 2]];
  };
  const colorAt = (u, v, r = 0.5 * (w / 215)) => { // average a small box -> no aliasing, then boost contrast
    const X = u * w, Y = v * h, s = [raw(X - r, Y - r), raw(X + r, Y - r), raw(X - r, Y + r), raw(X + r, Y + r), raw(X, Y)];
    return [0, 1, 2].map((k) => {
      let a = s.reduce((t, p) => t + p[k], 0) / s.length / 255;
      a = (a - 0.5) * 1.12 + 0.5;          // contrast
      return Math.max(0, Math.min(1, a * 1.06));
    });
  };

  let depthAt, ml = false;
  try {
    onStatus('Estimating 3D depth with AI (first run downloads ~30 MB)…');
    const { pipeline } = await import('@huggingface/transformers');
    const est = await pipeline('depth-estimation', 'onnx-community/depth-anything-v2-small');
    const { depth: d } = await est(img.src);
    let lo = 255, hi = 0;
    for (let i = 0; i < d.data.length; i += d.channels) { lo = Math.min(lo, d.data[i]); hi = Math.max(hi, d.data[i]); }
    const at = (x, y) => (d.data[(Math.max(0, Math.min(d.height - 1, y)) * d.width + Math.max(0, Math.min(d.width - 1, x))) * d.channels] - lo) / (hi - lo || 1);
    depthAt = (u, v) => { // bilinear
      const x = u * (d.width - 1), y = v * (d.height - 1), x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
      return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
    };
    ml = true;
  } catch (e) {
    console.warn('AI depth unavailable, using approximate depth:', e);
    onStatus('AI depth unavailable (offline?) — using approximate depth');
    depthAt = (u, v) => {
      const [r, g, b] = colorAt(u, v);
      const face = Math.exp(-(((u - focus[0]) ** 2) / 0.09 + ((v - focus[1]) ** 2) / 0.16));
      return Math.min(1, 0.15 + face * 0.7 + (1 - (r * 0.3 + g * 0.59 + b * 0.11)) * 0.1);
    };
  }
  return { colorAt, depthAt, ml };
}
