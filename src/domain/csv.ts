import { dollarsToCents } from "./money";
import { isIsoDate } from "./dates";

export type CsvRow = {
  posted_on: string;
  description: string;
  amount_cents: number;
  category: string | null;
};

export function parseCsv(text: string): { rows: CsvRow[]; error: string | null } {
  const source = text.replace(/^\uFEFF/, "").trim();
  if (!source) return { rows: [], error: "The file is empty." };
  if (source.length > 200_000) return { rows: [], error: "CSV files are limited to 200 KB." };
  const lines = splitLines(source);
  if (lines.length < 2) return { rows: [], error: "Add a header and at least one row." };
  const header = splitRow(lines[0]).map((cell) => cell.trim().toLowerCase());
  const dateIndex = header.indexOf("date");
  const descriptionIndex = header.indexOf("description");
  const amountIndex = header.indexOf("amount");
  const categoryIndex = header.indexOf("category");
  if (dateIndex < 0 || descriptionIndex < 0 || amountIndex < 0) {
    return { rows: [], error: "The header must include date, description, and amount." };
  }
  const rows: CsvRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    if (!lines[i].trim()) continue;
    if (rows.length >= 500) return { rows: [], error: "Import up to 500 rows at a time." };
    const cells = splitRow(lines[i]);
    const posted = cells[dateIndex]?.trim() ?? "";
    const description = cells[descriptionIndex]?.trim() ?? "";
    const amount = dollarsToCents(cells[amountIndex] ?? "");
    const category = categoryIndex >= 0 ? cells[categoryIndex]?.trim() || null : null;
    if (!isIsoDate(posted) || !description || amount === null) {
      return { rows: [], error: `Row ${i + 1} needs a YYYY-MM-DD date, a description, and an amount like -12.50.` };
    }
    rows.push({ posted_on: posted, description, amount_cents: amount, category });
  }
  if (rows.length === 0) return { rows: [], error: "No data rows were found." };
  return { rows, error: null };
}

function splitLines(text: string): string[] {
  return text.split(/\r?\n/);
}

function splitRow(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}
