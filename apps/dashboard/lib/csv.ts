import { isValidAmount, parseMajorUnits } from '@paygate/shared';

/**
 * Reads a bank statement export so its credit lines can be matched to payments.
 * Every bank lays its file out differently, so nothing here assumes a layout:
 * the merchant says which column is which.
 */

const DELIMITERS = [',', ';', '\t'] as const;

/** Picks the separator that splits the first line into the most columns. */
function detectDelimiter(text: string): string {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  let best: string = DELIMITERS[0];
  let bestCount = 0;
  for (const delimiter of DELIMITERS) {
    const count = firstLine.split(delimiter).length;
    if (count > bestCount) {
      best = delimiter;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Parses delimited text into rows of cells. Handles quoted cells, including
 * separators, line breaks and doubled quotes inside them. Blank lines are dropped.
 */
export function parseCsv(text: string): string[][] {
  const input = text.replace(/^﻿/, '');
  const delimiter = detectDelimiter(input);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  const endCell = () => {
    row.push(cell.trim());
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some((value) => value !== '')) {
      rows.push(row);
    }
    row = [];
  };

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (char === delimiter) {
      endCell();
    } else if (char === '\n') {
      endRow();
    } else if (char !== '\r') {
      cell += char;
    }
  }
  endRow();
  return rows;
}

export interface ColumnMapping {
  /** Index of the column holding the amount credited, in rupees. */
  amount: number;
  /** Index of the column holding the bank reference number, if the file has one. */
  utr: number | null;
  /** Index of the column holding the narration, if the file has one. */
  description: number | null;
}

export interface StatementEntry {
  amount: number;
  utr?: string;
  description?: string;
}

export interface StatementLines {
  entries: StatementEntry[];
  /** Rows left out: debits, blank amounts, totals, and other non-credit lines. */
  skipped: number;
}

const UTR = /^[A-Za-z0-9]{10,22}$/;

/** Turns the rows of a statement into the lines the API matches against payments. */
export function toStatementEntries(rows: string[][], mapping: ColumnMapping): StatementLines {
  const entries: StatementEntry[] = [];
  let skipped = 0;

  for (const row of rows) {
    const amount = parseMajorUnits(row[mapping.amount] ?? '');
    const utrCell = mapping.utr === null ? '' : (row[mapping.utr] ?? '').replace(/\s/g, '');
    const description = mapping.description === null ? '' : (row[mapping.description] ?? '');
    const utr = UTR.test(utrCell) ? utrCell : undefined;

    // A line is usable only if it is a credit and carries something to match on.
    if (amount === null || !isValidAmount(amount) || (!utr && description === '')) {
      skipped++;
      continue;
    }
    entries.push({
      amount,
      ...(utr ? { utr } : {}),
      ...(description ? { description: description.slice(0, 500) } : {}),
    });
  }
  return { entries, skipped };
}

/** Guesses which column is which from the header row, to save the merchant some clicks. */
export function guessMapping(header: string[]): ColumnMapping {
  const find = (pattern: RegExp) => {
    const index = header.findIndex((name) => pattern.test(name));
    return index === -1 ? null : index;
  };
  return {
    amount: find(/credit|deposit/i) ?? find(/amount/i) ?? 0,
    utr: find(/utr|ref|rrn|chq|cheque/i),
    description: find(/narration|description|particular|remark|detail/i),
  };
}

/** Splits a list into pieces no larger than `size`. */
export function chunk<Item>(items: Item[], size: number): Item[][] {
  const pieces: Item[][] = [];
  for (let start = 0; start < items.length; start += size) {
    pieces.push(items.slice(start, start + size));
  }
  return pieces;
}
