'use client';

import { formatAmount } from '@paygate/shared';
import { type ChangeEvent, useMemo, useState } from 'react';
import { Badge, Button, Card, ErrorNote, Mono, PageHeader, SelectField } from '@/components/ui';
import { api } from '@/lib/api';
import {
  type ColumnMapping,
  chunk,
  guessMapping,
  parseCsv,
  type StatementEntry,
  toStatementEntries,
} from '@/lib/csv';
import type { Tone } from '@/lib/format';
import { useAction } from '@/lib/hooks';
import type { MatchOutcome, MatchResponse, MatchResult } from '@/lib/types';

/** The API accepts this many statement lines per request. */
const LINES_PER_REQUEST = 500;
const NONE = -1;

const OUTCOME: Record<MatchOutcome, { label: string; tone: Tone; explain: string }> = {
  matched: { label: 'Marked received', tone: 'good', explain: 'Payments now marked as received' },
  already_captured: {
    label: 'Already received',
    tone: 'neutral',
    explain: 'Lines for payments that were already marked as received',
  },
  amount_mismatch: {
    label: 'Amount differs',
    tone: 'bad',
    explain: 'The reference matches a payment, but the amount does not. Nothing was changed.',
  },
  ambiguous: {
    label: 'Unclear',
    tone: 'waiting',
    explain: 'Lines that fit more than one payment. Check these by hand.',
  },
  conflict: {
    label: 'Could not apply',
    tone: 'bad',
    explain: 'A payment was found but could not be marked, e.g. its order is already paid.',
  },
  unmatched: {
    label: 'No payment',
    tone: 'neutral',
    explain: 'Credits that are not PayGate payments. This is normal.',
  },
};

interface Outcome extends MatchResult {
  entry: StatementEntry;
}

export default function ReconciliationPage() {
  const [rows, setRows] = useState<string[][]>([]);
  const [fileName, setFileName] = useState('');
  const [hasHeader, setHasHeader] = useState(true);
  const [mapping, setMapping] = useState<ColumnMapping>({
    amount: 0,
    utr: null,
    description: null,
  });
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  const { busy, error, run } = useAction();

  const header = rows[0] ?? [];
  const columnNames = header.map((name, index) =>
    hasHeader && name ? name : `Column ${index + 1}`,
  );
  const lines = useMemo(
    () => toStatementEntries(hasHeader ? rows.slice(1) : rows, mapping),
    [rows, hasHeader, mapping],
  );
  const canMatch = mapping.utr !== null || mapping.description !== null;

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    const parsed = parseCsv(await file.text());
    setRows(parsed);
    setFileName(file.name);
    setMapping(guessMapping(parsed[0] ?? []));
    setOutcomes(null);
  }

  async function match() {
    const collected = await run(async () => {
      const all: Outcome[] = [];
      // Sent in pieces, in order: an earlier line can settle what a later one matches.
      for (const piece of chunk(lines.entries, LINES_PER_REQUEST)) {
        const response = await api<MatchResponse>('/reconciliation/match', {
          method: 'POST',
          body: { entries: piece },
        });
        all.push(...response.results.map((result) => ({ ...result, entry: piece[result.index]! })));
      }
      return all;
    });
    if (collected) {
      setOutcomes(collected);
    }
  }

  const setColumn = (key: keyof ColumnMapping, value: string) => {
    const index = Number(value);
    setMapping((current) => ({
      ...current,
      [key]: key !== 'amount' && index === NONE ? null : index,
    }));
    setOutcomes(null);
  };

  return (
    <>
      <PageHeader
        title="Match bank statement"
        description="Upload your bank statement and PayGate marks as received every payment it proves. A line counts only if it identifies exactly one payment and the amount matches to the paisa."
      />

      <Card className="mb-6 space-y-4 p-4">
        <div>
          <label htmlFor="statement" className="mb-1 block text-sm font-medium">
            1. Choose your statement (CSV file)
          </label>
          <input
            id="statement"
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            onChange={loadFile}
            className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-600 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-indigo-700"
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Download it from your bank’s website as CSV. The file is read in your browser; only the
            amount, reference and description of each credit are sent.
          </p>
        </div>

        {rows.length > 0 && (
          <>
            <div>
              <p className="mb-2 text-sm font-medium">2. Tell us which column is which</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <SelectField
                  label="Amount credited (₹)"
                  value={mapping.amount}
                  onChange={(event) => setColumn('amount', event.target.value)}
                >
                  {columnNames.map((name, index) => (
                    <option key={index} value={index}>
                      {name}
                    </option>
                  ))}
                </SelectField>
                <OptionalColumn
                  label="Bank reference (UTR)"
                  value={mapping.utr}
                  names={columnNames}
                  onChange={(value) => setColumn('utr', value)}
                />
                <OptionalColumn
                  label="Description / narration"
                  value={mapping.description}
                  names={columnNames}
                  onChange={(value) => setColumn('description', value)}
                />
              </div>
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={hasHeader}
                  onChange={(event) => setHasHeader(event.target.checked)}
                />
                The first row contains column names
              </label>
            </div>

            <Preview names={columnNames} rows={(hasHeader ? rows.slice(1) : rows).slice(0, 3)} />

            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={match} disabled={busy || !canMatch || lines.entries.length === 0}>
                {busy ? 'Matching…' : `3. Match ${lines.entries.length} credits`}
              </Button>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {fileName}: {lines.entries.length} credit lines to check, {lines.skipped} other rows
                left out.
              </p>
            </div>
            {!canMatch && (
              <ErrorNote>Choose a reference column, a description column, or both.</ErrorNote>
            )}
          </>
        )}
        <ErrorNote>{error}</ErrorNote>
      </Card>

      {outcomes && <Results outcomes={outcomes} />}
    </>
  );
}

