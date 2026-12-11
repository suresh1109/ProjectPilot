import type { ReactNode } from "react";
import { parseInline, parseMarkdown, type Block } from "../lib/markdown";

/**
 * Renders the mentor's Markdown as React elements.
 * No HTML is ever injected, so text such as "<script>" is shown literally, never executed.
 */

function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((part, i) => {
        let node: ReactNode = part.text;
        if (part.code) {
          node = (
            <code className="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.85em] dark:bg-neutral-800">
              {node}
            </code>
          );
        }
        if (part.bold) node = <strong>{node}</strong>;
        if (part.italic) node = <em>{node}</em>;
        return <span key={i}>{node}</span>;
      })}
    </>
  );
}

function BlockView({ block, isFirstTitle }: { block: Block; isFirstTitle: boolean }) {
  switch (block.type) {
    case "heading":
      if (block.level === 1) {
        return (
          <h1
            className={`text-2xl font-semibold ${
              isFirstTitle ? "mb-4 text-center" : "mb-2 mt-8"
            }`}
          >
            <Inline text={block.text} />
          </h1>
        );
      }
      if (block.level === 2) {
        return (
          <h2 className="mb-2 mt-7 border-b border-neutral-200 pb-1 text-xl font-semibold dark:border-neutral-800">
            <Inline text={block.text} />
          </h2>
        );
      }
      return (
        <h3 className="mb-1 mt-5 text-base font-semibold">
          <Inline text={block.text} />
        </h3>
      );

    case "paragraph":
      return (
        <p className="my-2 text-sm leading-relaxed">
          <Inline text={block.text} />
        </p>
      );

    case "ul":
      return (
        <ul className="my-2 space-y-1 text-sm">
          {block.items.map((item, i) => (
            <li
              key={i}
              className="flex gap-2"
              style={{ marginLeft: item.level * 20 }}
            >
              <span aria-hidden className="text-indigo-600">
                {item.level === 0 ? "•" : "◦"}
              </span>
              <span>
                <Inline text={item.text} />
              </span>
            </li>
          ))}
        </ul>
      );

    case "ol": {
      let n = 0;
      let sub = 0;
      return (
        <ol className="my-2 space-y-1 text-sm">
          {block.items.map((item, i) => {
            let label: string;
            if (item.level === 0) {
              n += 1;
              sub = 0;
              label = `${n}.`;
            } else {
              sub += 1;
              label = `${String.fromCharCode(96 + Math.min(sub, 26))}.`;
            }
            return (
              <li key={i} className="flex gap-2" style={{ marginLeft: item.level * 20 }}>
                <span aria-hidden className="w-5 shrink-0 text-right text-neutral-500">
                  {label}
                </span>
                <span>
                  <Inline text={item.text} />
                </span>
              </li>
            );
          })}
        </ol>
      );
    }

    case "table":
      return (
        <div className="my-3 overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-left text-sm">
            <thead>
              <tr>
                {block.header.map((h, i) => (
                  <th
                    key={i}
                    className="border border-neutral-300 bg-indigo-50 px-3 py-2 font-semibold dark:border-neutral-700 dark:bg-indigo-950/40"
                  >
                    <Inline text={h} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td
                      key={c}
                      className="border border-neutral-300 px-3 py-2 align-top dark:border-neutral-700"
                    >
                      <Inline text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case "hr":
      return <hr className="my-4 border-neutral-200 dark:border-neutral-800" />;
  }
}

export default function MarkdownView({ markdown }: { markdown: string }) {
  const blocks = parseMarkdown(markdown);
  const firstTitleIndex = blocks.findIndex((b) => b.type === "heading" && b.level === 1);

  return (
    <article aria-label="Document preview">
      {blocks.map((block, i) => (
        <BlockView key={i} block={block} isFirstTitle={i === firstTitleIndex} />
      ))}
    </article>
  );
}
