import { useState } from 'react';

import { continueWithGoogle, supabase } from '../lib/supabase.js';
import { MOD } from '../lib/keys.js';
import { getTheme, setTheme } from '../lib/theme.js';
import { Panther } from './art.jsx';
import { useConfirm } from './Confirm.jsx';
import { IconAuto, IconCompose, IconInfo, IconMoon, IconSearch, IconShield, IconSignOut, IconSun, IconTrash } from './icons.jsx';
import PrivacySettings from './PrivacySettings.jsx';
import { useToast } from './Toast.jsx';

export function IconButton({ label, title, onClick, children, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title ?? label}
      aria-label={label}
      className={`grid size-8 shrink-0 place-items-center rounded-lg text-ink-2 transition hover:bg-fill-hover hover:text-ink ${className}`}
    >
      {children}
    </button>
  );
}

function groupByDay(sessions) {
  const today = new Date().setHours(0, 0, 0, 0);
  const day = 864e5;
  const groups = [['Today'], ['Yesterday'], ['Previous 7 days'], ['Older']].map(([label]) => [label, []]);
  for (const s of sessions) {
    const t = new Date(s.updated_at).getTime();
    const i = t >= today ? 0 : t >= today - day ? 1 : t >= today - 7 * day ? 2 : 3;
    groups[i][1].push(s);
  }
  return groups.filter(([, items]) => items.length);
}

const THEMES = {
  system: { next: 'light', label: 'Appearance: system', Icon: IconAuto },
  light: { next: 'dark', label: 'Appearance: light', Icon: IconSun },
  dark: { next: 'system', label: 'Appearance: dark', Icon: IconMoon },
};

function Account({ user }) {
  const [theme, setThemeState] = useState(getTheme);
  const [privacy, setPrivacy] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();
  const guest = user.is_anonymous;
  const meta = user.user_metadata ?? {};
  const name = guest ? 'Guest' : meta.full_name || meta.name || user.email;
  const { Icon, label, next } = THEMES[theme];

  const signOut = async () => {
    const ok =
      !guest ||
      (await confirm({
        title: 'Sign out of this guest session?',
        message: "Guest chats can't be recovered after signing out. Continue with Google first to keep them.",
        confirmLabel: 'Sign out',
        destructive: true,
      }));
    if (ok) supabase.auth.signOut();
  };

  return (
    <div className="space-y-2 border-t border-line p-3">
      {guest && (
        <button
          onClick={() => continueWithGoogle().catch((e) => toast(e.message))}
          className="w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-left transition hover:bg-fill"
        >
          <span className="block text-[13px] font-medium">Keep your chats</span>
          <span className="block text-[12px] text-ink-3">Continue with Google to save them and get more questions a day.</span>
        </button>
      )}
      <div className="flex items-center gap-2.5 pl-1">
        {meta.avatar_url ? (
          <img src={meta.avatar_url} alt="" referrerPolicy="no-referrer" className="size-7 rounded-full" />
        ) : (
          <span className="grid size-7 place-items-center rounded-full bg-fill-hover text-[12px] font-medium text-ink-2">
            {name[0]?.toUpperCase()}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{name}</span>
        <IconButton
          label={label}
          onClick={() => {
            setTheme(next);
            setThemeState(next);
          }}
        >
          <Icon />
        </IconButton>
        <a
          href="/how-it-works"
          target="_blank"
          rel="noreferrer"
          title="How it works"
          aria-label="How it works"
          className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          <IconInfo />
        </a>
        <IconButton label="Privacy" onClick={() => setPrivacy(true)}>
          <IconShield />
        </IconButton>
        <IconButton label="Sign out" onClick={signOut}>
          <IconSignOut />
        </IconButton>
      </div>
      {privacy && <PrivacySettings guest={guest} onClose={() => setPrivacy(false)} />}
    </div>
  );
}

export default function Sidebar({ sessions, activeId, onSelect, onNew, onDelete, user, open, onClose }) {
  const confirm = useConfirm();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const groups = q ? [['Results', sessions.filter((s) => s.title.toLowerCase().includes(q))]] : groupByDay(sessions);
  const askDelete = async (s) => {
    const ok = await confirm({
      title: 'Delete this chat?',
      message: `"${s.title}" will be permanently deleted.`,
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (ok) onDelete(s.id);
  };

  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/25 md:hidden" onClick={onClose} aria-hidden="true" />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[272px] flex-col border-r border-line bg-elev/90 backdrop-blur-xl transition-transform duration-300 ease-out md:static md:translate-x-0 md:bg-elev ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <header className="flex h-14 shrink-0 items-center justify-between pl-4 pr-3">
          <div className="flex items-center gap-2">
            <Panther className="size-[22px] text-accent" strokeWidth={1.8} />
            <span className="text-[15px] font-semibold tracking-[-0.01em]">GSU Advisor</span>
          </div>
          <IconButton label="New chat" title={`New chat (${MOD}K)`} onClick={onNew}>
            <IconCompose />
          </IconButton>
        </header>

        {sessions.length > 0 && (
          <div className="px-3 pb-2">
            <label className="flex h-8 items-center gap-2 rounded-lg bg-fill px-2.5 text-ink-3 transition focus-within:ring-2 focus-within:ring-accent/35 dark:bg-fill-hover/60">
              <IconSearch className="size-[15px] shrink-0" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
                placeholder="Search"
                aria-label="Search chats"
                className="w-full bg-transparent text-[16px] text-ink outline-none placeholder:text-ink-3 focus-visible:outline-none pointer-fine:text-[13.5px]"
              />
            </label>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto px-2 pb-4" aria-label="Chats">
          {groups.map(([label, items]) => (
            <section key={label} className="mt-4 first:mt-1">
              <h2 className="px-2.5 pb-1 text-[11px] font-medium text-ink-3">{label}</h2>
              <ul>
                {items.map((s) => (
                  <li key={s.id} className="group relative">
                    <button
                      onClick={() => onSelect(s.id)}
                      aria-current={s.id === activeId ? 'page' : undefined}
                      className={`block w-full truncate rounded-lg py-1.5 pl-2.5 pr-8 text-left text-[13.5px] transition ${
                        s.id === activeId ? 'bg-fill-hover text-ink' : 'text-ink-2 hover:bg-fill hover:text-ink'
                      }`}
                    >
                      {s.title}
                    </button>
                    <button
                      onClick={() => askDelete(s)}
                      aria-label={`Delete "${s.title}"`}
                      title="Delete"
                      className="absolute right-1 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-ink-3 opacity-0 transition hover:text-danger focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                    >
                      <IconTrash className="size-[15px]" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {!sessions.length && <p className="px-2.5 pt-2 text-[13px] text-ink-3">Your chats will show up here.</p>}
          {q && !groups[0][1].length && <p className="px-2.5 pt-1 text-[13px] text-ink-3">No chats match "{query.trim()}".</p>}
        </nav>

        <Account user={user} />
      </aside>
    </>
  );
}
