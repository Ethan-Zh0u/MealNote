let database;
function openDatabase() {
  if (database) return database;
  database = new Promise((resolve, reject) => {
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
  }).catch(error => {
    database = null;
    throw error;
  });
  return database;
}

async function execute(mode, operation, table = 'records') {
  const db = await openDatabase();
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

// An explicit empty list means the last photo was removed. Only legacy
// records without this list fall back to the old single-photo field.
export function recordPhotos(record) {
  if (!record || record.source === 'receipt') return [];
  const images = record.photos ?? (record.photo ? [{ data:record.photo }] : []);
  return Array.isArray(images) ? images.filter(photo => photo?.data && photo.include !== false) : [];
}

export const getLocal = (account, key) => execute('readonly', store => store.get([account, key]), 'settings');
export const setLocal = (account, key, value) => execute('readwrite', store =>
  value == null ? store.delete([account, key]) : store.put(value, [account, key]), 'settings');

// Read and commit related changes in one IndexedDB transaction. The callback
// may await these reads only. Network requests must stay outside the transaction.
export async function editJournal(account, work) {
  const db = await openDatabase();
  const tx = db.transaction(['records', 'settings'], 'readwrite');
  const rows = tx.objectStore('records');
  const settings = tx.objectStore('settings');
  const read = req => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error ?? new Error('Journal transaction cancelled'));
  });
  try {
    const result = await work({
      records: () => read(rows.index('account').getAll(account)),
      record: id => read(rows.get([account, id])),
      save: row => rows.put({ ...row, account }),
      remove: id => rows.delete([account, id]),
      get: key => read(settings.get([account, key])),
      set: (key, value) => value == null ? settings.delete([account, key]) : settings.put(value, [account, key]),
    });
    await done;
    return result;
  } catch (error) {
    try { tx.abort(); } catch { /* already aborted */ }
    await done.catch(() => {});
    throw error;
  }
}

export async function draftsFor(account) {
  const range = IDBKeyRange.bound([account,'draft'], [account,'draft-\uffff']);
  const drafts = await execute('readonly', store => store.getAll(range), 'settings');
  return drafts.filter(draft => draft?.id && draft.data).sort((a,b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
}

export async function replaceDraft(journal, id, draft) {
  // The previous version kept a single draft under a fixed key.
  if ((await journal.get('draft'))?.id === id) journal.set('draft', null);
  journal.set('draft-' + id, draft);
}

export function sameRecordVersion(current, expected) {
  if (!expected) return !current;
  return current?.id === expected.id && current.revision === expected.revision &&
    (current.updatedAt ?? current.created) === (expected.updatedAt ?? expected.created);
}

export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n, i) => i ? String(n).padStart(2, '0') : n).join('-');
}

// Time inputs show minutes. Retain the original seconds and milliseconds
// unless the user actually picks a different minute.
export function entryTime(day, clock, reference = Date.now()) {
  const origin = new Date(reference);
  const original = origin.toTimeString().slice(0, 5);
  if (clock != null && clock !== original) return new Date(day + 'T' + clock).getTime();
  if (day === localDay(origin)) return origin.getTime();
  const sameTime = new Date(day + 'T' + original);
  return sameTime.setSeconds(origin.getSeconds(), origin.getMilliseconds());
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
