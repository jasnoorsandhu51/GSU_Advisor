import { createContext, useCallback, useContext, useRef, useState } from 'react';

// Small notices at the top of the screen: `toast("Couldn't save this chat.")`.
// Errors that used to go only to the console show up here instead.
const ToastContext = createContext(() => {});

export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);

  const toast = useCallback((message, { tone = 'error', ms = 5000 } = {}) => {
    const id = (nextId.current += 1);
    setToasts((list) => [...list.slice(-2), { id, message, tone }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), ms);
  }, []);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-3 z-50 flex flex-col items-center gap-2 px-4"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="drop pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-full border border-line bg-bg/90 py-2 pl-3.5 pr-4 text-[13.5px] shadow-[0_8px_30px_-10px_rgb(0_0_0/0.3)] backdrop-blur-xl dark:bg-fill/90"
          >
            <span className={`size-2 shrink-0 rounded-full ${t.tone === 'error' ? 'bg-danger' : 'bg-accent'}`} />
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
