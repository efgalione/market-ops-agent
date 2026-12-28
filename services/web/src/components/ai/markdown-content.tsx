import * as React from "react";

import { cn } from "cn";

interface MarkdownContentProps {
  content: string;
  className?: string;
}

type Alignment = "left" | "center" | "right";

function isSafeHref(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Order: inline code, markdown link, bold (** or __), strikethrough (~~), italic (* or _)
  const pattern =
    /(`[^`\n]+`)|(\[([^\]]+)\]\(([^)\s]+(?:\([^)]*\)[^)\s]*)?)\))|(\*\*([^*]+)\*\*)|(__([^_]+)__)|(~~([^~]+)~~)|(\*([^*\n]+)\*)|((?:^|[^\w])_([^_\n]+)_(?=[^\w]|$))/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIndex = 0;

  while ((match = pattern.exec(text)) !== null) {
    const matchStart = match.index;
    let adjustedStart = matchStart;
    let leadingChar = "";

    // For boundary-aware _italic_, group 13 includes the optional leading non-word char
    if (match[13] !== undefined && match[13].startsWith("_") === false) {
      leadingChar = match[13].slice(0, 1);
      adjustedStart += 1;
    }

    if (adjustedStart > lastIndex) {
      nodes.push(text.slice(lastIndex, adjustedStart));
    }

    const key = `${keyPrefix}-${tokenIndex++}`;

    if (match[1] !== undefined) {
      // Inline code
      nodes.push(
        <code
          key={key}
          className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em] text-foreground break-words"
        >
          {match[1].slice(1, -1)}
        </code>
      );
    } else if (match[2] !== undefined) {
      // Link [label](url)
      const label = match[3] ?? "";
      const href = match[4] ?? "";
      if (isSafeHref(href)) {
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            className="font-medium text-primary underline underline-offset-2 break-all hover:opacity-80"
          >
            {renderInline(label, `${key}-link`)}
          </a>
        );
      } else {
        nodes.push(match[2]);
      }
    } else if (match[5] !== undefined || match[7] !== undefined) {
      // Bold **...** or __...__
      const inner = match[6] ?? match[8] ?? "";
      nodes.push(
        <strong key={key} className="font-semibold text-foreground">
          {renderInline(inner, `${key}-b`)}
        </strong>
      );
    } else if (match[9] !== undefined) {
      // Strikethrough ~~...~~
      const inner = match[10] ?? "";
      nodes.push(
        <del key={key} className="text-muted-foreground">
          {renderInline(inner, `${key}-s`)}
        </del>
      );
    } else if (match[11] !== undefined) {
      // Italic *...*
      const inner = match[12] ?? "";
      nodes.push(
        <em key={key} className="italic">
          {renderInline(inner, `${key}-i`)}
        </em>
      );
    } else if (match[13] !== undefined) {
      // Italic _..._
      const inner = match[14] ?? "";
      if (leadingChar) {
        // Already emitted before adjustedStart? No, adjustedStart skipped leadingChar,
        // so emit leadingChar if adjustedStart > matchStart and it wasn't in slice.
        // Actually slice(lastIndex, adjustedStart) already included leadingChar!
      }
      nodes.push(
        <em key={key} className="italic">
          {renderInline(inner, `${key}-iu`)}
        </em>
      );
    }

    lastIndex = matchStart + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  const withoutOuterPipes = trimmed.replace(/^\|/, "").replace(/\|$/, "");
  return withoutOuterPipes.split("|").map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|") && !trimmed.includes("-")) {
    return false;
  }
  const cells = splitTableRow(trimmed);
  return (
    cells.length > 0 &&
    cells.every((cell) => /^:?-{3,}:?$/.test(cell))
  );
}

function parseTableAlignments(line: string): Alignment[] {
  return splitTableRow(line).map((cell) => {
    if (cell.startsWith(":") && cell.endsWith(":")) {
      return "center";
    }
    if (cell.endsWith(":")) {
      return "right";
    }
    return "left";
  });
}

function alignmentClass(align: Alignment | undefined): string {
  switch (align) {
    case "center":
      return "text-center";
    case "right":
      return "text-right";
    default:
      return "text-left";
  }
}

const HEADING_RE = /^(#{1,6})\s+(.+)$/;
const HR_RE = /^(-{3,}|\*{3,}|_{3,})$/;
const UL_RE = /^\s*[-*•]\s+(.+)$/;
const OL_RE = /^\s*\d+[.)]\s+(.+)$/;
const BLOCKQUOTE_RE = /^>\s?(.*)$/;
const FENCE_RE = /^```(.*)$/;

function isBlockStarter(line: string, nextLine: string | undefined): boolean {
  const trimmed = line.trim();
  if (!trimmed) {
    return true;
  }
  if (
    FENCE_RE.test(trimmed) ||
    HEADING_RE.test(trimmed) ||
    HR_RE.test(trimmed) ||
    UL_RE.test(line) ||
    OL_RE.test(line) ||
    BLOCKQUOTE_RE.test(trimmed)
  ) {
    return true;
  }
  if (
    trimmed.includes("|") &&
    nextLine !== undefined &&
    isTableSeparatorLine(nextLine)
  ) {
    return true;
  }
  return false;
}

function MarkdownContent({ content, className }: MarkdownContentProps) {
  const normalized = content.replace(/\r\n?/g, "\n");
  if (!normalized.trim()) {
    return null;
  }

  const lines = normalized.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockIndex = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const key = `block-${blockIndex++}`;

    // Fenced code block
    const fenceMatch = FENCE_RE.exec(trimmed);
    if (fenceMatch) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_RE.test((lines[i] ?? "").trim())) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      if (i < lines.length) {
        i += 1; // consume closing fence
      }
      blocks.push(
        <pre
          key={key}
          className="w-full overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // Heading
    const headingMatch = HEADING_RE.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 2;
      const text = headingMatch[2] ?? "";
      if (level <= 2) {
        blocks.push(
          <h3
            key={key}
            className="pt-1 text-base font-semibold tracking-tight text-foreground first:pt-0"
          >
            {renderInline(text, key)}
          </h3>
        );
      } else {
        blocks.push(
          <h4
            key={key}
            className="pt-1 text-sm font-semibold text-foreground first:pt-0"
          >
            {renderInline(text, key)}
          </h4>
        );
      }
      i += 1;
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(trimmed)) {
      blocks.push(<hr key={key} className="border-border" />);
      i += 1;
      continue;
    }

    // Table (header + separator + rows)
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1] ?? "")
    ) {
      const headers = splitTableRow(line);
      const alignments = parseTableAlignments(lines[i + 1] ?? "");
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length) {
        const rowLine = lines[i] ?? "";
        if (!rowLine.trim() || !rowLine.includes("|")) {
          break;
        }
        rows.push(splitTableRow(rowLine));
        i += 1;
      }

      blocks.push(
        <div
          key={key}
          className="w-full overflow-x-auto rounded-lg border border-border bg-background/50"
        >
          <table className="w-full min-w-max border-collapse text-xs sm:text-sm">
            <thead className="bg-muted/70 text-foreground">
              <tr>
                {headers.map((header, colIdx) => (
                  <th
                    key={`${key}-th-${colIdx}`}
                    scope="col"
                    className={cn(
                      "border-b border-border px-3 py-2 font-semibold whitespace-nowrap",
                      alignmentClass(alignments[colIdx])
                    )}
                  >
                    {renderInline(header, `${key}-th-${colIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {rows.map((row, rowIdx) => (
                <tr key={`${key}-tr-${rowIdx}`}>
                  {headers.map((_, colIdx) => (
                    <td
                      key={`${key}-td-${rowIdx}-${colIdx}`}
                      className={cn(
                        "px-3 py-2 align-top text-foreground",
                        alignmentClass(alignments[colIdx])
                      )}
                    >
                      {renderInline(
                        row[colIdx] ?? "",
                        `${key}-td-${rowIdx}-${colIdx}`
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (BLOCKQUOTE_RE.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const quoteMatch = BLOCKQUOTE_RE.exec((lines[i] ?? "").trim());
        if (!quoteMatch) {
          break;
        }
        quoteLines.push(quoteMatch[1] ?? "");
        i += 1;
      }
      blocks.push(
        <blockquote
          key={key}
          className="border-l-2 border-primary/50 pl-3 text-muted-foreground"
        >
          {quoteLines.map((qLine, qIdx) => (
            <React.Fragment key={`${key}-q-${qIdx}`}>
              {qIdx > 0 ? <br /> : null}
              {renderInline(qLine, `${key}-q-${qIdx}`)}
            </React.Fragment>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (UL_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const ulMatch = UL_RE.exec(lines[i] ?? "");
        if (!ulMatch) {
          break;
        }
        items.push(ulMatch[1] ?? "");
        i += 1;
      }
      blocks.push(
        <ul key={key} className="list-disc space-y-1.5 pl-5">
          {items.map((item, idx) => (
            <li key={`${key}-li-${idx}`} className="leading-relaxed">
              {renderInline(item, `${key}-li-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (OL_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const olMatch = OL_RE.exec(lines[i] ?? "");
        if (!olMatch) {
          break;
        }
        items.push(olMatch[1] ?? "");
        i += 1;
      }
      blocks.push(
        <ol key={key} className="list-decimal space-y-1.5 pl-5">
          {items.map((item, idx) => (
            <li key={`${key}-ol-${idx}`} className="leading-relaxed">
              {renderInline(item, `${key}-ol-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    const paragraphLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i] ?? "";
      if (
        paragraphLines.length > 0 &&
        isBlockStarter(current, lines[i + 1])
      ) {
        break;
      }
      paragraphLines.push(current);
      i += 1;
    }

    blocks.push(
      <p key={key} className="leading-relaxed break-words">
        {paragraphLines.map((pLine, pIdx) => (
          <React.Fragment key={`${key}-p-${pIdx}`}>
            {pIdx > 0 ? <br /> : null}
            {renderInline(pLine, `${key}-p-${pIdx}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return (
    <div
      data-slot="markdown-content"
      className={cn("min-w-0 space-y-2.5 text-sm break-words", className)}
    >
      {blocks}
    </div>
  );
}

export { MarkdownContent };
export type { MarkdownContentProps };
