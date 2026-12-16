// The signed-in app. Loaded lazily (see App.jsx), so the sign-in screen doesn't download
// the chat, markdown and history code.
import { useEffect, useState } from 'react';

import { getUsage } from '../lib/api.js';
import { deleteSession, listSessions } from '../lib/history.js';
import { MOD, dialogOpen, focusComposer, isTyping } from '../lib/keys.js';
import Chat from './Chat.jsx';
import { ConfirmProvider } from './Confirm.jsx';
import { IconCompose, IconSidebar } from './icons.jsx';
import Sidebar, { IconButton } from './Sidebar.jsx';
import { ToastProvider, useToast } from './Toast.jsx';

function Workspace({ user }) {
  const [sessions, setSessions] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [fresh, setFresh] = useState(0); // bumped by "New chat": also clears a chat that has no session (unsaved)
  const [menuOpen, setMenuOpen] = useState(false);
  const [usage, setUsage] = useState(null);
  const toast = useToast();

  useEffect(() => {
    listSessions().then(setSessions, () => toast("Couldn't load your chats. Try refreshing."));
    getUsage().then(setUsage);
  }, [toast]);

  const open = (id) => {
    setActiveId(id);
    setMenuOpen(false);
  };

  const newChat = () => {
    open(null);
    setFresh((n) => n + 1);
    focusComposer();
  };

  // ⌘K / Ctrl+K: new chat.  /: jump to the composer.
  useEffect(() => {
    const onKey = (e) => {
      if (dialogOpen()) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setActiveId(null);
        setFresh((n) => n + 1);
        setMenuOpen(false);
        focusComposer();
      } else if (e.key === '/' && !e.metaKey && !e.ctrlKey && !isTyping(e.target)) {
        e.preventDefault();
        focusComposer();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const remove = async (id) => {
    try {
      await deleteSession(id);
    } catch {
      toast("Couldn't delete that chat. Please try again.");
      return;
    }
    setSessions((list) => list.filter((s) => s.id !== id));
    if (id === activeId) setActiveId(null);
  };

  const title = sessions.find((s) => s.id === activeId)?.title;

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar
        sessions={sessions}
        activeId={activeId}
        onSelect={open}
        onNew={newChat}
        onDelete={remove}
        user={user}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
      />
      <main className="flex min-w-0 flex-1 flex-col">
        {/* Title bar: the chat's name, like a window title. Mobile adds the menu and new-chat buttons. */}
        <header className="flex h-14 shrink-0 items-center gap-1 border-b border-line px-2 md:border-transparent md:px-6">
          <IconButton label="Chats" onClick={() => setMenuOpen(true)} className="md:hidden">
            <IconSidebar />
          </IconButton>
          <span className="min-w-0 flex-1 truncate text-center text-[14px] font-semibold md:text-ink-2">
            {title || <span className="md:hidden">GSU Advisor</span>}
          </span>
          <IconButton label="New chat" title={`New chat (${MOD}K)`} onClick={newChat} className="md:hidden">
            <IconCompose />
          </IconButton>
        </header>
        <Chat
          sessionId={activeId}
          resetKey={fresh}
          usage={usage}
          onUsage={(remaining) => setUsage((u) => u && { ...u, remaining })}
          onSessionCreated={(s) => {
            setSessions((list) => [s, ...list]);
            setActiveId(s.id);
          }}
          onTurnSaved={(id, updatedAt) =>
            setSessions((list) => {
              const s = list.find((x) => x.id === id);
              return s ? [{ ...s, updated_at: updatedAt }, ...list.filter((x) => x.id !== id)] : list;
            })
          }
        />
      </main>
    </div>
  );
}

export default function Shell({ user }) {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <Workspace user={user} />
      </ConfirmProvider>
    </ToastProvider>
  );
}
