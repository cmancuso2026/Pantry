"use client";

export function SignOutButton({ demo }: { demo: boolean }) {
  if (demo) return null;
  return (
    <button
      type="button"
      className="pillbtn"
      onClick={async () => {
        await fetch("/api/auth/signout", { method: "POST" });
        location.href = "/";
      }}
    >
      Sign out
    </button>
  );
}
