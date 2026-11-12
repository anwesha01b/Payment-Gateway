import { describe, expect, it } from 'vitest';
import { chunk, guessMapping, parseCsv, toStatementEntries } from './csv';

describe('parseCsv', () => {
  it('splits rows and cells and trims them', () => {
    expect(parseCsv('Date, Narration ,Credit\n01/11/26,UPI/4123,499.50\n')).toEqual([
      ['Date', 'Narration', 'Credit'],
      ['01/11/26', 'UPI/4123', '499.50'],
    ]);
  });

  it('keeps separators, line breaks and quotes that are inside quoted cells', () => {
    const text = 'a,"1,299.00","line one\nline two","say ""hi"""\r\nb,2,3,4';
    expect(parseCsv(text)).toEqual([
      ['a', '1,299.00', 'line one\nline two', 'say "hi"'],
      ['b', '2', '3', '4'],
    ]);
  });

  it('detects semicolon and tab separated files', () => {
    expect(parseCsv('a;b;c\n1;2;3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('drops blank lines and a leading byte-order mark', () => {
    expect(parseCsv('﻿a,b\n\n,\n1,2\n\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('returns nothing for empty input', () => {
    expect(parseCsv('')).toEqual([]);
  });
});

describe('toStatementEntries', () => {
  const mapping = { amount: 3, utr: 1, description: 2 };

  it('converts rupees to paise and keeps the reference and narration', () => {
    const rows = [['01/11/26', '412345678901', 'UPI/412345678901/ravi@ybl', '1,299.00']];
    expect(toStatementEntries(rows, mapping)).toEqual({
      entries: [{ amount: 129900, utr: '412345678901', description: 'UPI/412345678901/ravi@ybl' }],
      skipped: 0,
    });
  });

  it('skips debits, totals and anything without a usable credit amount', () => {
    const rows = [
      ['01/11/26', '412345678901', 'UPI credit', '500.00'],
      ['02/11/26', '412345678902', 'ATM withdrawal', ''],
      ['03/11/26', '', 'Closing balance', 'n/a'],
      ['04/11/26', '412345678903', 'Refund reversal', '-200.00'],
      ['05/11/26', '412345678904', 'Too small', '0.50'],
    ];
    const result = toStatementEntries(rows, mapping);
    expect(result.entries).toHaveLength(1);
    expect(result.skipped).toBe(4);
  });

  it('drops a reference that cannot be one, but keeps the line if it has a narration', () => {
    const rows = [['01/11/26', 'N/A', 'NEFT-RAVI-9A33XWu170gUtm8k', '500']];
    expect(toStatementEntries(rows, mapping).entries).toEqual([
      { amount: 50000, description: 'NEFT-RAVI-9A33XWu170gUtm8k' },
    ]);
  });

  it('skips a line with nothing to match on', () => {
    const rows = [['01/11/26', '', '', '500']];
    expect(toStatementEntries(rows, mapping)).toEqual({ entries: [], skipped: 1 });
  });

  it('works when the file has no reference or no narration column', () => {
    const rows = [['412345678901', '500', 'UPI credit']];
    expect(toStatementEntries(rows, { amount: 1, utr: 0, description: null }).entries).toEqual([
      { amount: 50000, utr: '412345678901' },
    ]);
    expect(toStatementEntries(rows, { amount: 1, utr: null, description: 2 }).entries).toEqual([
      { amount: 50000, description: 'UPI credit' },
    ]);
  });
});

describe('guessMapping', () => {
  it('recognises common bank column names', () => {
    const header = ['Date', 'Narration', 'Chq./Ref.No.', 'Withdrawal Amt.', 'Deposit Amt.'];
    expect(guessMapping(header)).toEqual({ amount: 4, utr: 2, description: 1 });
  });

  it('prefers a credit column over a general amount column', () => {
    expect(guessMapping(['Amount', 'Credit', 'UTR', 'Particulars'])).toEqual({
      amount: 1,
      utr: 2,
      description: 3,
    });
  });

  it('falls back to the first column and no optional columns', () => {
    expect(guessMapping(['A', 'B'])).toEqual({ amount: 0, utr: null, description: null });
  });
});

describe('chunk', () => {
  it('splits a list into pieces of at most the given size', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 2)).toEqual([]);
  });
});
