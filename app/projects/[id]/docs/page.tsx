import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "../../../../lib/supabase/server";
import DocsPanel, { type DocView } from "../../../../components/DocsPanel";
import { ui } from "../../../../components/ui-classes";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function DocsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: project } = await supabase
    .from("projects")
    .select("id, title, idea_text")
    .eq("id", id)
    .eq("student_id", user.id)
    .maybeSingle();
  if (!project) notFound();

  const { data: bp } = await supabase
    .from("blueprints")
    .select("feasibility, scope, tech_stack, milestones, risks")
    .eq("project_id", id)
    .maybeSingle();

  // Documents are written from the finished blueprint
  if (!bp || !bp.feasibility || !bp.scope || !bp.tech_stack || !bp.milestones || !bp.risks) {
    redirect(`/projects/${id}`);
  }

  const { data: docs } = await supabase
    .from("documents")
    .select("id, type, content, created_at")
    .eq("project_id", id)
    .order("created_at", { ascending: false })
    .limit(50);

  return (
    <div className={ui.page}>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <div>
          <Link href={`/projects/${id}`} className={`${ui.muted} hover:underline`}>
            &larr; Back to blueprint
          </Link>
          <h1 className="mt-3 text-2xl font-semibold">Documents</h1>
          <p className={`${ui.muted} mt-1`}>
            {project.title ?? bp.scope.title}: generate a synopsis, a methodology or a progress report
            whenever you need one, and download it as a Word file.
          </p>
        </div>

        <DocsPanel projectId={id} initialDocs={(docs ?? []) as DocView[]} />
      </main>
    </div>
  );
}
