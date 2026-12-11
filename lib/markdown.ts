/**
 * A small, safe Markdown parser for the documents the mentor writes.
 *
 * Supported: # / ## / ### headings, paragraphs, "-" and "1." lists (one nesting level),
 * pipe tables, horizontal rules, **bold**, *italic* and `code`.
 * Everything else is treated as plain text. Nothing is ever turned into HTML, so the preview
 * (React elements) cannot be used for script injection, and the same blocks feed the Word export.
 */

export type Inline = { text: string; bold?: boolean; italic?: boolean; code?: boolean };
export type ListItem = { text: string; level: 0 | 1 };

export type Block =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; text: string }
  | { type: "ul"; items: ListItem[] }
  | { type: "ol"; items: ListItem[] }
  | { type: "table"; header: string[]; rows: string[][] }
  | { type: "hr" };

/* ------------------------------------------------------------------ */
/* Inline                                                              */
/* ------------------------------------------------------------------ */

// bold | italic | code. Markers must touch non-space text, so "5 * 3 * 2" stays plain text,
// and underscores are never markup (so snake_case names are safe).
const INLINE_RE =
  /\*\*([^\s*](?:[^*]*[^\s*])?)\*\*|\*([^\s*](?:[^*]*[^\s*])?)\*|`([^`]+)`/g;

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  INLINE_RE.lastIndex = 0;

  let m: RegExpExecArray | null;
  while ((m = INLINE_RE.exec(src)) !== null) {
    if (m.index > last) out.push({ text: src.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ text: m[1], bold: true });
    else if (m[2] !== undefined) out.push({ text: m[2], italic: true });
    else if (m[3] !== undefined) out.push({ text: m[3], code: true });
    last = m.index + m[0].length;
  }
  if (last < src.length) out.push({ text: src.slice(last) });
  return out.length > 0 ? out : [{ text: "" }];
}

/** Text without any markdown markers (for titles and file names). */
export function stripInline(src: string): string {
  return parseInline(src)
    .map((i) => i.text)
    .join("")
    .trim();
}

/* ------------------------------------------------------------------ */
/* Blocks                                                              */
/* ------------------------------------------------------------------ */

const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const UL_RE = /^(\s*)[-*+]\s+(.*)$/;
const OL_RE = /^(\s*)\d+[.)]\s+(.*)$/;
const HR_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;
// A "**Label:** value" line (for example "**Duration:** 8 weeks") always starts its own paragraph,
// so byline-style lines on consecutive rows do not run together.
const FIELD_RE = /^\s*\*\*[^*]{1,40}:\*\*/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function splitRow(line: string): string[] {
  let t = line.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|")) t = t.slice(0, -1);
  return t.split("|").map((c) => c.trim());
}

function levelOf(indent: string): 0 | 1 {
  const width = indent.replace(/\t/g, "    ").length;
  return width >= 2 ? 1 : 0;
}

export function parseMarkdown(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];

  let paragraph: string[] = [];
  let list: { type: "ul" | "ol"; items: ListItem[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ type: "paragraph", text: paragraph.join(" ").trim() });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      blocks.push({ type: list.type, items: list.items });
      list = null;
    }
  };
  const flushAll = () => {
    flushParagraph();
    flushList();
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Code fences: drop the fence lines, keep the content as ordinary text
    if (/^\s*```/.test(line)) {
      flushAll();
      continue;
    }

    if (line.trim() === "") {
      flushAll();
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      flushAll();
      const level = Math.min(heading[1].length, 3) as 1 | 2 | 3;
      blocks.push({ type: "heading", level, text: heading[2] });
      continue;
    }

    if (HR_RE.test(line)) {
      flushAll();
      blocks.push({ type: "hr" });
      continue;
    }

    // Table: a row line followed by a separator line
    if (line.trim().startsWith("|") && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
      flushAll();
      const header = splitRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = splitRow(lines[i]);
        while (cells.length < header.length) cells.push("");
        rows.push(cells.slice(0, header.length));
        i++;
      }
      i--; // the for loop adds one
      blocks.push({ type: "table", header, rows });
      continue;
    }

    const ul = UL_RE.exec(line);
    const ol = ul ? null : OL_RE.exec(line);
    const item = ul ?? ol;
    if (item) {
      flushParagraph();
      const type = ul ? "ul" : "ol";
      if (list && list.type !== type && levelOf(item[1]) === 0) flushList();
      if (!list) list = { type, items: [] };
      list.items.push({ text: item[2].trim(), level: levelOf(item[1]) });
      continue;
    }

    // Indented continuation of the previous list item
    if (list && /^\s+\S/.test(line)) {
      const last = list.items[list.items.length - 1];
      last.text = `${last.text} ${line.trim()}`;
      continue;
    }

    flushList();
    if (FIELD_RE.test(line)) flushParagraph();
    paragraph.push(line.trim());
  }

  flushAll();
  return blocks;
}

/** The first level-1 heading, without markdown markers (null if there is none). */
export function firstHeading(markdown: string): string | null {
  const h = parseMarkdown(markdown).find((b) => b.type === "heading" && b.level === 1);
  return h && h.type === "heading" ? stripInline(h.text) || null : null;
}
