import { redirect } from "next/navigation";

/**
 * The middleware already sends "/" to the login page or to the user's own home page.
 * This is only a safety net in case the middleware does not run.
 */
export default function Home() {
  redirect("/login");
}
