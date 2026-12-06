export function quality(pixels, width, height, previous) {
  const light = new Uint8Array(width * height);
  for (let i = 0; i < light.length; i++) {
    light[i] = (pixels[4 * i] * 2 + pixels[4 * i + 1] * 5 + pixels[4 * i + 2]) / 8;
  }
  let dark = 0, bright = 0, motion = 0, edges = 0, contrast = 0, curvature = 0, count = 0;
  for (let y = Math.ceil(height * 0.2); y < height * 0.8; y++) {
    for (let x = Math.ceil(width * 0.2); x < width * 0.8; x++) {
      const i = y * width + x, center = light[i];
      count++;
      if (center < 35) dark++;
      if (center > 238) bright++;
      if (previous) motion += Math.abs(previous[i] - center);
      const l = light[i - 1], r = light[i + 1], u = light[i - width], b = light[i + width];
      const edge = Math.max(Math.abs(l - r), Math.abs(u - b));
      if (edge > 10) {
        edges++;
        contrast += Math.min(edge, 100);
        curvature += Math.min(60, Math.max(Math.abs(l + r - 2 * center), Math.abs(u + b - 2 * center)));
      }
    }
  }
  const score = curvature / Math.max(1, contrast);
  const zh = typeof localStorage !== 'undefined' && localStorage.getItem('fittwin-journal-lang') === 'zh';
  const issue = dark > count * 0.78 ? (zh ? '画面偏暗' : 'Too dark')
    : bright > count * 0.85 ? (zh ? '画面偏亮' : 'Too bright')
    : motion > count * 12 ? (zh ? '请稳住手机' : 'Hold steady')
    : edges < count / 100 || score < 0.22 ? (zh ? '正在对焦' : 'Focusing') : '';
  return { light, score, issue };
}

export function shot(video, cap = 1350) {
  const scale = Math.min(1, cap / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.81);
}

export async function steadyShot(video, update, signal) {
  const thumb = document.createElement('canvas');
  const width = thumb.width = 128;
  const height = thumb.height = 96;
  const context = thumb.getContext('2d', { willReadFrequently: true });
  const start = performance.now();
  let previous, best, bestScore = -Infinity, steadyAt = null;
  const zh = typeof localStorage !== 'undefined' && localStorage.getItem('fittwin-journal-lang') === 'zh';
  while (performance.now() - start < 7000) {
    signal.throwIfAborted();
    if (!video.videoWidth) throw new Error(zh ? '相机尚未准备好。' : 'Camera is not ready yet.');
    context.drawImage(video, 0, 0, width, height);
    const current = quality(context.getImageData(0, 0, width, height).data, width, height, previous);
    previous = current.light;
    if (!current.issue) {
      steadyAt ??= performance.now();
      if (current.score > bestScore) {
        bestScore = current.score;
        best = shot(video);
      }
      if (performance.now() - steadyAt >= 850) return best;
    } else {
      steadyAt = null;
    }
    update(current.issue || (zh ? '保持当前角度' : 'Hold this angle'));
    await new Promise(resolve => setTimeout(resolve, 145));
  }
  signal.throwIfAborted();
  return best ?? shot(video);
}

export async function cropImage(source, zoom, x, y) {
  const image = new Image();
  image.src = source;
  await image.decode();
  const width = image.width / zoom, height = image.height / zoom;
  const left = (image.width - width) * x, top = (image.height - height) * y;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  canvas.getContext('2d').drawImage(image, left, top, width, height, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

export async function rotateImage(source) {
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.height;
  canvas.height = image.width;
  const ctx = canvas.getContext('2d');
  ctx.translate(canvas.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(image, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.82);
}
