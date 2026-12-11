import { NextResponse } from "next/server";
import { createClient } from "../../../lib/supabase/server";
import { validateProfileBody } from "../../../lib/profile";

export const dynamic = "force-dynamic";

function fail(status: number, error: string, code: string) {
  return NextResponse.json({ error, code }, { status });
}

/** GET /api/profile -> { profile } for the logged-in user. */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail(401, "Please log in.", "UNAUTHENTICATED");

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (error) return fail(500, error.message, "DB_ERROR");
  if (!profile) return fail(404, "Profile not found.", "NO_PROFILE");
  return NextResponse.json({ profile });
}

/**
 * POST or PUT /api/profile
 * Creates or updates the logged-in user's profile. The role is never changed here,
 * and the skill level is always computed on the server.
 */
async function save(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail(401, "Please log in.", "UNAUTHENTICATED");

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return fail(400, "Body must be valid JSON.", "BAD_REQUEST");
  }

  // The signup trigger normally created the row already
  const { data: existing, error: readError } = await supabase
    .from("profiles")
    .select("id, role")
    .eq("id", user.id)
    .maybeSingle();
  if (readError) return fail(500, readError.message, "DB_ERROR");

  const role: "student" | "faculty" =
    (existing?.role ?? user.user_metadata?.role) === "faculty" ? "faculty" : "student";

  const checked = validateProfileBody(raw, role);
  if (!checked.ok) return fail(400, checked.error, "VALIDATION_ERROR");

  const row = checked.data;

  const query = existing
    ? supabase.from("profiles").update(row).eq("id", user.id)
    : supabase.from("profiles").insert({ id: user.id, role, ...row });

  const { data: profile, error: saveError } = await query.select().single();
  if (saveError) return fail(500, saveError.message, "DB_ERROR");

  return NextResponse.json({ profile });
}

export async function POST(request: Request) {
  return save(request);
}

export async function PUT(request: Request) {
  return save(request);
}
