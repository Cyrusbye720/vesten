import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AmbientControls, AmbientScene } from '../components/AmbientScene';
import { HearthMark, Icon } from '../components/GimpArt';
import { useAuth } from '../context/AuthContext';
import { ISSUES_URL, LEGAL_UPDATED } from '../lib/links';

const LEGAL_LINKS = [
  { to: '/legal/privacy', label: 'Privacy Policy' },
  { to: '/legal/terms', label: 'Terms of Use' },
  { to: '/legal/guidelines', label: 'Community Guidelines' },
  { to: '/legal/security', label: 'Security & Encryption' },
];

function LegalLayout({
  title,
  summary,
  children,
}: {
  title: string;
  summary: string;
  children: ReactNode;
}) {
  const { status } = useAuth();
  const backTarget = status === 'unlocked' ? '/' : status === 'locked' ? '/unlock' : '/auth';
  const backLabel = status === 'unlocked' ? 'Back to Vesten' : status === 'locked' ? 'Back to unlock' : 'Back to sign in';

  return (
    <div className="legal-page">
      <AmbientScene variant="shell" />
      <header className="legal-topbar">
        <Link to={backTarget} className="brand-lockup brand-link">
          <span className="brand-mark">
            <HearthMark size={28} />
          </span>
          <span className="brand-name">Vesten</span>
        </Link>
        <div className="legal-topbar-actions">
          <AmbientControls compact />
          <Link to={backTarget} className="btn btn-soft">
            <Icon name="arrow-left" size={16} /> {backLabel}
          </Link>
        </div>
      </header>
      <main className="legal-main">
        <div className="legal-head">
          <p className="eyebrow">Vesten legal &amp; trust</p>
          <h1>{title}</h1>
          <p className="legal-summary">{summary}</p>
          <p className="legal-updated">Last updated: {LEGAL_UPDATED}</p>
        </div>
        <article className="legal-body">{children}</article>
      </main>
      <footer className="legal-footer">
        <nav className="legal-nav" aria-label="Legal documents">
          {LEGAL_LINKS.map((item) => (
            <Link key={item.to} to={item.to}>
              {item.label}
            </Link>
          ))}
          <a href={ISSUES_URL} target="_blank" rel="noreferrer">
            Contact &amp; support
          </a>
        </nav>
        <p>Vesten is a small, independent, end-to-end encrypted space for friends.</p>
      </footer>
    </div>
  );
}

function ContactNote() {
  return (
    <p>
      Questions, requests, or reports about any of the above can be sent through{' '}
      <a href={ISSUES_URL} target="_blank" rel="noreferrer">
        Vesten&apos;s GitHub issue tracker
      </a>
      . It is the public support and contact channel for this instance.
    </p>
  );
}

