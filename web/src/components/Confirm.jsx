import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

// In-app replacement for window.confirm: `if (await confirm({...})) ...`.
// Built on <dialog>, so focus trapping, Esc and the backdrop come from the browser.
const ConfirmContext = createContext(async () => false);

export const useConfirm = () => useContext(ConfirmContext);

export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null); // {title, message, confirmLabel, destructive, resolve}
  const dialog = useRef(null);

  const confirm = useCallback((options) => new Promise((resolve) => setRequest({ ...options, resolve })), []);

  useEffect(() => {
    if (request && !dialog.current?.open) dialog.current?.showModal();
  }, [request]);

  const close = (ok) => {
    dialog.current?.close();
    request?.resolve(ok);
    setRequest(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && (
        <dialog
          ref={dialog}
          aria-labelledby="confirm-title"
          aria-describedby="confirm-message"
          onCancel={(e) => {
            e.preventDefault();
            close(false);
          }}
          onClick={(e) => e.target === dialog.current && close(false)}
          className="pop m-auto w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-line bg-bg p-0 text-ink shadow-[0_20px_60px_-15px_rgb(0_0_0/0.35)] dark:bg-fill"
        >
          <div className="px-5 pb-4 pt-5 text-center">
            <h2 id="confirm-title" className="text-[16px] font-semibold tracking-[-0.01em]">
              {request.title}
            </h2>
            {request.message && (
              <p id="confirm-message" className="mt-1.5 text-balance text-[13.5px] leading-snug text-ink-2">
                {request.message}
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 px-4 pb-4">
            <button
              autoFocus
              onClick={() => close(false)}
              className="h-10 rounded-xl bg-fill text-[14px] font-medium transition hover:bg-fill-hover dark:bg-fill-hover dark:hover:bg-[#434346]"
            >
              Cancel
            </button>
            <button
              onClick={() => close(true)}
              className={`h-10 rounded-xl text-[14px] font-medium text-white transition hover:opacity-90 ${
                request.destructive ? 'bg-danger dark:bg-[#d9363e]' : 'bg-accent'
              }`}
            >
              {request.confirmLabel || 'OK'}
            </button>
          </div>
        </dialog>
      )}
    </ConfirmContext.Provider>
  );
}
