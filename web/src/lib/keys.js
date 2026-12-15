// Keyboard shortcut helpers: ⌘K new chat, / focus the composer, Esc stop an answer.
export const MOD = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl+';

export const focusComposer = () => requestAnimationFrame(() => document.getElementById('composer')?.focus());

export const isTyping = (el) => el?.closest?.('input, textarea, [contenteditable="true"]');

// A confirm dialog owns the keyboard while it is open (its own Esc closes it).
export const dialogOpen = () => Boolean(document.querySelector('dialog[open]'));