export function PrivacyPage() {
  return (
    <LegalLayout
      title="Privacy Policy"
      summary="Vesten is built so that the people running it cannot read what you share. This policy explains what little the service can see, why it exists, and the control you have over it."
    >
      <section>
        <h2>1. The short version</h2>
        <ul>
          <li>Your messages, photos, videos, files, voice notes, Moments, Embers, Plans, RSVPs, comments, warms, and profile details are encrypted on your device before they reach Vesten.</li>
          <li>Vesten does not require an email address or phone number, does not read your contacts, shows no ads, sells nothing, and has no algorithmic feed or public follower counts. Adding an email address is optional.</li>
          <li>The server can see limited account and routing data: your handle, when you sign in, browser type, who you are friends with, which Crews you belong to, and the size and timing of encrypted items. Vesten does not store sign-in IP addresses in its database.</li>
          <li>You can export your data and delete your account at any time from Settings.</li>
        </ul>
      </section>
      <section>
        <h2>2. What Vesten stores</h2>
        <h3>Account data</h3>
        <p>
          Your handle, an Argon2id hash derived from your password, a random salt, a backup of your encrypted key ring,
          ten hashed recovery codes (each with its own encrypted key backup), your public encryption keys, your
          privacy settings, and timestamps. We do not store your password or any plaintext copy of your keys.
        </p>
        <h3>Encrypted content</h3>
        <p>
          Ciphertexts for direct messages, Crew messages, encrypted files in our media store, Moments and Embers
          (including text and attachment metadata), comments, warms, Plans, and RSVPs. To Vesten these look like
          random bytes.
        </p>
        <h3>Social and routing data</h3>
        <p>
          Friend connections and pending requests, Crew membership and roles, blocks, conversation membership, read
          markers, encrypted profile keys shared between friends, and conversation keys sealed to each member. Without
          your device&apos;s keys these sealed keys cannot be opened.
        </p>
        <h3>Technical data</h3>
        <p>
          Sessions (creation, last-seen, expiry, browser user agent), security events (sign-in, failed
          sign-in, password change, recovery, session revocation, handle change, account creation and deletion),
          notifications, optional encrypted email records if you add one, optional passkey public credentials, and
          optional web push subscriptions (the endpoint URL and encryption keys issued by your browser&apos;s push service).
          Sign-in IP addresses are never written to the database; transient in-memory counters exist solely for short-lived rate limiting, and your device optionally stores its own previous sign-in IP locally to detect changes on the next sign-in.
        </p>
      </section>
      <section>
        <h2>3. What Vesten can and cannot see</h2>
        <p>Vesten cannot see your message text, media content, story content, Plan details, RSVPs, comments, reactions, warms, display name, bio, or status text. Vesten can see:</p>
        <ul>
          <li>Metadata such as who messages whom, which Crews exist and who belongs to them, timestamps, and approximate content sizes.</li>
          <li>Your browser user agent when you connect, and transient in-memory network addresses strictly for abuse rate limiting without persisting them to disk or the database.</li>
          <li>Whether you are currently online, when your privacy settings allow presence to be shared with friends.</li>
          <li>Encrypted blobs themselves, which are unreadable without the relevant keys held on your devices.</li>
        </ul>
        <p>
          New friends receive your profile key only after you are connected. Because Vesten operates the server, an
          operator could theoretically alter the code or metadata served to you. Comparing a friend&apos;s safety
          number in person helps confirm that nobody has swapped encryption keys between you.
        </p>
      </section>
      <section>
        <h2>4. How your data is protected</h2>
        <ul>
          <li>Your password is processed in your browser with Argon2id. One derived value proves your identity; a separate derived value wraps your private key ring so it can be unlocked on your devices.</li>
          <li>Content is encrypted with XChaCha20-Poly1305. Encryption keys are sealed to each recipient using X25519 sealed boxes, and each conversation, post, and Plan uses its own random key.</li>
          <li>Embers are readable only by the audience you pick (all friends, Inner Circle, or only you) and are removed when their glow time ends.</li>
          <li>Traffic is served over HTTPS and the app sends a strict Content Security Policy. Session cookies are HttpOnly, Secure in production, and SameSite=Lax. Sensitive actions such as exporting data, changing your password, and deleting your account require you to re-enter your password.</li>
        </ul>
      </section>
      <section>
        <h2>5. Notifications and push</h2>
        <p>
          Browser notifications are off until you opt in. If you enable them, Vesten stores a push subscription from
          your browser and may ask your browser&apos;s push service to deliver a generic alert (for example, that a
          friend sent a message or shared an Ember). Push payloads do not include message text or media. Titles of
          Crews and display names are encrypted, so alerts stay generic while your device is offline.
        </p>
      </section>
      <section>
        <h2>6. Retention and deletion</h2>
        <ul>
          <li>Embers are deleted after the lifetime you chose (1, 6, 24, or 72 hours). Expired posts and their media are cleaned up shortly after expiry.</li>
          <li>Deleted messages are replaced with a &ldquo;message deleted&rdquo; placeholder and their reaction records are removed; the encrypted body is cleared on the server.</li>
          <li>Deleted Moments, Embers, and comments are hidden immediately and purged on a maintenance schedule. Media that was never attached to a post or conversation is cleaned up within about a day.</li>
          <li>Sign-in sessions last up to 30 days unless revoked; expired sessions are purged. Notifications are shown up to the most recent 60 and security events up to the most recent 200 per account.</li>
          <li>Deleting your account removes your user record and associated content from the database and deletes your uploaded media files. Because your keys live on your device, deleting your account is permanent.</li>
        </ul>
      </section>
      <section>
        <h2>7. What we never do</h2>
        <ul>
          <li>No selling or renting personal data, and no advertising identifiers or third-party analytics trackers.</li>
          <li>No uploading or matching your address book or contacts.</li>
          <li>No public profiles, public like counts, streaks, or engagement scoring.</li>
          <li>No email or SMS marketing. If you voluntarily add an email address, it is encrypted on the server and used only for verification, optional password resets (which cannot decrypt old data), and security alerts.</li>
        </ul>
      </section>
      <section>
        <h2>8. Your choices and rights</h2>
        <p>
          You control discoverability (whether friends can find you by handle), presence visibility, typing indicators,
          notification permissions, and your Inner Circle. From Settings you can update your profile, change your
          handle, change your password, regenerate recovery codes, review and revoke sessions, review security events,
          export your data, and delete your account. Depending on where you live, you may have additional rights under
          data protection law; since Vesten holds very little readable personal data, the tools above are the most
          direct way to exercise them, and you can also contact us.
        </p>
      </section>
      <section>
        <h2>9. Children</h2>
        <p>Vesten is for people aged 13 and older. We do not knowingly allow anyone under 13 to create an account.</p>
      </section>
      <section>
        <h2>10. Changes to this policy</h2>
        <p>
          If this policy changes, the updated version will be published here with a new &ldquo;last updated&rdquo;
          date. Significant changes will be noted in the app or release notes.
        </p>
      </section>
      <section>
        <h2>11. Contact</h2>
        <ContactNote />
      </section>
    </LegalLayout>
  );
}

