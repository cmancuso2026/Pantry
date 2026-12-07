import { SignInForm } from "./SignInForm";

export const metadata = { title: "Sign in · Pantry" };

export default function SignInPage() {
  return (
    <div className="wrap no-nav">
      <div className="gate panel">
        <h1>Sign in</h1>
        <p className="empty">For Cole and invited editors. We&apos;ll email you a sign-in link.</p>
        <SignInForm />
      </div>
    </div>
  );
}
