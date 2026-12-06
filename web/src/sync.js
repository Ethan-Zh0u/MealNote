import { api } from './api.js';
import { deleteRecord, getLocal, recordsFor, saveRecord, setLocal } from './local.js';

const MAX_CLOUD_RECORD_BYTES = 950_000;
const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const DELETED_META_KEY = 'sync-deleted';
export const SETTINGS_META_KEY = 'sync-settings-meta';

function recordTimestamp(record) {
  return Number(record?.updatedAt ?? record?.created ?? 0);
}

async function shrinkDataUrl(dataUrl, maxSide = 640, quality = 0.72) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return dataUrl;
  if (typeof document === 'undefined' || typeof Image === 'undefined') return dataUrl;
  if (dataUrl.length <= 80_000) return dataUrl;
  try {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return dataUrl;
    context.fillStyle = 'white';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const shrunk = canvas.toDataURL('image/jpeg', quality);
    return shrunk.length < dataUrl.length ? shrunk : dataUrl;
  } catch {
    return dataUrl;
  }
}

export async function prepareRecordForCloud(record) {
  const copy = { ...record };
  if (Array.isArray(copy.photos) && copy.photos.length) {
    copy.photos = await Promise.all(
      copy.photos.slice(0, 4).map(async item => ({ data: await shrinkDataUrl(item?.data) })),
    );
  }
  if (typeof copy.photo === 'string') {
    copy.photo = await shrinkDataUrl(copy.photo);
  }
  if (JSON.stringify(copy).length > MAX_CLOUD_RECORD_BYTES && Array.isArray(copy.photos) && copy.photos.length > 1) {
    copy.photos = [copy.photos[0]];
  }
  if (JSON.stringify(copy).length > MAX_CLOUD_RECORD_BYTES) {
    delete copy.photos;
    delete copy.photo;
  }
  return copy;
}

export async function pushRecord(record, apiFetch = api) {
  const updatedAt = recordTimestamp(record) || Date.now();
  const prepared = await prepareRecordForCloud({ ...record, updatedAt });
  await apiFetch(`/records/${encodeURIComponent(record.id)}`, {
    method: 'PUT',
    body: { record: prepared, updatedAt },
  });
}

export async function pushDelete(id, deletedAt = Date.now(), apiFetch = api) {
  await apiFetch(`/records/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    body: { deletedAt },
  });
}

export async function pushSetting(key, value, updatedAt = Date.now(), apiFetch = api) {
  await apiFetch(`/settings/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: { value, updatedAt },
  });
}

export async function markLocalDeleted(account, id, deletedAt = Date.now()) {
  const existing = (await getLocal(account, DELETED_META_KEY)) ?? {};
  const next = { ...existing, [id]: Math.max(Number(existing[id] ?? 0), deletedAt) };
  await setLocal(account, DELETED_META_KEY, next);
  return deletedAt;
}

export async function recordLocalSettingTime(account, key, updatedAt = Date.now()) {
  const existing = (await getLocal(account, SETTINGS_META_KEY)) ?? {};
  const next = { ...existing, [key]: updatedAt };
  await setLocal(account, SETTINGS_META_KEY, next);
  return updatedAt;
}