export function TermsPage() {
  return (
    <LegalLayout
      title="Terms of Use"
      summary="Plain terms for using Vesten: be old enough, keep your password and recovery codes safe, treat people decently, and understand that this is a small private service."
    >
      <section>
        <h2>1. Agreement</h2>
        <p>
          By creating an account or using Vesten, you agree to these Terms of Use, the Privacy Policy, and the
          Community Guidelines. If you do not agree, do not use Vesten.
        </p>
      </section>
      <section>
        <h2>2. Who can use Vesten</h2>
        <p>
          You must be at least 13 years old. You may not use Vesten if you have been banned from it or if the law where
          you live prohibits you from using this kind of service.
        </p>
      </section>
      <section>
        <h2>3. Your account</h2>
        <ul>
          <li>You get one account tied to a handle and password. Handles are available on a first-come basis and may be changed subject to the cooldown shown in Settings.</li>
          <li>Keep your password and recovery codes private. Anyone who has them can access your account and decrypt your data.</li>
          <li>Vesten cannot reset your password or recover your encrypted content for you. If you lose both your password and all recovery codes, your encrypted data cannot be restored.</li>
          <li>You are responsible for activity that happens through your account. Tell us promptly if you believe it has been compromised; revoking sessions from Settings signs out other devices.</li>
        </ul>
      </section>
      <section>
        <h2>4. Encryption and service limits</h2>
        <p>
          Vesten encrypts content on your device. This protects your privacy but also means we cannot moderate or
          review encrypted content, recover it for you, or restore it after deletion. Embers expire automatically.
          Individual uploads are limited to 25 MB. We may adjust technical limits to keep the service healthy.
        </p>
      </section>
      <section>
        <h2>5. Acceptable use</h2>
        <p>You agree to follow the Community Guidelines. In particular, do not use Vesten to:</p>
        <ul>
          <li>harass, threaten, stalk, or abuse anyone;</li>
          <li>share content that exploits or sexualizes minors, or that you do not have the right to share;</li>
          <li>send spam, run scams, distribute malware, or break the law;</li>
          <li>impersonate others or create accounts to evade a block or ban;</li>
          <li>probe, overload, or bypass the security or access controls of the service.</li>
        </ul>
      </section>
      <section>
        <h2>6. Your content</h2>
        <p>
          You keep ownership of what you create. You give Vesten only the limited permission needed to store and
          transmit your encrypted content so the service can work. Because content is end-to-end encrypted, we cannot
          see it, but you are still responsible for what you choose to send.
        </p>
      </section>
      <section>
        <h2>7. Blocks, enforcement, and termination</h2>
        <p>
          You can unfriend, block, or leave a Crew at any time. We may suspend or remove accounts that violate these
          terms or harm other people. We may also discontinue the service; if we do, we will try to give reasonable
          notice through the app or release notes so you can export your data. You may stop using Vesten and delete
          your account at any time.
        </p>
      </section>
      <section>
        <h2>8. Availability and updates</h2>
        <p>
          Vesten is a small, independently run service provided &ldquo;as is&rdquo; and &ldquo;as available,&rdquo;
          without warranties of any kind. The app checks GitHub Releases for newer versions. We do not guarantee
          uptime, or that data will never be lost; keep your own copies of anything important.
        </p>
      </section>
      <section>
        <h2>9. Limitation of liability</h2>
        <p>
          To the fullest extent permitted by law, Vesten&apos;s operator is not liable for indirect, incidental, or
          consequential damages, or for loss of data, arising from your use of the service. Nothing in these terms
          limits rights that cannot be limited under applicable law.
        </p>
      </section>
      <section>
        <h2>10. Changes</h2>
        <p>
          We may update these terms from time to time. The current version is always available here with its
          &ldquo;last updated&rdquo; date. Continuing to use Vesten after a change means you accept the revised terms.
        </p>
      </section>
      <section>
        <h2>11. Contact</h2>
        <ContactNote />
      </section>
    </LegalLayout>
  );
}

