import { PasswordForm } from "./PasswordForm";
import { SignInForm } from "./SignInForm";

export const metadata = { title: "Sign in · Pantry" };
export const dynamic = "force-dynamic";

export default function SignInPage() {
  // Editors sign in with an emailed link, which only works once outgoing email is set up.
  const emailLinks = Boolean(process.env.EMAIL_SERVER);
  return (
    <div className="wrap no-nav">
      <div className="gate panel">
        <h1>Sign in</h1>
        <p className="empty">For Cole. You stay signed in until you close the browser.</p>
        <PasswordForm />
        {emailLinks ? (
          <>
            <p className="empty" style={{ marginTop: 24 }}>
              Invited editor? We&apos;ll email you a sign-in link.
            </p>
            <SignInForm />
          </>
        ) : null}
      </div>
    </div>
  );
}
