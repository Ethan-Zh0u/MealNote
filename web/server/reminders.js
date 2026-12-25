import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export function reminders(path, send, wait = 20 * 60_000, shouldSend) {
  const jobs = new Map();
  const timers = new Map();
  const validJob = job => job && typeof job === 'object' &&
    Number.isFinite(job.due) && Number.isFinite(job.expires) && job.expires >= job.due &&
    job.subscription && typeof job.subscription === 'object' &&
    job.payload && typeof job.payload === 'object';
  if (path) {
    mkdirSync(dirname(path), { recursive: true });
    try {
      const stored = JSON.parse(readFileSync(path, 'utf8'));
      if (Array.isArray(stored)) {
        for (const pair of stored) {
          if (Array.isArray(pair) && typeof pair[0] === 'string' && validJob(pair[1])) jobs.set(pair[0], pair[1]);
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Could not restore the reminder queue.');
    }
  }
  function write() {
    if (!path) return;
    const tmp = path + '.tmp';
    writeFileSync(tmp, JSON.stringify([...jobs]), { mode: 0o600 });
    renameSync(tmp, path);
  }
  function update(key, job) {
    const before = jobs.get(key);
    if (job) jobs.set(key, job);
    else jobs.delete(key);
    try { write(); }
    catch (error) {
      if (before) jobs.set(key, before);
      else jobs.delete(key);
      throw error;
    }
    clearTimeout(timers.get(key));
    timers.delete(key);
    if (job) start(key, job);
  }
  function start(key, job, time = job.due) {
    if (!send) return;
    timers.set(key, setTimeout(async () => {
      if (jobs.get(key) !== job) return;
      try {
        if (Date.now() <= job.expires && (!shouldSend || await shouldSend(key)) && jobs.get(key) === job) {
          await send(job.subscription, job.payload);
        }
        if (jobs.get(key) === job) update(key, null);
      } catch (error) {
        if (jobs.get(key) !== job) return;
        const retry = Date.now() + 60_000;
        try {
          const terminal = error.statusCode && error.statusCode !== 429 && error.statusCode < 500;
          update(key, terminal || retry >= job.expires ? null : { ...job, due: retry });
        } catch {
          console.warn('Could not update the reminder queue.');
          start(key, job, retry);
        }
      }
    }, Math.max(0, time - Date.now())).unref());
  }

  for (const [key, job] of jobs) start(key, job);
  return {
    schedule(key, subscription, payload) {
      if (jobs.size >= 1000 && !jobs.has(key)) throw Object.assign(new Error('queue full'), { status: 429 });
      const due = Date.now() + wait;
      update(key, { due, expires: due + 10 * 60_000, subscription, payload });
      return due;
    },
    cancel(key) {
      if (jobs.has(key)) update(key, null);
    },
    close() {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
}
