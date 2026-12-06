const database = new Promise((resolve, reject) => {
  const opening = indexedDB.open('fittwin-food-journal', 2);
  opening.onupgradeneeded = () => {
    const db = opening.result;
    if (!db.objectStoreNames.contains('records')) {
      db.createObjectStore('records', { keyPath: ['account', 'id'] }).createIndex('account', 'account');
    }
    if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
  };
  opening.onerror = () => reject(opening.error);
  opening.onsuccess = () => resolve(opening.result);
});

async function execute(mode, operation, table = 'records') {
  const db = await database;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(table, mode);
    const request = operation(transaction.objectStore(table));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export const recordsFor = account => execute('readonly', store => store.index('account').getAll(account));
export const saveRecord = record => execute('readwrite', store => store.put(record));
export const deleteRecord = (account, id) => execute('readwrite', store => store.delete([account, id]));

export const getLocal = (account, key) => execute('readonly', store => store.get([account, key]), 'settings');
export const setLocal = (account, key, value) => execute('readwrite', store =>
  value == null ? store.delete([account, key]) : store.put(value, [account, key]), 'settings');

export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n, i) => i ? String(n).padStart(2, '0') : n).join('-');
}

export async function jpeg(file) {
  const zh = typeof localStorage !== 'undefined' && localStorage.getItem('fittwin-journal-lang') === 'zh';
  if (!file.type.startsWith('image/') || file.size > 25 * 1024 * 1024) {
    throw new Error(zh ? '请使用 25 MB 以内的照片。' : 'Use an image smaller than 25 MB.');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1350 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}
