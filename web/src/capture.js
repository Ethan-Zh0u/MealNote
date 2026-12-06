export function shot(video, cap = 1350) {
  // Match object-fit: cover so the photo includes exactly what the viewfinder showed.
  const { videoWidth, videoHeight, clientWidth, clientHeight } = video;
  const aspect = clientWidth && clientHeight ? clientWidth / clientHeight : videoWidth / videoHeight;
  const width = Math.min(videoWidth, videoHeight * aspect);
  const height = Math.min(videoHeight, videoWidth / aspect);
  const scale = Math.min(1, cap / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(video, (videoWidth - width) / 2, (videoHeight - height) / 2, width, height,
    0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.81);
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
