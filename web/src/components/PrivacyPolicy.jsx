// /privacy: the privacy policy. Public (no sign-in), linked from the sign-in screen and Privacy settings,
// and the URL to give Google's OAuth consent screen. Keep it in step with what the code actually does.
import { Panther } from './art.jsx';

const UPDATED = 'December 15, 2026';
const REPO = 'https://github.com/jasnoorsandhu51/GSU_Advisor';

const A = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-accent underline-offset-2 hover:underline">
    {children}
  </a>
);

function Section({ title, children }) {
  return (
    <section className="mt-10">
      <h2 className="text-[19px] font-semibold tracking-[-0.015em]">{title}</h2>
      <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-ink-2 [&_li]:mt-2 [&_strong]:font-medium [&_strong]:text-ink [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:marker:text-ink-3">
        {children}
      </div>
    </section>
  );
}

export default function PrivacyPolicy() {
  return (
    <main className="mx-auto max-w-2xl px-6 pb-20 pt-10 sm:pt-14">
      <a href="/" className="inline-flex items-center gap-2.5">
        <Panther className="size-7 text-accent" strokeWidth={1.7} />
        <span className="text-[16px] font-semibold tracking-[-0.01em] text-ink">GSU Advisor</span>
      </a>

      <h1 className="mt-12 text-[34px] font-semibold leading-tight tracking-[-0.03em]">Privacy</h1>
      <p className="mt-2 text-[14px] text-ink-3">Last updated {UPDATED}</p>
      <p className="mt-6 text-[15px] leading-relaxed text-ink-2">
        GSU Advisor is an unofficial student project. It is not affiliated with or endorsed by Georgia State University. This page
        says what the app keeps, who else handles it, and how to delete it. There are no ads, analytics or trackers, and your data is
        never sold.
      </p>

      <Section title="What is saved">
        <ul>
          <li>
            <strong>Your account.</strong> With Google sign-in: your name, email address and profile picture, as Google provides
            them. As a guest: a random ID and nothing else.
          </li>
          <li>
            <strong>Your chats.</strong> Your questions, Martin's answers, the pages they cite and any thumbs up or down, so you can
            see your history. The developer may read answers marked "not helpful", with the question before them, to improve the
            assistant.
          </li>
          <li>
            <strong>Transcript checks.</strong> The checklist result: which degree requirements you've met, credit hours, GPA and
            the course codes on your transcript that earned (or are earning) credit, each marked done or in progress, plus a flag
            on any you passed below a C, since most prerequisites need a C. Not your PDF, name, student ID or letter grades. You
            can turn saving off in Privacy settings; a check and the rest of its chat then aren't saved at all.
          </li>
          <li>
            <strong>Usage counts.</strong> How many questions and voice clips you used each day, for the daily limits.
          </li>
        </ul>
      </Section>

      <Section title="What is never saved">
        <ul>
          <li>
            <strong>Your transcript PDF.</strong> It is read in memory to build the checklist and dropped when the request ends.
            The AI model never sees it: it gets only requirement status, missing courses, credit hours and GPA, and, when you
            ask for class suggestions, the courses the app worked out for you (which can name courses you're taking now).
          </li>
          <li>
            <strong>Your voice.</strong> A recording is sent to Groq to turn it into text, then dropped. The app doesn't keep audio,
            and Martin doesn't speak answers aloud.
          </li>
        </ul>
      </Section>

      <Section title="Services that handle your data">
        <ul>
          <li>
            <strong>Supabase</strong> stores accounts, chats and usage counts. Each account can read only its own rows.
          </li>
          <li>
            <strong>Groq</strong> runs the AI model. It receives your question, the recent conversation, excerpts from GSU pages
            and, for follow-ups on a transcript check or class suggestions, the facts described above. It also transcribes voice
            clips. Groq says it
            doesn't keep API requests by default, but may log them for up to 30 days to troubleshoot errors or investigate abuse (
            <A href="https://console.groq.com/docs/your-data">Groq: your data</A>).
          </li>
          <li>
            <strong>Pinecone</strong> receives the text of your question to search the index of GSU pages.
          </li>
          <li>
            <strong>GSU&apos;s public class search</strong> is asked for the current seat count of the sections in a schedule Martin
            builds. Only the term and the section numbers (CRNs) are sent, nothing about you. Schedules are built without the AI model.
          </li>
          <li>
            <strong>Vercel</strong> hosts the app and keeps standard request logs.
          </li>
          <li>
            <strong>Cloudflare Turnstile</strong> checks that a guest sign-in isn't a bot.
          </li>
          <li>
            <strong>Google</strong> handles sign-in if you choose it. The app asks only for your basic profile and email.
          </li>
        </ul>
      </Section>

      <Section title="Deleting your data">
        <ul>
          <li>Delete a single chat from the sidebar.</li>
          <li>
            <strong>Delete all my data</strong> (Privacy settings, the shield at the bottom of the sidebar) permanently removes
            your account, chats, transcript checks, ratings and usage counts right away.
          </li>
          <li>
            Guest accounts are deleted automatically once they are 30 days old and unused for 30 days. Signing out of a guest
            session doesn't delete it, so use Delete all my data first if you want it gone now.
          </li>
          <li>
            To remove the app's access to your Google account as well, go to{' '}
            <A href="https://myaccount.google.com/connections">Google Account &gt; Third-party connections</A>.
          </li>
        </ul>
      </Section>

      <Section title="Questions">
        <p>
          Open an issue on <A href={`${REPO}/issues`}>GitHub</A>. Issues are public, so don't include personal details.
        </p>
      </Section>
    </main>
  );
}
