import { useEffect, useRef, useState } from 'react';

import { savesTranscripts, setSavesTranscripts } from '../lib/prefs.js';
import { deleteAccount } from '../lib/supabase.js';
import { useConfirm } from './Confirm.jsx';
import { useToast } from './Toast.jsx';

// Privacy settings: transcript saving, the policy, and "delete all my data". Rendered only while open.
export default function PrivacySettings({ guest, onClose }) {
  const dialog = useRef(null);
  const [save, setSave] = useState(savesTranscripts);
  const [deleting, setDeleting] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const toggle = () => {
    setSavesTranscripts(!save);
    setSave(!save);
  };

  const remove = async () => {
    const ok = await confirm({
      title: 'Delete all your data?',
      message: guest
        ? 'Your guest account, chats and transcript checks are permanently deleted, and you are signed out.'
        : 'Your account, chats and transcript checks are permanently deleted, and you are signed out. You can sign in again later as a new user.',
      confirmLabel: 'Delete everything',
      destructive: true,
    });
    if (!ok) return;
    setDeleting(true);
    try {
      await deleteAccount(); // signs out: the app goes back to the sign-in screen
    } catch {
      setDeleting(false);
      toast("Couldn't delete your data. Please try again.");
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="privacy-title"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
      className="pop m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-line bg-bg p-0 text-ink shadow-[0_20px_60px_-15px_rgb(0_0_0/0.35)] dark:bg-fill"
    >
      <div className="flex items-center justify-between px-5 pb-1 pt-5">
        <h2 id="privacy-title" className="text-[16px] font-semibold tracking-[-0.01em]">
          Privacy
        </h2>
        <a href="/privacy" target="_blank" rel="noreferrer" className="text-[13px] text-accent underline-offset-2 hover:underline">
          Privacy policy
        </a>
      </div>

      <div className="divide-y divide-line px-5">
        <label className="flex cursor-pointer items-start gap-4 py-4">
          <span className="flex-1">
            <span className="block text-[14px] font-medium">Save transcript checks</span>
            <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-2">
              Keeps the checklist and summary in your history. When off, a check and the rest of its chat show up once and
              aren't saved. Your PDF is never stored either way.
            </span>
          </span>
          <input type="checkbox" checked={save} onChange={toggle} className="peer sr-only" />
          <span
            aria-hidden="true"
            className={`relative mt-0.5 h-[22px] w-[38px] shrink-0 rounded-full transition peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent ${
              save ? 'bg-accent' : 'bg-fill-hover'
            }`}
          >
            <span
              className={`absolute top-[2px] size-[18px] rounded-full bg-white shadow-sm transition-[left] ${save ? 'left-[18px]' : 'left-[2px]'}`}
            />
          </span>
        </label>

        <div className="flex items-start gap-4 py-4">
          <span className="flex-1">
            <span className="block text-[14px] font-medium">Delete all my data</span>
            <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-2">
              Your account, every chat and transcript check, your ratings and usage counts. This can't be undone.
            </span>
          </span>
          <button
            onClick={remove}
            disabled={deleting}
            className="h-8 shrink-0 rounded-lg bg-danger/10 px-3 text-[13px] font-medium text-danger transition hover:bg-danger/15 disabled:opacity-60"
          >
            {deleting ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>

      <div className="px-4 pb-4 pt-1">
        <button
          autoFocus
          onClick={() => dialog.current.close()}
          className="h-10 w-full rounded-xl bg-fill text-[14px] font-medium transition hover:bg-fill-hover dark:bg-fill-hover dark:hover:bg-[#434346]"
        >
          Done
        </button>
      </div>
    </dialog>
  );
}