export function GuidelinesPage() {
  return (
    <LegalLayout
      title="Community Guidelines"
      summary="Vesten is friends-first by design. These guidelines keep it calm, private, and safe for the people you invite into your circle."
    >
      <section>
        <h2>The spirit of Vesten</h2>
        <p>
          Vesten is not a stage. There is no public feed, no follower count, and no popularity score. It works best
          when you use it the way you would a quiet room with people you trust: share honestly, listen, and leave
          things better than you found them.
        </p>
      </section>
      <section>
        <h2>What we expect</h2>
        <ul>
          <li><strong>Respect people.</strong> Disagree without cruelty. Harassment, hate speech, threats, and targeted abuse are not welcome.</li>
          <li><strong>Ask before sharing.</strong> Do not post someone else&apos;s photos, videos, messages, or personal details without their consent.</li>
          <li><strong>Keep it lawful.</strong> No content that exploits minors, promotes violence, sells illegal goods, or infringes someone else&apos;s rights.</li>
          <li><strong>No spam or scams.</strong> Do not send bulk messages, phishing links, pyramid schemes, or malware.</li>
          <li><strong>Respect boundaries.</strong> If someone blocks you, do not try to get around it with another account or through mutual friends.</li>
        </ul>
      </section>
      <section>
        <h2>Moments, Embers, and Plans</h2>
        <ul>
          <li>Choose your audience deliberately. &ldquo;Inner Circle&rdquo; is for people you trust most; &ldquo;Only me&rdquo; is a private journal entry.</li>
          <li>Embers are meant to be low-pressure and temporary. They fade on their own, and only you can see who warmed them.</li>
          <li>Plans are for real meetups. Keep details accurate and update or RSVP honestly so friends can plan around you.</li>
        </ul>
      </section>
      <section>
        <h2>Crews and direct messages</h2>
        <p>
          Crews are small group chats with up to 30 friends. A good rule: add people who would be comfortable being in
          the same room. If a conversation goes wrong, leave the Crew, block the account, or unfriend them. Adding
          someone to a Crew shares its history with them, so check with the group before inviting someone new.
        </p>
      </section>
      <section>
        <h2>Privacy of others</h2>
        <p>
          Do not share screenshots or downloads of friends&apos; messages, media, Embers, or safety numbers without
          their permission. End-to-end encryption protects data in transit and on the server; it cannot stop someone
          you trust from taking a screenshot.
        </p>
      </section>
      <section>
        <h2>Reporting and enforcement</h2>
        <p>
          Because content is end-to-end encrypted, Vesten cannot scan messages or posts automatically. If someone
          violates these guidelines, you can block them, remove them from your Crew, or unfriend them. For serious
          abuse, illegal content, or security concerns, contact us through the{' '}
          <a href={ISSUES_URL} target="_blank" rel="noreferrer">
            GitHub issue tracker
          </a>{' '}
          without including anyone&apos;s sensitive personal information. We may suspend or remove accounts that
          violate these guidelines or the Terms of Use. Depending on the circumstances, we may not be able to inspect
          encrypted content and may act only on information you provide.
        </p>
      </section>
    </LegalLayout>
  );
}

