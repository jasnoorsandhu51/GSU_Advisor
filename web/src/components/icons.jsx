// Small stroke icons, drawn to sit with SF-style text (1.6 stroke on a 20 grid).
const Icon = ({ children, className = 'size-[18px]' }) => (
  <svg
    viewBox="0 0 20 20"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const IconCompose = (p) => (
  <Icon {...p}>
    <path d="M9 3.5H5.5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V11" />
    <path d="M14.6 2.9a1.5 1.5 0 0 1 2.1 2.1L10 11.7l-2.8.7.7-2.8 6.7-6.7Z" />
  </Icon>
);

export const IconCalendar = (p) => (
  <Icon {...p}>
    <rect x="3" y="4.5" width="14" height="12.5" rx="2.5" />
    <path d="M3 8.5h14M7 2.75v3.5M13 2.75v3.5" />
  </Icon>
);

export const IconBook = (p) => (
  <Icon {...p}>
    <path d="M10 5.5C8.5 4.3 6.4 3.75 3.5 3.75v11.5c2.9 0 5 .55 6.5 1.75 1.5-1.2 3.6-1.75 6.5-1.75V3.75c-2.9 0-5 .55-6.5 1.75Zm0 0v11.5" />
  </Icon>
);

export const IconCap = (p) => (
  <Icon {...p}>
    <path d="M10 4 2.5 7.75 10 11.5l7.5-3.75L10 4Z" />
    <path d="M5.5 9.3V13c0 1.1 2 2.5 4.5 2.5s4.5-1.4 4.5-2.5V9.3M17.5 7.75v4.5" />
  </Icon>
);

export const IconAid = (p) => (
  <Icon {...p}>
    <circle cx="10" cy="10" r="7" />
    <path d="M12.2 7.6c-.4-.8-1.2-1.2-2.2-1.2-1.3 0-2.2.7-2.2 1.7 0 2.3 4.6 1.2 4.6 3.6 0 1-1 1.8-2.4 1.8-1.1 0-2-.5-2.4-1.3M10 5.2v1.2m0 7.2v1.2" />
  </Icon>
);

export const IconLink = (p) => (
  <Icon {...p}>
    <path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.9.9M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.9-.9" />
  </Icon>
);

export const IconUser = (p) => (
  <Icon {...p}>
    <circle cx="10" cy="7" r="3" />
    <path d="M4 16.5c.8-2.6 3.2-4 6-4s5.2 1.4 6 4" />
  </Icon>
);

export const IconSearch = (p) => (
  <Icon {...p}>
    <circle cx="8.75" cy="8.75" r="5.25" />
    <path d="m12.6 12.6 4 4" />
  </Icon>
);

export const IconThumbUp = (p) => (
  <Icon {...p}>
    <path d="M6.5 9.25v7.25H4.25a1 1 0 0 1-1-1v-5.25a1 1 0 0 1 1-1H6.5Zm0 0 2.9-5.4a1.55 1.55 0 0 1 2.9.95L11.75 8h3.7a1.6 1.6 0 0 1 1.57 1.9l-1.05 5.3a1.6 1.6 0 0 1-1.57 1.3H6.5" />
  </Icon>
);

export const IconThumbDown = ({ className = 'size-[18px]' }) => (
  <IconThumbUp className={`${className} rotate-180`} />
);

export const IconArrowUp = (p) => (
  <Icon {...p}>
    <path d="M10 16V4M5 9l5-5 5 5" />
  </Icon>
);

export const IconStop = ({ className = 'size-[18px]' }) => (
  <svg viewBox="0 0 20 20" className={className} aria-hidden="true">
    <rect x="6" y="6" width="8" height="8" rx="1.5" fill="currentColor" />
  </svg>
);

export const IconTrash = (p) => (
  <Icon {...p}>
    <path d="M4 6h12M8 6V4.5h4V6M5.5 6l.7 9.6a1.5 1.5 0 0 0 1.5 1.4h4.6a1.5 1.5 0 0 0 1.5-1.4L14.5 6" />
  </Icon>
);

export const IconSidebar = (p) => (
  <Icon {...p}>
    <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" />
    <path d="M7.5 3.5v13" />
  </Icon>
);

export const IconCopy = (p) => (
  <Icon {...p}>
    <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
    <path d="M13 7V5.5a2 2 0 0 0-2-2H5.5a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7" />
  </Icon>
);

export const IconCheck = (p) => (
  <Icon {...p}>
    <path d="M4.5 10.5l3.5 3.5 7.5-8" />
  </Icon>
);

export const IconRetry = (p) => (
  <Icon {...p}>
    <path d="M3.5 10a6.5 6.5 0 1 0 2-4.7M3.5 3.5v3.5H7" />
  </Icon>
);

export const IconSun = (p) => (
  <Icon {...p}>
    <circle cx="10" cy="10" r="3.2" />
    <path d="M10 2.5v1.5M10 16v1.5M2.5 10H4M16 10h1.5M4.7 4.7l1 1M14.3 14.3l1 1M4.7 15.3l1-1M14.3 5.7l1-1" />
  </Icon>
);

export const IconMoon = (p) => (
  <Icon {...p}>
    <path d="M16 12.2A6.5 6.5 0 0 1 7.8 4a6.5 6.5 0 1 0 8.2 8.2Z" />
  </Icon>
);

export const IconAuto = (p) => (
  <Icon {...p}>
    <circle cx="10" cy="10" r="6.5" />
    <path d="M10 3.5a6.5 6.5 0 0 1 0 13Z" fill="currentColor" stroke="none" />
  </Icon>
);

export const IconSignOut = (p) => (
  <Icon {...p}>
    <path d="M8 3.5H5.5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2H8M12.5 6.5 16 10l-3.5 3.5M16 10H7.5" />
  </Icon>
);

export const IconGoogle = ({ className = 'size-[18px]' }) => (
  <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.5Z" />
    <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7Z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44Z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.5Z" />
  </svg>
);

export const IconPaperclip = (p) => (
  <Icon {...p}>
    <path d="M15.5 9.5l-5.6 5.6a3.5 3.5 0 0 1-5-5l6-6a2.3 2.3 0 0 1 3.3 3.3l-6 6a1.1 1.1 0 0 1-1.6-1.6l5.5-5.5" />
  </Icon>
);

export const IconMic = (p) => (
  <Icon {...p}>
    <rect x="7.5" y="2.75" width="5" height="9" rx="2.5" />
    <path d="M4.75 9.5a5.25 5.25 0 0 0 10.5 0M10 14.75v2.5" />
  </Icon>
);

export const IconShield = (p) => (
  <Icon {...p}>
    <path d="M10 2.75 4.25 5v4.5c0 3.6 2.4 6.4 5.75 7.75 3.35-1.35 5.75-4.15 5.75-7.75V5L10 2.75Z" />
    <path d="m7.5 10 1.75 1.75L12.75 8.25" />
  </Icon>
);

export const IconInfo = (p) => (
  <Icon {...p}>
    <circle cx="10" cy="10" r="7.25" />
    <path d="M10 9v4.5M10 6.6v.1" />
  </Icon>
);

export const IconDoc = (p) => (
  <Icon {...p}>
    <path d="M11.5 2.75H6a2 2 0 0 0-2 2v10.5a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7.25l-4.5-4.5Z" />
    <path d="M11.5 2.75v4.5H16M7.5 11h5M7.5 14h3.5" />
  </Icon>
);
