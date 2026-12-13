import { api } from './api.js';
import { mergeMeal, stampMeal } from '../shared/record-sync.js';
import { mergeChat, mergeSetting, stampProfile } from '../shared/setting-sync.js';
import { editJournal, getLocal, recordsFor, replaceDraft, sameRecordVersion } from './local.js';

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
  const result = await apiFetch(`/records/${encodeURIComponent(record.id)}`, {
    method: 'PUT',
    body: { record: prepared, updatedAt },
  });
  return result?.refresh === true;
}

export async function pushDelete(id, deletedAt = Date.now(), apiFetch = api) {
  const result = await apiFetch(`/records/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    body: { deletedAt },
  });
  return result?.refresh === true;
}

export async function pushSetting(key, value, updatedAt = Date.now(), apiFetch = api) {
  const result = await apiFetch(`/settings/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: { value, updatedAt },
  });
  return result?.refresh === true;
}

// A log plus a shortcut is one confirmation. Both writes and draft retirement
// must commit together, or none should be visible on a retry.
export function commitEntry(account, row, { expected, draftId, profile } = {}) {
  return editJournal(account, async journal => {
    const [current, deleted] = await Promise.all([journal.record(row.id), journal.get(DELETED_META_KEY)]);
    if (!sameRecordVersion(current, expected) || deleted?.[row.id]) return null;
    const updatedAt = Math.max(Date.now(), recordTimestamp(current) + 1);
    const saved = stampMeal(current, { ...row, account, updatedAt });
    journal.save(saved);
    const setting = profile ? await storeSetting(journal, 'settings', profile) : null;
    if (draftId) await replaceDraft(journal, draftId, null);
    return { entry:saved, setting };
  });
}

export async function writeEntry(account, row, expected, draftId) {
  const result = await commitEntry(account, row, { expected, draftId });
  return result?.entry ?? null;
}

export function deleteEntry(account, expected) {
  return editJournal(account, async journal => {
    const [current, deleted] = await Promise.all([journal.record(expected.id), journal.get(DELETED_META_KEY)]);
    if (!sameRecordVersion(current, expected)) return null;
    const deletedAt = Math.max(Date.now(), recordTimestamp(current) + 1);
    journal.remove(current.id);
    journal.set(DELETED_META_KEY, { ...deleted, [current.id]: deletedAt });
    return deletedAt;
  });
}

export async function recordLocalSettingTime(account, key, updatedAt = Date.now()) {
  return editJournal(account, async journal => {
    const existing = await journal.get(SETTINGS_META_KEY);
    journal.set(SETTINGS_META_KEY, { ...existing, [key]: updatedAt });
    return updatedAt;
  });
}

async function storeSetting(journal, key, update) {
  const [meta, previous] = await Promise.all([journal.get(SETTINGS_META_KEY), journal.get(key)]);
  const updatedAt = Math.max(Date.now(), Number(meta?.[key] ?? 0) + 1);
  const proposed = typeof update === 'function' ? update(previous) : update;
  const value = key === 'settings' ? stampProfile(previous, proposed, updatedAt, meta?.[key])
    : key.startsWith('chat-') ? mergeChat(previous, proposed) : proposed;
  journal.set(key, value);
  journal.set(SETTINGS_META_KEY, { ...meta, [key]: updatedAt });
  return { value, updatedAt };
}

export function saveLocalSetting(account, key, update, draftId) {
  return editJournal(account, async journal => {
    const result = await storeSetting(journal, key, update);
    if (draftId) await replaceDraft(journal, draftId, null);
    return result;
  });
}

