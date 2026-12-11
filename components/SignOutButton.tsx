"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "../lib/supabase/client";
import { ui } from "./ui-classes";

export default function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    try {
      await createClient().auth.signOut();
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <button type="button" onClick={signOut} disabled={busy} className={ui.secondary}>
      {busy ? "Signing out..." : "Sign out"}
    </button>
  );
}
