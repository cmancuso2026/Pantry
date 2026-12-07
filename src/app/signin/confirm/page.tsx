import { ConfirmButton } from "./ConfirmButton";

export const metadata = { title: "Sign in · Pantry" };

export default async function ConfirmPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <div className="wrap no-nav">
      <div className="gate panel">
        <h1>Sign in to Pantry</h1>
        {token ? <ConfirmButton token={token} /> : <p className="status err">This link is missing its token. Request a new one.</p>}
      </div>
    </div>
  );
}
