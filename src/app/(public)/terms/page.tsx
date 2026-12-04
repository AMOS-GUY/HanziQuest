import type { Metadata } from "next";
import Link from "next/link";
import { DraftNotice } from "@/components/brand/site-footer";
import { LEGAL_VERSION } from "@/features/legal/version";
import { MINIMUM_AGE } from "@/features/legal/age";
import { OPERATOR } from "@/features/legal/operator";

export const metadata: Metadata = { title: "Beta terms" };

export default function TermsPage() {
  return (
    <article>
      <h1>Beta terms: private pilot</h1>
      <p className="text-muted-foreground text-sm">Version {LEGAL_VERSION}</p>
      <DraftNotice />

      <h2>1. What the pilot is</h2>
      <ul>
        <li>
          HanziQuest is being tested in a <strong>private pilot</strong> of at most{" "}
          <strong>two invited testers</strong>, on a staging (test) service. It isn&apos;t a public
          service.
        </li>
        <li>It&apos;s free, and no payments are taken.</li>
        <li>Features may change, break or be removed.</li>
        <li>The service may be slow to start after it has been idle.</li>
        <li>Data may need to be reset. We will tell you first where we can.</li>
      </ul>

      <h2>2. Who can take part</h2>
      <ul>
        <li>You need a single-use invite code from the operator.</li>
        <li>
          You must be <strong>at least {MINIMUM_AGE}</strong>, and you confirm it when you register.
        </li>
        <li>Testers have learner access only.</li>
      </ul>

      <h2>3. Learning content</h2>
      <p>
        The HSK 1 starter content is marked &ldquo;Provisional&rdquo;: its glosses and pinyin
        haven&apos;t yet been checked by a qualified teacher. It isn&apos;t official HSK material
        and isn&apos;t affiliated with any examination body.
      </p>

      <h2>4. Handwriting feedback</h2>
      <ul>
        <li>
          The handwriting checker compares your writing with the characters taught in the course. It
          isn&apos;t general handwriting recognition.
        </li>
        <li>Its accuracy with real handwriting hasn&apos;t been measured.</li>
        <li>
          Treat its feedback as guidance, not as an authoritative judgement or an exam result.
        </li>
        <li>
          If a result looks wrong, use &ldquo;Grading looks wrong?&rdquo;. A review doesn&apos;t
          change your result or progress.
        </li>
        <li>
          This pilot includes <strong>no handwriting research</strong>: your writing is used only
          for learning (see the <Link href="/privacy">privacy notice</Link>).
        </li>
      </ul>

      <h2>5. Your account</h2>
      <ul>
        <li>Keep your password private. You are responsible for activity on your account.</li>
        <li>One account per person. Don&apos;t create accounts automatically.</li>
        <li>You can delete your account at any time in Profile.</li>
        <li>All pilot accounts are deleted within 30 days after the pilot ends.</li>
      </ul>

      <h2>6. Acceptable use</h2>
      <ul>
        <li>
          Don&apos;t try to break, overload or gain unauthorised access to HanziQuest or other
          people&apos;s accounts.
        </li>
        <li>Don&apos;t manipulate XP or progress.</li>
        <li>
          Don&apos;t submit unlawful or abusive content, or other people&apos;s personal details, in
          feedback or notes.
        </li>
      </ul>
      <p>We may suspend accounts that do, and we record such actions.</p>

      <h2>7. Feedback</h2>
      <p>
        Thank you for testing! You agree that we may use the feedback you send to improve
        HanziQuest, without obligation to you. Feedback is deleted after 90 days.
      </p>

      <h2>8. No warranty</h2>
      <p>
        The pilot is provided &ldquo;as is&rdquo; without warranties of any kind, to the extent the
        law allows. [Limitation of liability wording appropriate to the operator&apos;s
        jurisdiction.]
      </p>

      <h2>9. Changes and ending the pilot</h2>
      <ul>
        <li>
          We may change these terms. If a change is material, we will ask you to accept the new
          version.
        </li>
        <li>We may end the pilot at any time.</li>
        <li>
          If HanziQuest later introduces paid plans, they will come with separate terms that you
          choose whether to accept.
        </li>
      </ul>

      <h2>10. Contact and law</h2>
      <ul>
        <li>
          <strong>Operator:</strong> {OPERATOR.name}.
        </li>
        <li>
          <strong>Contact:</strong>{" "}
          <a href={`mailto:${OPERATOR.contactEmail}`}>{OPERATOR.contactEmail}</a>.
        </li>
        <li>
          <strong>Governing law:</strong> [jurisdiction].
        </li>
      </ul>
    </article>
  );
}
