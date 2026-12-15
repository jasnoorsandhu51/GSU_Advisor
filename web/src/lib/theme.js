// 'system' | 'light' | 'dark'. index.html applies the saved choice before first paint.
const media = window.matchMedia('(prefers-color-scheme: dark)');

export const getTheme = () => localStorage.getItem('theme') || 'system';

function apply(theme = getTheme()) {
  document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && media.matches));
}

export function setTheme(theme) {
  if (theme === 'system') localStorage.removeItem('theme');
  else localStorage.setItem('theme', theme);
  apply(theme);
}

media.addEventListener('change', () => apply());
