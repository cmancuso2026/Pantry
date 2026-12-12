export const metadata = { title: "Privacy · Pantry" };

/**
 * Privacy policy (public). Google requires one before the Gmail sign-in can be
 * published. Keep it in step with src/server/receipts/ (what's read and stored).
 */
export default function Privacy() {
  return (
    <div className="wrap no-nav">
      <article className="panel policy">
        <h1>Privacy</h1>
        <p className="status">Pantry · updated December 12, 2026</p>

        <p>
          Pantry is a personal recipe and shopping app run by its owner, Cole, for his own household. It isn&apos;t a public service: only Cole connects a Google account, and only
          his own.
        </p>

        <h2>What Pantry reads from Gmail</h2>
        <ul>
          <li>
            Pantry asks Google for <b>read-only</b> access to Gmail (<code>gmail.readonly</code>). It never sends, deletes, moves, labels or changes email.
          </li>
          <li>
            It searches only for grocery receipt emails from <b>Publix</b> and <b>Wild Fork</b>, sent directly or forwarded from another address. Other emails that the search
            turns up (for example a store newsletter) are opened only to see whether they&apos;re a receipt; for those Pantry keeps just the sender, subject, date and &ldquo;not a
            receipt&rdquo;.
          </li>
        </ul>

        <h2>What Pantry keeps</h2>
        <ul>
          <li>From each receipt: the store, its address, the date and time, every item line as printed (text, quantity, price, savings), and the subtotal, tax, total and savings.</li>
          <li>The receipt email&apos;s text, so the original can be checked.</li>
          <li>
            <b>Not</b> card or payment details: card numbers (even the last four digits), card brand, and authorization and reference numbers are removed before anything is
            stored.
          </li>
          <li>A plain name and category for each item (e.g. &ldquo;Chicken broth&rdquo;, Pantry → Broth), and any corrections Cole makes.</li>
          <li>The Google sign-in token, encrypted, so Pantry can check for new receipts every 15 minutes.</li>
        </ul>

        <h2>How it&apos;s used</h2>
        <p>
          Only to show Cole his own spending, item history and shopping suggestions inside Pantry. Pantry has no ads, doesn&apos;t sell or share data, and doesn&apos;t use it to
          train AI models.
        </p>

        <h2>Who else handles it</h2>
        <ul>
          <li>
            <b>Anthropic (Claude API)</b>: receives the text of receipts whose layout Pantry doesn&apos;t recognize, to transcribe them, and item texts, to give them plain names.
            Payment details are removed first.
          </li>
          <li>
            <b>Railway</b>: hosts the app and its database.
          </li>
        </ul>
        <p>Pantry&apos;s use of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.</p>

        <h2>Removing access and data</h2>
        <ul>
          <li>
            Disconnect Gmail in Pantry (Admin → Spending → Receipts → Disconnect), or remove Pantry at <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>
            . Either way Pantry can no longer read email.
          </li>
          <li>Any receipt can be removed from its page in Pantry. The owner can delete all receipt data on request.</li>
        </ul>

        <h2>Questions</h2>
        <p>Ask Cole, Pantry&apos;s owner.</p>
        <p>
          <a href="/">← Pantry</a>
        </p>
      </article>
    </div>
  );
}
