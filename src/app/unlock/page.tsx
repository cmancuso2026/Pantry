import { UnlockForm } from "./UnlockForm";

export const metadata = { title: "Sign in · Pantry" };

export default function UnlockPage() {
  return (
    <div className="wrap no-nav">
      <div className="gate panel">
        <h1>Owner sign-in</h1>
        <p className="empty">Enter the owner key to send to Slack and change household items and the reminder.</p>
        <UnlockForm />
      </div>
    </div>
  );
}
