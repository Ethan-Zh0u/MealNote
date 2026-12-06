export async function api(path, { method = 'GET', body, signal } = {}) {
  const response = await fetch(`/api${path}`, {
    method, signal,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return null;
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}

export const worker = 'serviceWorker' in navigator
  ? navigator.serviceWorker.register('/sw.js').catch(() => null)
  : Promise.resolve(null);

export async function notificationSubscription(publicKey) {
  if (!publicKey) throw new Error('服务器尚未开启通知推送。');
  if (!('Notification' in window) || !('PushManager' in window)) {
    throw new Error('请先将餐记添加到主屏幕，再从主屏幕打开。');
  }
  if (await Notification.requestPermission() !== 'granted') throw new Error('请在系统设置里允许餐记通知。');
  const registration = await worker;
  if (!registration) throw new Error('无法连接通知服务。请检查是否使用 HTTPS。');
  const ready = await navigator.serviceWorker.ready;
  const saved = await ready.pushManager.getSubscription();
  if (saved) return saved;
  const bytes = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  return ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
}
