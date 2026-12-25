import { getLang, tr } from './i18n.js';

export async function api(path, { method = 'GET', body, signal } = {}) {
  const headers = { 'X-Journal-Lang': getLang() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const options = { method, signal, headers, body: body === undefined ? undefined : JSON.stringify(body) };
  let response;
  try { response = await fetch(`/api${path}`, options); }
  catch (issue) {
    if (signal?.aborted || issue.name === 'AbortError') throw issue;
    throw Object.assign(new Error(tr('Check your internet connection and try again.', '暂时连不上服务，请检查网络后重试。')), { status:0 });
  }
  if (response.status === 204) return null;
  const unavailable = tr('The service could not respond. Try again shortly.', '服务暂时没有响应，请稍后重试。');
  let result;
  try { result = await response.json(); }
  catch (issue) {
    if (signal?.aborted || issue.name === 'AbortError') throw issue;
    throw Object.assign(new Error(unavailable), { status:response.status, invalidResponse:true });
  }
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new CustomEvent('journal-auth-expired'));
    throw Object.assign(new Error(typeof result?.error === 'string' ? result.error : unavailable), { status: response.status });
  }
  return result;
}

export const worker = 'serviceWorker' in navigator
  ? navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => null)
  : Promise.resolve(null);

export async function notificationSubscription(publicKey) {
  if (!publicKey) throw new Error(tr('Push notifications are not enabled on this server.', '服务器尚未开启通知推送。'));
  if (!('Notification' in window) || !('PushManager' in window)) {
    throw new Error(tr('Add FitTwin to your Home Screen first, then open it from the icon.', '请先将餐记添加到主屏幕，再从主屏幕打开。'));
  }
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error(tr('Allow notifications for FitTwin in system settings.', '请在系统设置里允许餐记通知。'));
  }
  const registration = await worker;
  if (!registration) {
    throw new Error(tr('Could not connect to the notification service. Check that you are using HTTPS.', '无法连接通知服务。请检查是否使用 HTTPS。'));
  }
  const ready = await navigator.serviceWorker.ready;
  const saved = await ready.pushManager.getSubscription();
  if (saved) return saved;
  const bytes = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  return ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
}