export function mergeSyncState({
  account,
  localRecords = [],
  localDeleted = {},
  localSettings = null,
  localSettingsMeta = {},
  remote = {},
  now = Date.now(),
}) {
  const localMap = new Map(localRecords.map(r => [r.id, r]));
  const remoteMap = new Map((remote.records ?? []).map(r => [r.id, r]));
  const remoteDeletedMap = new Map((remote.deleted ?? []).map(d => [d.id, Number(d.deletedAt ?? 0)]));

  const allIds = new Set([...localMap.keys(), ...remoteMap.keys(), ...Object.keys(localDeleted), ...remoteDeletedMap.keys()]);

  const recordsToSave = [];
  const recordIdsToDelete = [];
  const recordsToUpload = [];
  const deletesToUpload = [];
  const mergedRecords = [];
  const nextDeleted = {};

  for (const id of allIds) {
    const local = localMap.get(id);
    const remoteRec = remoteMap.get(id);
    const localDel = Number(localDeleted[id] ?? 0);
    const remoteDel = Number(remoteDeletedMap.get(id) ?? 0);
    const localTs = local ? recordTimestamp(local) : 0;
    const remoteTs = remoteRec ? recordTimestamp(remoteRec) : 0;

    const maxDel = Math.max(localDel, remoteDel);
    const maxLive = Math.max(localTs, remoteTs);

    if (maxDel > 0 && maxDel >= maxLive) {
      if (local) recordIdsToDelete.push(id);
      if (localDel > remoteDel) deletesToUpload.push({ id, deletedAt: localDel });
      if (now - maxDel < TOMBSTONE_TTL_MS) nextDeleted[id] = maxDel;
      continue;
    }

    if (local && (!remoteRec || localTs > remoteTs)) {
      const normalized = { ...local, account, updatedAt: localTs || now };
      mergedRecords.push(normalized);
      recordsToUpload.push(normalized);
      if (!local.updatedAt) recordsToSave.push(normalized);
    } else if (remoteRec && (!local || remoteTs > localTs)) {
      const keepLocalPhotos = local && local.revision && local.revision === remoteRec.revision && local.photos?.length;
      const normalized = {
        ...remoteRec,
        account,
        updatedAt: remoteTs,
        ...(keepLocalPhotos ? { photos: local.photos } : {}),
      };
      mergedRecords.push(normalized);
      recordsToSave.push(normalized);
    } else if (local) {
      mergedRecords.push(local);
    }
  }

  const settingsToSave = {};
  const settingsToUpload = [];
  const nextSettingsMeta = { ...localSettingsMeta };
  const remoteSettings = remote.settings ?? {};

  const localProfileTs = Number(localSettingsMeta.settings ?? 0);
  const remoteProfile = remoteSettings.settings;
  const remoteProfileTs = Number(remoteProfile?.updatedAt ?? 0);
  const hasLocalProfile = localSettings && typeof localSettings === 'object' && Object.keys(localSettings).length > 0;

  let mergedSettings = localSettings ?? {};
  if (remoteProfile && (remoteProfileTs > localProfileTs || (!hasLocalProfile && remoteProfileTs > 0))) {
    mergedSettings = remoteProfile.value ?? {};
    settingsToSave.settings = { value: mergedSettings, updatedAt: remoteProfileTs };
    nextSettingsMeta.settings = remoteProfileTs;
  } else if (hasLocalProfile && (!remoteProfile || localProfileTs > remoteProfileTs)) {
    const ts = localProfileTs || now;
    settingsToUpload.push({ key: 'settings', value: localSettings, updatedAt: ts });
    nextSettingsMeta.settings = ts;
  }

  for (const [key, entry] of Object.entries(remoteSettings)) {
    if (key === 'settings') continue;
    const remoteTs = Number(entry?.updatedAt ?? 0);
    const localTs = Number(localSettingsMeta[key] ?? 0);
    if (remoteTs > localTs) {
      settingsToSave[key] = { value: entry.value, updatedAt: remoteTs };
      nextSettingsMeta[key] = remoteTs;
    }
  }

  return {
    recordsToSave,
    recordIdsToDelete,
    recordsToUpload,
    deletesToUpload,
    settingsToSave,
    settingsToUpload,
    nextDeleted,
    nextSettingsMeta,
    mergedRecords,
    mergedSettings,
  };
}

export async function syncAccount(account, { apiFetch = api } = {}) {
  const [localRecords, localDeleted, localSettings, localSettingsMeta, remote] = await Promise.all([
    recordsFor(account),
    getLocal(account, DELETED_META_KEY),
    getLocal(account, 'settings'),
    getLocal(account, SETTINGS_META_KEY),
    apiFetch('/sync'),
  ]);

  const plan = mergeSyncState({
    account,
    localRecords: localRecords ?? [],
    localDeleted: localDeleted ?? {},
    localSettings: localSettings ?? null,
    localSettingsMeta: localSettingsMeta ?? {},
    remote: remote ?? {},
  });

  await Promise.all([
    ...plan.recordsToSave.map(rec => saveRecord(rec)),
    ...plan.recordIdsToDelete.map(id => deleteRecord(account, id)),
    ...Object.entries(plan.settingsToSave).map(([key, item]) => setLocal(account, key, item.value)),
    setLocal(account, DELETED_META_KEY, Object.keys(plan.nextDeleted).length ? plan.nextDeleted : null),
    setLocal(account, SETTINGS_META_KEY, Object.keys(plan.nextSettingsMeta).length ? plan.nextSettingsMeta : null),
  ]);

  const uploads = [
    ...plan.recordsToUpload.map(rec => pushRecord(rec, apiFetch)),
    ...plan.deletesToUpload.map(item => pushDelete(item.id, item.deletedAt, apiFetch)),
    ...plan.settingsToUpload.map(item => pushSetting(item.key, item.value, item.updatedAt, apiFetch)),
  ];
  await Promise.all(uploads);

  return {
    records: plan.mergedRecords,
    settings: plan.mergedSettings,
  };
}