export function SecurityPage() {
  return (
    <LegalLayout
      title="Security & Encryption"
      summary="How Vesten keeps your conversations private, what it cannot protect against, and how to keep your account secure."
    >
      <section>
        <h2>Encryption at a glance</h2>
        <div className="security-grid">
          <div className="security-card">
            <span className="feature-icon"><Icon name="shield-check" size={18} /></span>
            <h3>Content encryption</h3>
            <p>Messages, media, Moments, Embers, comments, warms, Plans, and RSVPs are encrypted on your device with XChaCha20-Poly1305 using libsodium.</p>
          </div>
          <div className="security-card">
            <span className="feature-icon"><Icon name="shield-check" size={18} /></span>
            <h3>Key exchange</h3>
            <p>Each conversation and post has its own random key. Keys are sealed to each member with X25519 sealed boxes, so the server only stores locked envelopes.</p>
          </div>
          <div className="security-card">
            <span className="feature-icon"><Icon name="shield-check" size={18} /></span>
            <h3>Your vault</h3>
            <p>An Argon2id derivation from your password produces a login verifier and a separate key that wraps your private key ring. Your password never leaves your browser.</p>
          </div>
          <div className="security-card">
            <span className="feature-icon"><Icon name="shield-check" size={18} /></span>
            <h3>Recovery codes</h3>
            <p>Ten single-use codes each unlock a sealed copy of your key ring. Changing your password re-wraps your key ring; regenerating codes invalidates the old ones.</p>
          </div>
        </div>
      </section>
      <section>
        <h2>What the server sees</h2>
        <p>
          Vesten&apos;s server handles sign-in verification, routing, delivery, encrypted storage, and real-time events.
          It can see your handle, browser user agent, timestamps, friend and Crew membership, blocks,
          account settings, and encrypted blobs. It does not store sign-in IP addresses in its database, and it cannot read encrypted message bodies, media, post text, profiles,
          Plan details, reactions, RSVPs, or warms.
        </p>
        <p>
          Metadata such as who talks to whom, how often, and when is visible to the server. End-to-end encryption does
          not hide that.
        </p>
      </section>
      <section>
        <h2>Safety numbers</h2>
        <p>
          Open a friend&apos;s card on the Friends page to view your 60-digit safety number. It is derived from both
          people&apos;s public keys. If the same digits appear on both devices when you compare them in person or over
          a call you already trust, you are talking to the right person and no keys have been swapped in between.
        </p>
      </section>
      <section>
        <h2>What Vesten cannot protect against</h2>
        <ul>
          <li><strong>Compromised devices.</strong> Malware, someone who knows your password, or someone holding your unlocked phone can read your messages.</li>
          <li><strong>Screenshots and forwarding.</strong> Recipients can save or share what they can see.</li>
          <li><strong>Lost secrets.</strong> If you forget your password and lose all recovery codes, your encrypted content is unrecoverable. Nobody can reset it for you.</li>
          <li><strong>Untrusted server code.</strong> Like any web app, the page you load is served by the operator. Safety numbers help detect key substitution, but a fully malicious server could serve altered code. Installing Vesten as an app gives you a consistent local shell and content security policy support.</li>
          <li><strong>Metadata analysis.</strong> Timing and volume patterns can reveal some information about who is active or chatting.</li>
        </ul>
      </section>
      <section>
        <h2>Account security features</h2>
        <ul>
          <li><strong>Revocable sessions.</strong> View every signed-in device with its browser and last-seen time, revoke one device, or sign out all other devices.</li>
          <li><strong>Step-up checks.</strong> Exporting data, changing your password, regenerating recovery codes, and deleting your account require re-entering your password within a short window.</li>
          <li><strong>Security activity.</strong> Review recent security events such as sign-ins, password changes, and session revocations.</li>
          <li><strong>Locked by default.</strong> Your key ring is stored wrapped in this browser, and closing the tab locks it. Reopening asks for your password to decrypt it again.</li>
          <li><strong>Rate limiting and CSRF protection.</strong> Sign-in, recovery, and messaging endpoints are rate limited. Mutating requests require a custom header and a permitted origin.</li>
          <li><strong>Optional passkeys.</strong> Where enabled by the server, you can add WebAuthn passkeys. Authenticators that support the PRF extension can also unlock your encrypted vault directly; otherwise you enter your password after signing in.</li>
        </ul>
      </section>
      <section>
        <h2>Keeping your account safe</h2>
        <ul>
          <li>Use a long passphrase you do not reuse anywhere else.</li>
          <li>Save your recovery codes offline, apart from your password. Each code works once.</li>
          <li>Check active sessions for anything you do not recognize and revoke it.</li>
          <li>Compare safety numbers with close friends when you first connect.</li>
          <li>Sign out on shared devices.</li>
        </ul>
      </section>
      <section>
        <h2>Reporting a vulnerability</h2>
        <p>
          If you find a security flaw, please report it responsibly through the{' '}
          <a href={ISSUES_URL} target="_blank" rel="noreferrer">
            GitHub issue tracker
          </a>{' '}
          or a private security advisory on the repository. Include what you found and how to reproduce it, and give
          us a chance to fix it before sharing details publicly.
        </p>
      </section>
    </LegalLayout>
  );
}