// Store an independent setting per recipe. Older devices may still send a
// whole profile. Merge the newer snapshot for each id, including deletions.
export function mergeRecipes(...lists) {
  const byId = new Map();
  for (const recipe of lists.flat()) {
    if (!recipe?.id) continue;
    const prior = byId.get(recipe.id);
    if (!prior || recipe.updatedAt > prior.updatedAt || (recipe.updatedAt === prior.updatedAt && recipe.deleted)) {
      byId.set(recipe.id, recipe);
    }
  }
  return [...byId.values()].sort((a,b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}

// The cloud copy may have been resized or dropped to fit the upload. Restore
// originals only if the version of the photo selection is unchanged.
function withDevicePhotos(row, local) {
  if (!local?.photos?.length && !local?.photo) return row;
  const samePictures = local.itemSync?.pictureId && local.itemSync.root === row.itemSync?.root &&
    local.itemSync.pictureId === row.itemSync.pictureId;
  if (!samePictures && (!local.revision || local.revision !== row.revision)) return row;
  return { ...row, ...(local.photos?.length && { photos:local.photos }), ...(local.photo && { photo:local.photo }) };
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
  const remoteDeletedMap = new Map((Array.isArray(remote.deleted) ? remote.deleted : []).map(d => [d.id, Number(d.deletedAt ?? 0)]));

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

    // A server tombstone is final. A local delete can still lose to a newer
    // accepted edit, matching the conditional DELETE on the server.
    if (remoteDel > 0 || (localDel > 0 && localDel >= maxLive)) {
      if (local) recordIdsToDelete.push(id);
      if (localDel > remoteDel) deletesToUpload.push({ id, deletedAt: localDel });
      // This merge commits before the network writes. Expiring an unsent
      // delete here would bring the old record back after a failed upload.
      if (localDel > remoteDel || now - maxDel < TOMBSTONE_TTL_MS) nextDeleted[id] = maxDel;
      continue;
    }

    const combined = local && remoteRec && mergeMeal(local, remoteRec);
    if (combined && combined !== local && combined !== remoteRec) {
      const normalized = withDevicePhotos({ ...combined, account }, local);
      mergedRecords.push(normalized);
      recordsToSave.push(normalized);
      recordsToUpload.push(normalized);
    } else if (local && (!remoteRec || (localTs > remoteTs && combined !== remoteRec))) {
      const normalized = { ...local, account, updatedAt: localTs || now };
      mergedRecords.push(normalized);
      recordsToUpload.push(normalized);
      if (!local.updatedAt) recordsToSave.push(normalized);
    } else if (remoteRec && (!local || remoteTs > localTs || local.revision !== remoteRec.revision)) {
      // An equal-time write cannot replace the server's accepted revision.
      // Adopt it here too, or the two devices will disagree on every sync.
      const normalized = withDevicePhotos({ ...remoteRec, account, updatedAt:remoteTs }, local);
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
  const hasLocalProfile = localSettings && typeof localSettings === 'object' && Object.keys(localSettings).length > 0;

  const localProfile = hasLocalProfile ? { value:localSettings, updatedAt:localProfileTs || (remoteProfile ? 0 : now) } : null;
  const merged = mergeSetting('settings', localProfile, remoteProfile);
  let mergedSettings = merged?.value ?? {};
  if (merged) {
    nextSettingsMeta.settings = merged.updatedAt;
    if (merged !== localProfile) settingsToSave.settings = merged;
    if (merged !== remoteProfile) settingsToUpload.push({ key:'settings', ...merged });
  }

  const storedRecipes = Object.entries(remoteSettings).filter(([key, entry]) => key.startsWith('recipe-') &&
    key === 'recipe-' + entry?.value?.id).map(([,entry]) => entry.value);
  const recipes = mergeRecipes(storedRecipes, remoteProfile?.value?.supplements, localSettings?.supplements);
  if (recipes.length) {
    mergedSettings = { ...mergedSettings, supplements: recipes };
    settingsToSave.settings = { value: mergedSettings, updatedAt: nextSettingsMeta.settings };
    for (const recipe of recipes) {
      const key = 'recipe-' + recipe.id;
      const stored = remoteSettings[key];
      if (recipe.updatedAt > (stored?.updatedAt ?? 0) ||
        (recipe.updatedAt === stored?.updatedAt && recipe.deleted && !stored?.value?.deleted)) {
        settingsToUpload.push({ key, value: recipe, updatedAt: recipe.updatedAt });
      }
    }
  }

  for (const [key, entry] of Object.entries(remoteSettings)) {
    if (!key.startsWith('chat-')) continue;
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

async function mergeLocalChats(journal, meta, remote, plan) {
  const keys = Object.keys(meta ?? {}).filter(key => key.startsWith('chat-'));
  await Promise.all(keys.map(async key => {
    const local = await journal.get(key);
    if (!Array.isArray(local?.turns)) return;
    const cloud = remote?.settings?.[key];
    const localTs = Number(meta[key]);
    const remoteTs = Number(cloud?.updatedAt ?? 0);
    const device = { value:local, updatedAt:localTs };
    const merged = mergeSetting(key, device, cloud && { ...cloud, updatedAt:remoteTs });
    if (merged !== device) plan.settingsToSave[key] = merged;
    if (!cloud || merged.updatedAt > remoteTs) plan.settingsToUpload.push({ key, ...merged });
    plan.nextSettingsMeta[key] = merged.updatedAt;
  }));
}

export async function syncAccount(account, { apiFetch = api, recheck = true } = {}) {
  // Read the latest device state *after* the network wait. Apply the merge and
  // its metadata together so an intervening edit or deletion cannot disappear.
  const remote = await apiFetch('/sync') ?? {};
  const plan = await editJournal(account, async journal => {
    const [localRecords, localDeleted, localSettings, localSettingsMeta] = await Promise.all([
      journal.records(), journal.get(DELETED_META_KEY), journal.get('settings'), journal.get(SETTINGS_META_KEY),
    ]);
    const merged = mergeSyncState({ account, localRecords, localDeleted, localSettings, localSettingsMeta, remote });
    await mergeLocalChats(journal, localSettingsMeta, remote, merged);
    merged.recordsToSave.forEach(journal.save);
    merged.recordIdsToDelete.forEach(journal.remove);
    for (const [key, item] of Object.entries(merged.settingsToSave)) journal.set(key, item.value);
    journal.set(DELETED_META_KEY, Object.keys(merged.nextDeleted).length ? merged.nextDeleted : null);
    journal.set(SETTINGS_META_KEY, Object.keys(merged.nextSettingsMeta).length ? merged.nextSettingsMeta : null);
    return merged;
  });
  const uploads = [
    ...plan.recordsToUpload.map(rec => pushRecord(rec, apiFetch)),
    ...plan.deletesToUpload.map(item => pushDelete(item.id, item.deletedAt, apiFetch)),
    ...plan.settingsToUpload.map(item => pushSetting(item.key, item.value, item.updatedAt, apiFetch)),
  ];
  const results = await Promise.all(uploads);
  if (results.some(result => result === true)) {
    if (!recheck) throw new Error('Sync changed during upload. Retry to get the latest journal.');
    return syncAccount(account, { apiFetch, recheck:false });
  }

  const [records, settings] = await Promise.all([recordsFor(account), getLocal(account, 'settings')]);
  return { records, settings: settings ?? {} };
}
