import React, { useState } from 'react';
import { Undo2 } from 'lucide-react';
import { useI18n } from './i18n.js';
import { sameRecordVersion } from './local.js';

// An undo is valid only for the entry that this exact tap created. An edit,
// removal or remote change retires it even if the name and amount match.
export function useLogReceipt(records, undo) {
  const { tr } = useI18n();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const setStatus = (message, entry) => setNotice(message ? { message, entry } : null);
  const saved = notice?.entry;
  const current = saved && records?.find(row => sameRecordVersion(row, saved));
  async function revert() {
    if (busy || !current) return;
    setBusy(true);
    try {
      await undo(current);
      setStatus(tr('Undone.', '已撤销。'));
    } catch (issue) { setStatus(issue.message); }
    finally { setBusy(false); }
  }
  const receipt = notice && (!saved || current) && <div className="row log-receipt" role="status">
    <span className="muted">{notice.message}</span>
    {current && undo && <button type="button" className="text" disabled={busy} onClick={revert}
      aria-label={tr('Undo ', '撤销 ') + current.name}><Undo2 size={16} />{tr('Undo', '撤销')}</button>}
  </div>;
  return { receipt, busy, setBusy, setStatus };
}
