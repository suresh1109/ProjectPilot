import Link from "next/link";
import { ui } from "../components/ui-classes";

/** Shown for unknown addresses and whenever a page calls notFound() (for example a project that is not yours). */
export default function NotFound() {
  return (
    <div className={ui.page}>
      <main className="mx-auto max-w-xl px-4 py-16">
        <div className={`${ui.card} text-center`}>
          <div className="text-4xl font-semibold text-indigo-600">404</div>
          <h1 className="mt-2 text-lg font-semibold">We could not find that page</h1>
          <p className={`${ui.muted} mt-2`}>
            The address may be wrong, or the project may belong to someone else.
          </p>
          <Link href="/" className={`${ui.primary} mt-5`}>
            Go to my home page
          </Link>
        </div>
      </main>
    </div>
  );
}
