"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "../../../lib/supabase/client";
import AuthCard from "../../../components/AuthCard";
import { ui } from "../../../components/ui-classes";

type Role = "student" | "faculty";

const ROLES: { value: Role; title: string; text: string }[] = [
  { value: "student", title: "Student", text: "Plan and track my project" },
  { value: "faculty", title: "Faculty mentor", text: "Monitor student projects" },
];

export default function SignupPage() {
  const router = useRouter();
  const [role, setRole] = useState<Role>("student");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (fullName.trim().length < 2) {
      setError("Please enter your full name.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        // The database trigger reads these to create the profile row
        options: { data: { full_name: fullName.trim(), role } },
      });

      if (signUpError) {
        setError(signUpError.message);
        return;
      }

      if (data.session) {
        router.push(role === "faculty" ? "/faculty" : "/onboarding");
        router.refresh();
      } else {
        // Email confirmation is switched on in Supabase
        setNotice("Account created. Check your email to confirm your address, then log in.");
      }
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard
      title="Create your account"
      subtitle="Get a complete project blueprint from a 2-3 line idea"
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-indigo-600 hover:underline">
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <span className={ui.label}>I am a</span>
          <div role="radiogroup" aria-label="Account type" className="grid grid-cols-2 gap-2">
            {ROLES.map((r) => {
              const active = role === r.value;
              return (
                <button
                  key={r.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setRole(r.value)}
                  className={`rounded-lg border px-3 py-2 text-left transition ${
                    active
                      ? "border-indigo-600 bg-indigo-50 dark:bg-indigo-950"
                      : "border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                  }`}
                >
                  <div className="text-sm font-medium">{r.title}</div>
                  <div className="text-xs text-neutral-600 dark:text-neutral-400">{r.text}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label htmlFor="fullName" className={ui.label}>
            Full name
          </label>
          <input
            id="fullName"
            required
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className={ui.input}
          />
        </div>

        <div>
          <label htmlFor="email" className={ui.label}>
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={ui.input}
            placeholder="you@college.edu"
          />
        </div>

        <div>
          <label htmlFor="password" className={ui.label}>
            Password
          </label>
          <input
            id="password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={ui.input}
          />
          <p className={`${ui.muted} mt-1`}>At least 8 characters.</p>
        </div>

        {error ? <div className={ui.error}>{error}</div> : null}
        {notice ? <div className={ui.notice}>{notice}</div> : null}

        <button type="submit" disabled={loading} className={`${ui.primary} w-full`}>
          {loading ? "Creating account..." : "Create account"}
        </button>
      </form>
    </AuthCard>
  );
}
