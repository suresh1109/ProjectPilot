import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

type CookieToSet = { name: string; value: string; options: CookieOptions };

const STUDENT_PREFIXES = ["/dashboard", "/projects", "/onboarding"];
const FACULTY_PREFIXES = ["/faculty"];
const AUTH_PAGES = ["/login", "/signup"];

function matches(path: string, prefixes: string[]) {
  return prefixes.some((p) => path === p || path.startsWith(p + "/"));
}

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: CookieToSet[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refreshes the session if needed. Do not put code between client creation and this call.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;

  // Redirect while keeping any refreshed session cookies.
  const redirectTo = (target: string) => {
    const url = request.nextUrl.clone();
    url.pathname = target;
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  };

  const isStudentPage = matches(path, STUDENT_PREFIXES);
  const isFacultyPage = matches(path, FACULTY_PREFIXES);
  const isAuthPage = matches(path, AUTH_PAGES);

  // Not logged in
  if (!user) {
    if (isStudentPage || isFacultyPage || path === "/") return redirectTo("/login");
    return response;
  }

  // Logged in: find the role (profiles table first, signup metadata as fallback)
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  const role: "student" | "faculty" =
    (profile?.role ?? user.user_metadata?.role) === "faculty" ? "faculty" : "student";
  const home = role === "faculty" ? "/faculty" : "/dashboard";

  if (isAuthPage || path === "/") return redirectTo(home);
  if (role === "faculty" && isStudentPage) return redirectTo("/faculty");
  if (role === "student" && isFacultyPage) return redirectTo("/dashboard");

  return response;
}

export const config = {
  matcher: [
    // Skip static files, images and API routes (API routes do their own auth checks)
    "/((?!_next/static|_next/image|favicon.ico|api|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
