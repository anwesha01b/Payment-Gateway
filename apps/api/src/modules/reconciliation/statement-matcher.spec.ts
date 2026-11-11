import { extractClues } from './statement-matcher.js';

describe('extractClues', () => {
  it('uses the utr column, upper-cased', () => {
    expect(extractClues({ amount: 100, utr: 'hdfcn52026111' })).toEqual({
      utrs: ['HDFCN52026111'],
      references: [],
    });
  });

  it('finds the bank reference inside a UPI narration', () => {
    const clues = extractClues({
      amount: 100,
      description: 'UPI/412345678901/Order INV-42/ravi@ybl/HDFC BANK',
    });
    expect(clues.utrs).toEqual(['412345678901']);
  });

  it('finds the payment reference whatever the separators or letter case', () => {
    const clues = extractClues({
      amount: 100,
      description: 'NEFT-ICICN12026111100001-RAVI KUMAR-9A33XWU170GUTM8K',
    });
    expect(clues.references).toEqual(['9A33XWU170GUTM8K']);
    // A 16-character word is also a plausible bank reference, so it is tried as both.
    expect(clues.utrs).toEqual(['ICICN12026111100001', '9A33XWU170GUTM8K']);
  });

  it('ignores words too short or too long to be a reference', () => {
    expect(extractClues({ amount: 100, description: 'UPI 12345 ravi@ybl' })).toEqual({
      utrs: [],
      references: [],
    });
    expect(extractClues({ amount: 100, description: 'X'.repeat(23) }).utrs).toEqual([]);
  });

  it('does not repeat a value that appears in both the column and the narration', () => {
    const clues = extractClues({
      amount: 100,
      utr: '412345678901',
      description: 'UPI/412345678901/x',
    });
    expect(clues.utrs).toEqual(['412345678901']);
  });

  it('copes with an entry that has no description', () => {
    expect(extractClues({ amount: 100 })).toEqual({ utrs: [], references: [] });
  });
});
