// Compare the executing page with the deployed entry, even if the worker
// already changed while a standalone window was suspended.
export function pageVersion() {
  return document.querySelector('meta[name="journal-version"]')?.content;
}

function installedVersion(active) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => {
      channel.port1.close();
      reject(new Error('Worker did not report a version'));
    }, 2500);
    channel.port1.onmessage = event => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(event.data);
    };
    active.postMessage('journal-version', [channel.port2]);
  });
}

async function waitForActivation(registration) {
  const candidate = registration.installing || registration.waiting || registration.active;
  if (!candidate) throw new Error('Missing worker');
  await new Promise((resolve, reject) => {
    function finish(ok) {
      clearTimeout(timer);
      candidate.removeEventListener('statechange', inspect);
      if (ok) resolve();
      else reject(new Error('Update unavailable'));
    }
    function inspect() {
      if (candidate.state === 'activated') finish(true);
      if (candidate.state === 'redundant') finish(false);
    }
    const timer = setTimeout(() => finish(false), 30000);
    candidate.addEventListener('statechange', inspect);
    inspect();
  });
  return installedVersion(candidate);
}

export async function checkRelease(current, registration) {
  const response = await fetch('/version.json', { cache:'no-store', signal:AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('Cannot check version');
  const { version } = await response.json();
  if (!/^[a-f0-9]{16}$/.test(version)) throw new Error('Invalid version');
  if (version === current) return null;
  const reg = await registration;
  if (reg) {
    await reg.update();
    if (await waitForActivation(reg) !== version) throw new Error('Update not ready');
  }
  return version;
}

export function canSwitch({ pages, askDrafts, localReady, syncState, offline }) {
  return localReady && !offline && !pages.length && !Object.keys(askDrafts).length &&
    syncState !== 'syncing';
}
