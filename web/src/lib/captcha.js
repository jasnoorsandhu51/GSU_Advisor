// Cloudflare Turnstile for guest sign-in: without it, signing out and back in as a new guest
// resets the daily limit. Supabase verifies the token (Auth -> Attack Protection -> CAPTCHA).
// With no VITE_TURNSTILE_SITE_KEY (local dev), guests sign in without a check.
const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY;

let script;
function loadScript() {
  script ??= new Promise((resolve, reject) => {
    window.onTurnstileLoad = resolve;
    const el = document.createElement('script');
    el.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstileLoad';
    el.async = true;
    el.onerror = () => {
      script = null;
      el.remove();
      reject(new Error("Couldn't load the bot check. Check your connection and try again."));
    };
    document.head.appendChild(el);
  });
  return script;
}

export const preloadCaptcha = () => SITE_KEY && loadScript().catch(() => {});

// One-time token. The widget stays invisible unless Cloudflare wants a click, then shows in `container`.
export async function captchaToken(container) {
  if (!SITE_KEY) return undefined;
  await loadScript();
  return new Promise((resolve, reject) => {
    // Cloudflare passes an error code; the common setup mistakes get a specific message.
    const fail = (message) => (code) => {
      window.turnstile.remove(id);
      const c = String(code ?? '');
      if (c.startsWith('1102')) message = `This site (${location.hostname}) isn't on the Turnstile widget's hostname list.`;
      else if (c.startsWith('1101')) message = 'The Turnstile site key is invalid. Check VITE_TURNSTILE_SITE_KEY.';
      reject(new Error(c ? `${message} (code ${c})` : message));
    };
    const id = window.turnstile.render(container, {
      sitekey: SITE_KEY,
      appearance: 'interaction-only',
      theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
      callback: (token) => {
        resolve(token);
        setTimeout(() => window.turnstile.remove(id));
      },
      'error-callback': fail('The bot check failed. Please try again.'),
      'expired-callback': fail('The bot check expired. Please try again.'),
      'timeout-callback': fail('The bot check timed out. Please try again.'),
    });
  });
}