function OptionalColumn({
  label,
  value,
  names,
  onChange,
}: {
  label: string;
  value: number | null;
  names: string[];
  onChange: (value: string) => void;
}) {
  return (
    <SelectField
      label={label}
      value={value ?? NONE}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value={NONE}>Not in this file</option>
      {names.map((name, index) => (
        <option key={index} value={index}>
          {name}
        </option>
      ))}
    </SelectField>
  );
}

function Preview({ names, rows }: { names: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">First rows of the uploaded file</caption>
        <thead>
          <tr className="bg-slate-50 dark:bg-slate-900">
            {names.map((name, index) => (
              <th key={index} scope="col" className="px-2 py-1.5 font-medium whitespace-nowrap">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-t border-slate-100 dark:border-slate-800">
              {names.map((_name, index) => (
                <td key={index} className="max-w-56 truncate px-2 py-1.5">
                  {row[index]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Results({ outcomes }: { outcomes: Outcome[] }) {
  const counts = new Map<MatchOutcome, number>();
  for (const { outcome } of outcomes) {
    counts.set(outcome, (counts.get(outcome) ?? 0) + 1);
  }
  // Unmatched credits are ordinary and numerous; listing them would bury the rest.
  const notable = outcomes.filter((result) => result.outcome !== 'unmatched');

  return (
    <Card className="p-4">
      <h2 className="mb-3 text-base font-semibold">Result</h2>
      <ul className="mb-4 space-y-1.5 text-sm">
        {(Object.keys(OUTCOME) as MatchOutcome[])
          .filter((outcome) => counts.has(outcome))
          .map((outcome) => (
            <li key={outcome} className="flex flex-wrap items-baseline gap-2">
              <Badge tone={OUTCOME[outcome].tone}>
                {counts.get(outcome)} {OUTCOME[outcome].label.toLowerCase()}
              </Badge>
              <span className="text-slate-600 dark:text-slate-400">{OUTCOME[outcome].explain}</span>
            </li>
          ))}
      </ul>

      {notable.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                <th scope="col" className="py-2 pr-4 font-medium">
                  Statement line
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">
                  Amount
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  Result
                </th>
                <th scope="col" className="py-2 font-medium">
                  Payment
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {notable.map((result, index) => (
                <tr key={index}>
                  <td className="max-w-72 truncate py-2 pr-4">
                    {result.entry.utr ?? result.entry.description}
                  </td>
                  <td className="py-2 pr-4 text-right tabular-nums">
                    {formatAmount(result.entry.amount)}
                  </td>
                  <td className="py-2 pr-4">
                    <Badge tone={OUTCOME[result.outcome].tone}>
                      {OUTCOME[result.outcome].label}
                    </Badge>
                    {result.detail && (
                      <span className="mt-0.5 block text-xs text-slate-500">{result.detail}</span>
                    )}
                  </td>
                  <td className="py-2">
                    <Mono>{result.payment_id ?? '—'}</Mono>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
