import { z } from "zod";
import { createClient } from "../../../../lib/supabase/server";
import { fail } from "../../../../lib/apiErrors";
import { markdownToDocx } from "../../../../lib/markdownToDocx";
import { firstHeading } from "../../../../lib/markdown";

export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

const BodySchema = z.object({ documentId: z.string().uuid() });

const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** "Lab Booking: Synopsis!" -> "lab-booking-synopsis" (safe for a file name) */
function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\p{Letter}\p{Number}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "project"
  );
}

/**
 * POST /api/docs/export   { documentId }
 * Returns the saved document as a Word (.docx) download.
 */
export async function POST(request: Request) {
  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await request.json());
  } catch {
    return fail(400, 'Body must be JSON: { "documentId": "<uuid>" }', "BAD_REQUEST");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail(401, "Please log in.", "UNAUTHENTICATED");

  const { data: doc, error: docError } = await supabase
    .from("documents")
    .select("*")
    .eq("id", body.documentId)
    .maybeSingle();
  if (docError) return fail(500, docError.message, "DB_ERROR");
  if (!doc) return fail(404, "Document not found.", "DOCUMENT_NOT_FOUND");

  // The document must belong to one of the student's own projects
  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id, title")
    .eq("id", doc.project_id)
    .eq("student_id", user.id)
    .maybeSingle();
  if (projectError) return fail(500, projectError.message, "DB_ERROR");
  if (!project) return fail(404, "Document not found.", "DOCUMENT_NOT_FOUND");

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", user.id)
    .maybeSingle();

  try {
    const title = firstHeading(doc.content) ?? project.title ?? "Project document";
    const buffer = await markdownToDocx(doc.content, {
      title,
      author: profile?.full_name || undefined,
      description: String(doc.type).replace(/_/g, " "),
    });

    const fileName = `${slug(project.title ?? title)}-${String(doc.type).replace(/_/g, "-")}.docx`;

    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": DOCX_TYPE,
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Content-Length": String(buffer.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[docs:export]", err);
    return fail(500, "Could not create the Word file.", "EXPORT_FAILED");
  }
}
