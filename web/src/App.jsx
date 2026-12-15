import { useEffect, useState } from 'react';

import Chat from './components/Chat.jsx';
import { IconCompose, IconSidebar } from './components/icons.jsx';
import Sidebar, { IconButton } from './components/Sidebar.jsx';
import SignIn from './components/SignIn.jsx';
import { getUsage } from './lib/api.js';
import { deleteSession, listSessions } from './lib/history.js';
import { supabase, takeRedirectError } from './lib/supabase.js';

const redirectError = takeRedirectError();

function Shell({ user }) {
  const [sessions, setSessions] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [usage, setUsage] = useState(null);

  useEffect(() => {
    listSessions().then(setSessions, (err) => console.error('loading chats failed:', err.message));
    getUsage().then(setUsage);
  }, []);

  const open = (id) => {
    setActiveId(id);
    setMenuOpen(false);
  };

  const remove = async (id) => {
    await deleteSession(id).catch((err) => console.error('delete failed:', err.message));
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
        onNew={() => open(null)}
        onDelete={remove}
        user={user}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
      />
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-1 border-b border-line px-2 md:hidden">
          <IconButton label="Chats" onClick={() => setMenuOpen(true)}>
            <IconSidebar />
          </IconButton>
          <span className="min-w-0 flex-1 truncate text-center text-[15px] font-semibold">{title || 'GSU Advisor'}</span>
          <IconButton label="New chat" onClick={() => open(null)}>
            <IconCompose />
          </IconButton>
        </header>
        <Chat
          sessionId={activeId}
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

export default function App() {
  const [session, setSession] = useState(undefined); // undefined while Supabase restores the session

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) return null;
  if (!session) return <SignIn error={redirectError} />;
  // Keyed by user: signing in as someone else (or a guest linking Google) starts fresh.
  return <Shell key={`${session.user.id}:${session.user.is_anonymous}`} user={session.user} />;
}
