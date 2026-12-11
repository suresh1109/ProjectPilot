import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { parseInline, parseMarkdown, type Block, type Inline } from "./markdown";

/**
 * Converts the mentor's Markdown into a real Word (.docx) file:
 * A4 page, Calibri 11, styled headings, real bullet/numbered lists, tables with a shaded
 * header row, and page numbers in the footer.
 */

const HEADING_COLOR = "1F3864";
const GRID = { style: BorderStyle.SINGLE, size: 4, color: "A6A6A6" } as const;

function runs(inlines: Inline[], base: { bold?: boolean; color?: string; size?: number } = {}): TextRun[] {
  return inlines.map(
    (i) =>
      new TextRun({
        text: i.text,
        bold: base.bold || i.bold,
        italics: i.italic,
        color: base.color,
        size: base.size,
        ...(i.code
          ? { font: "Consolas", shading: { type: ShadingType.CLEAR, fill: "F2F2F2", color: "auto" } }
          : {}),
      })
  );
}

function ofText(text: string, base?: Parameters<typeof runs>[1]): TextRun[] {
  return runs(parseInline(text), base);
}

function tableFor(block: Extract<Block, { type: "table" }>): Table {
  const columns = Math.max(block.header.length, 1);

  const cell = (text: string, header: boolean) =>
    new TableCell({
      width: { size: Math.floor(100 / columns), type: WidthType.PERCENTAGE },
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
      shading: header ? { type: ShadingType.CLEAR, fill: "D9E2F3", color: "auto" } : undefined,
      children: [new Paragraph({ children: ofText(text, { bold: header, size: 20 }) })],
    });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: GRID,
      bottom: GRID,
      left: GRID,
      right: GRID,
      insideHorizontal: GRID,
      insideVertical: GRID,
    },
    rows: [
      new TableRow({ tableHeader: true, children: block.header.map((h) => cell(h, true)) }),
      ...block.rows.map((row) => new TableRow({ children: row.map((c) => cell(c, false)) })),
    ],
  });
}

export type DocxMeta = { title?: string; author?: string; description?: string };

export async function markdownToDocx(markdown: string, meta: DocxMeta = {}): Promise<Buffer> {
  const blocks = parseMarkdown(markdown);

  // Each numbered list gets its own numbering reference so every list starts again at 1
  const orderedLists = blocks.filter((b) => b.type === "ol").length;
  const numberingConfig = Array.from({ length: orderedLists }, (_, n) => ({
    reference: `ol-${n}`,
    levels: [
      {
        level: 0,
        format: LevelFormat.DECIMAL,
        text: "%1.",
        alignment: AlignmentType.LEFT,
        style: { paragraph: { indent: { left: 720, hanging: 360 } } },
      },
      {
        level: 1,
        format: LevelFormat.LOWER_LETTER,
        text: "%2.",
        alignment: AlignmentType.LEFT,
        style: { paragraph: { indent: { left: 1080, hanging: 360 } } },
      },
    ],
  }));

  const children: (Paragraph | Table)[] = [];
  let seenTitle = false;
  let orderedIndex = 0;

  for (const block of blocks) {
    switch (block.type) {
      case "heading": {
        const inlines = parseInline(block.text);
        if (block.level === 1 && !seenTitle) {
          seenTitle = true;
          children.push(
            new Paragraph({
              heading: HeadingLevel.TITLE,
              alignment: AlignmentType.CENTER,
              children: runs(inlines),
            })
          );
        } else {
          const level =
            block.level === 1
              ? HeadingLevel.HEADING_1
              : block.level === 2
              ? HeadingLevel.HEADING_2
              : HeadingLevel.HEADING_3;
          children.push(new Paragraph({ heading: level, children: runs(inlines) }));
        }
        break;
      }

      case "paragraph":
        children.push(
          new Paragraph({
            spacing: { after: 120, line: 276 },
            children: ofText(block.text),
          })
        );
        break;

      case "ul":
        for (const item of block.items) {
          children.push(
            new Paragraph({
              bullet: { level: item.level },
              spacing: { after: 60 },
              children: ofText(item.text),
            })
          );
        }
        break;

      case "ol": {
        const reference = `ol-${orderedIndex++}`;
        for (const item of block.items) {
          children.push(
            new Paragraph({
              numbering: { reference, level: item.level },
              spacing: { after: 60 },
              children: ofText(item.text),
            })
          );
        }
        break;
      }

      case "table":
        children.push(tableFor(block));
        // A table must be followed by a paragraph for spacing (and Word requires one at the end)
        children.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
        break;

      case "hr":
        children.push(
          new Paragraph({
            spacing: { before: 120, after: 120 },
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "A6A6A6", space: 1 } },
            children: [],
          })
        );
        break;
    }
  }

  if (children.length === 0) children.push(new Paragraph({ children: [new TextRun("")] }));

  const doc = new Document({
    creator: meta.author || "AI Academic Project Mentor",
    title: meta.title,
    description: meta.description,
    numbering: { config: numberingConfig },
    styles: {
      default: { document: { run: { font: "Calibri", size: 22 } } },
      paragraphStyles: [
        {
          id: "Title",
          name: "Title",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { size: 40, bold: true, color: HEADING_COLOR },
          paragraph: { spacing: { before: 0, after: 240 } },
        },
        {
          id: "FooterSmall",
          name: "Footer Small",
          basedOn: "Normal",
          run: { size: 18, color: "666666" },
        },
        {
          id: "Heading1",
          name: "Heading 1",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { size: 32, bold: true, color: HEADING_COLOR },
          paragraph: { spacing: { before: 360, after: 160 }, keepNext: true },
        },
        {
          id: "Heading2",
          name: "Heading 2",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { size: 28, bold: true, color: HEADING_COLOR },
          paragraph: { spacing: { before: 320, after: 120 }, keepNext: true },
        },
        {
          id: "Heading3",
          name: "Heading 3",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { size: 24, bold: true, color: "2F5496" },
          paragraph: { spacing: { before: 240, after: 100 }, keepNext: true },
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 }, // A4
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                style: "FooterSmall",
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: "Page ", size: 18, color: "666666" }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "666666" }),
                  new TextRun({ text: " of ", size: 18, color: "666666" }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 18, color: "666666" }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}
