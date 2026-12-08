import type { PDFPageProxy } from "pdfjs-dist";

/** A piece of reflowable text. Reader view shows these in order. */
export interface Block {
  type: "heading" | "paragraph";
  text: string;
  page: number;
}

/** One visual line of text on the page. */
interface Line {
  text: string;
  x: number;
  endX: number;
  y: number;
  size: number;
}

/** Fraction of the page height at the top and bottom treated as header/footer and dropped. */
const MARGIN_BAND = 0.07;

/**
 * Turns one page's positioned text fragments into headings and paragraphs.
 * Spike heuristics, tuned later on real textbooks: fragments are kept in PDF.js's own
 * order (usually reading order), grouped into lines by baseline, then into paragraphs by
 * spacing, indentation and line length.
 */
export async function extractPageBlocks(page: PDFPageProxy): Promise<Block[]> {
  const content = await page.getTextContent();
  const [, yMin, , yMax] = page.view;
  const band = (yMax - yMin) * MARGIN_BAND;

  const lines = groupIntoLines(content.items).filter(
    (line) => line.text.length > 0 && line.y < yMax - band && line.y > yMin + band,
  );
  if (lines.length === 0) return [];

  const bodySize = mostCommonSize(lines);
  const bodyLines = lines.filter((line) => Math.abs(line.size - bodySize) < 0.5);
  const leftMargin = Math.min(...bodyLines.map((line) => line.x));
  const rightEdge = Math.max(...bodyLines.map((line) => line.endX));

  const blocks: Block[] = [];
  let previous: Line | null = null;
  let previousWasHeading = false;
  let current: Block | null = null;

  for (const line of lines) {
    const isHeading = line.size >= bodySize * 1.15 && line.text.length <= 150;
    const pitch: number = previous ? previous.y - line.y : 0;

    let startsNew: boolean;
    if (!previous || !current) {
      startsNew = true;
    } else if (isHeading || previousWasHeading) {
      // Consecutive heading lines of one size are a single wrapped heading.
      startsNew = !(isHeading && previousWasHeading && Math.abs(line.size - previous.size) < 0.5 && pitch > 0 && pitch < line.size * 1.8);
    } else {
      startsNew =
        pitch <= 0 || // jumped back up the page (next column, sidebar)
        pitch > bodySize * 1.7 || // extra vertical gap
        line.x > leftMargin + bodySize * 0.9 || // first-line indent
        Math.abs(line.size - previous.size) > 0.5 || // different type size
        (previous.endX < rightEdge - bodySize * 3 && /[.!?:"”’)]$/.test(previous.text)); // short last line
    }

    if (startsNew) {
      current = { type: isHeading ? "heading" : "paragraph", text: line.text, page: page.pageNumber };
      blocks.push(current);
    } else if (current) {
      current.text = joinLines(current.text, line.text);
    }
    previous = line;
    previousWasHeading = isHeading;
  }
  return blocks;
}

function groupIntoLines(items: readonly unknown[]): Line[] {
  const lines: Line[] = [];
  let current: Line | null = null;

  for (const item of items as Array<{ str?: string; transform?: number[]; width?: number; hasEOL?: boolean }>) {
    if (item.str === undefined || !item.transform) continue; // marked-content markers carry no text
    if (item.str === "") {
      if (item.hasEOL) current = null;
      continue;
    }
    const size = Math.hypot(item.transform[0], item.transform[1]);
    const x = item.transform[4];
    const y = item.transform[5];
    const width = item.width ?? 0;

    if (current && Math.abs(y - current.y) <= Math.max(size, current.size) * 0.5) {
      const gap = x - current.endX;
      const needsSpace = gap > size * 0.2 && !current.text.endsWith(" ") && !item.str.startsWith(" ");
      current.text += (needsSpace ? " " : "") + item.str;
      current.endX = x + width;
      current.size = Math.max(current.size, size);
    } else {
      current = { text: item.str, x, endX: x + width, y, size };
      lines.push(current);
    }
    if (item.hasEOL) current = null;
  }

  for (const line of lines) line.text = line.text.replace(/\s+/g, " ").trim();
  return lines;
}

/** The type size that covers the most characters on the page, i.e. the body text. */
function mostCommonSize(lines: Line[]): number {
  const counts = new Map<number, number>();
  for (const line of lines) {
    const size = Math.round(line.size * 2) / 2;
    counts.set(size, (counts.get(size) ?? 0) + line.text.length);
  }
  let best = lines[0].size;
  let bestCount = 0;
  for (const [size, count] of counts) {
    if (count > bestCount) {
      best = size;
      bestCount = count;
    }
  }
  return best;
}

/** Joins two lines of one paragraph, rejoining a word that was hyphenated at the line break. */
function joinLines(first: string, next: string): string {
  if (/[A-Za-zÀ-ɏ]-$/.test(first) && /^[a-z]/.test(next)) return first.slice(0, -1) + next;
  return `${first} ${next}`;
}
