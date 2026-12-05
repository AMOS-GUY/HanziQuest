import type { Metadata } from "next";
import Link from "next/link";
import { DraftNotice } from "@/components/brand/site-footer";
import { LEGAL_VERSION } from "@/features/legal/version";
import { MINIMUM_AGE } from "@/features/legal/age";
import { OPERATOR } from "@/features/legal/operator";

export const metadata: Metadata = { title: "Privacy notice" };

export default function PrivacyPage() {
  return (
    <article>
      <h1>Privacy notice</h1>
      <p className="text-muted-foreground text-sm">Version {LEGAL_VERSION}</p>
      <DraftNotice />

      <p>
        This notice explains what HanziQuest stores about you during its private test pilot, why,
        where, for how long, and what you can do about it.
      </p>
      <ul>
        <li>
          <strong>Operator:</strong> {OPERATOR.name}.
        </li>
        <li>
          <strong>Privacy and security contact:</strong>{" "}
          <a href={`mailto:${OPERATOR.contactEmail}`}>{OPERATOR.contactEmail}</a>.
        </li>
      </ul>

      <h2>The pilot</h2>
      <ul>
        <li>
          HanziQuest runs on a <strong>staging</strong> (test) service for a private pilot of at
          most <strong>two invited testers</strong>.
        </li>
        <li>
          Registration needs a single-use invite code. It isn&apos;t open to the public, and testers
          have learner access only.
        </li>
        <li>
          You must be <strong>at least {MINIMUM_AGE}</strong>, and you confirm this when you
          register.
        </li>
        <li>No payments are taken, and we don&apos;t ask for sensitive personal information.</li>
      </ul>

      <h2>What we store and why</h2>
      <table>
        <thead>
          <tr>
            <th>Data</th>
            <th>Why</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              Email address, display name and password. The password is stored only as a one-way
              bcrypt hash. Also: when you last signed in, and the invite code you used.
            </td>
            <td>To create and secure your account and limit sign-up to invited testers.</td>
          </tr>
          <tr>
            <td>
              Your confirmation that you are at least {MINIMUM_AGE}, and when you gave it. Your
              acceptance of these documents, with their version and time.
            </td>
            <td>To apply the age requirement and record what you agreed to.</td>
          </tr>
          <tr>
            <td>
              <p>Onboarding answers and settings:</p>
              <ul>
                <li>experience, goals and self-reported HSK level;</li>
                <li>
                  any note you type about where you are in your studies (please don&apos;t put
                  personal details in it);
                </li>
                <li>daily goal and time zone;</li>
                <li>language and notification preferences.</li>
              </ul>
            </td>
            <td>To suggest where to start and to count days and streaks in your time zone.</td>
          </tr>
          <tr>
            <td>
              <p>Practice history:</p>
              <ul>
                <li>the strokes you draw (positions and timing);</li>
                <li>the grading result and score;</li>
                <li>hints used and time taken;</li>
                <li>XP, mastery, review schedule, streaks and lessons completed.</li>
              </ul>
            </td>
            <td>To grade your writing, track your progress and schedule reviews.</td>
          </tr>
          <tr>
            <td>
              <p>Offline use:</p>
              <ul>
                <li>
                  a random device ID, your browser&apos;s user agent and when the device was last
                  seen;
                </li>
                <li>the practice your device sends when it syncs (a copy of those attempts);</li>
                <li>which lessons you downloaded and when.</li>
              </ul>
            </td>
            <td>
              To sync offline practice without duplicates, and to check when offline practice
              happened.
            </td>
          </tr>
          <tr>
            <td>
              Grading reviews you ask for (&ldquo;Grading looks wrong?&rdquo;): the reason you
              chose, and the reviewer&apos;s outcome.
            </td>
            <td>
              So a reviewer can look at that one piece of writing. A review never changes your
              result or progress.
            </td>
          </tr>
          <tr>
            <td>
              Feedback and bug reports you send, with the page you were on, the app version, your
              browser&apos;s user agent, and whether you agreed to be contacted about it.
            </td>
            <td>To fix problems and improve HanziQuest.</td>
          </tr>
          <tr>
            <td>
              <p>
                Security records: registration, sign-ins, account changes and staff actions, with
                your IP address and browser user agent.
              </p>
              <p>
                Rate-limit counters: keyed hashes of your email address or IP address (not the
                address itself), with a count and a reset time.
              </p>
            </td>
            <td>To protect accounts, slow down attacks and keep an audit trail.</td>
          </tr>
          <tr>
            <td>
              Server error logs: the error, page path and app version (no account identifiers).
            </td>
            <td>To find and fix crashes.</td>
          </tr>
        </tbody>
      </table>
      <ul>
        <li>We don&apos;t use advertising, analytics trackers or third-party cookies.</li>
        <li>We don&apos;t sell your data, and we don&apos;t send you emails.</li>
        <li>We use only the cookies needed to sign you in and keep you signed in.</li>
        <li>Your browser loads fonts and content from HanziQuest itself, not from other sites.</li>
      </ul>

      <h2>Handwriting research is not part of this pilot</h2>
      <p>
        You write characters as part of learning, and that writing is used only as described above:
        grading, progress, reviews and any grading review you ask for. This pilot has no handwriting
        research or study: no recruitment, no research samples and no research consent, and your
        writing isn&apos;t used to tune or test the handwriting checker.
      </p>

      <h2>Stored on your device</h2>
      <p>
        If you download lessons for offline use, they are stored in your browser, along with
        practice you did offline until it syncs.
      </p>
      <ul>
        <li>Downloads are removed when you log out.</li>
        <li>
          Unsynced practice stays on the device, linked to your account only, until it syncs or you
          choose to delete it when logging out.
        </li>
      </ul>

      <h2>Who processes it, and where</h2>
      <ul>
        <li>
          <strong>App hosting:</strong> Render (render.com), Frankfurt region.
        </li>
        <li>
          <strong>Database:</strong> Neon (neon.tech), [database region, to be confirmed when the
          staging database is created].
        </li>
        <li>
          <strong>Encrypted database backups:</strong> stored as GitHub Actions artifacts on GitHub
          (github.com). They are encrypted before upload with a key the operator holds.
        </li>
        <li>
          <strong>Error reporting:</strong> no outside error-reporting service is used in this
          pilot.
        </li>
      </ul>
      <p>
        Staff can see account details and practice history only where their role needs it, and every
        staff change is logged. Testers have no staff access.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>
          <strong>Your account and learning data:</strong> until you delete your account (Profile →
          Delete my account), which removes them immediately, or at the latest{" "}
          <strong>30 days after the pilot ends</strong>, when all pilot accounts are deleted.
        </li>
        <li>
          <strong>Security and audit records: 90 days.</strong> When an account is deleted, its
          records stay until they are 90 days old. That includes the account ID, IP addresses and
          browser user agents, no longer linked to an account. They are then deleted automatically.
        </li>
        <li>
          <strong>Feedback: 90 days.</strong> Feedback you sent stays after you delete your account,
          unlinked from it, until it is 90 days old, and is then deleted automatically. If you want
          it deleted sooner, ask us.
        </li>
        <li>
          <strong>Rate-limit counters</strong> are deleted automatically once they expire: within
          the limit&apos;s window, from 1 minute to 24 hours.
        </li>
        <li>
          <strong>Encrypted backups: 30 days.</strong> A backup made before you deleted your account
          still contains it until that backup expires. The database provider also keeps a short-term
          recovery history of its own.
        </li>
      </ul>
      <p>
        Automatic deletion runs daily while the service is running, and when it starts. The pilot
        service sleeps when nobody is using it, so a deletion can be delayed until it next starts.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>Change your name, daily goal and time zone in Profile.</li>
        <li>Delete your account and learning data at any time in Profile.</li>
        <li>
          To ask for a copy of your information, a correction or a deletion, write to{" "}
          <a href={`mailto:${OPERATOR.contactEmail}`}>{OPERATOR.contactEmail}</a>. There is no
          self-service export.
        </li>
        <li>[Rights and complaint options that apply in the operator&apos;s jurisdiction.]</li>
      </ul>

      <h2>Minimum age</h2>
      <p>
        You must be at least {MINIMUM_AGE} to register, and registration asks you to confirm it. We
        don&apos;t ask for your date of birth. If we learn that an account belongs to someone under{" "}
        {MINIMUM_AGE}, we will delete it.
      </p>

      <h2>Limits of the learning features</h2>
      <ul>
        <li>The lessons are provisional and not official HSK material.</li>
        <li>
          The handwriting checker only knows the course&apos;s characters, and its accuracy with
          real handwriting hasn&apos;t been measured.
        </li>
        <li>
          See the <Link href="/terms">beta terms</Link>.
        </li>
      </ul>

      <h2>Changes</h2>
      <p>
        If this notice changes materially, we will ask you to accept the new version when you next
        use HanziQuest.
      </p>
    </article>
  );
}
