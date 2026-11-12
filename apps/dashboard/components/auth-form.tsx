'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { session } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { Button, Card, ErrorNote, Field } from './ui';

/** The sign-in and sign-up forms, which differ only by one field and their wording. */
export function AuthForm({ intent }: { intent: 'login' | 'signup' }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const signingUp = intent === 'signup';

  async function submit(event: FormEvent) {
    event.preventDefault();
    const credentials = signingUp ? { name, email, password } : { email, password };
    const result = await run(() => session.signIn(intent, credentials));
    if (result) {
      router.replace('/');
      router.refresh();
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-8">
      <p className="mb-6 text-center text-2xl font-semibold text-slate-900 dark:text-white">
        PayGate
      </p>
      <Card className="p-6">
        <h1 className="mb-4 text-lg font-semibold">
          {signingUp ? 'Create your account' : 'Sign in'}
        </h1>
        <form onSubmit={submit} className="space-y-4">
          {signingUp && (
            <Field
              label="Business name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="organization"
              required
              hint="Shown to your customers when they pay."
            />
          )}
          <Field
            label="Email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />
          <Field
            label="Password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={signingUp ? 'new-password' : 'current-password'}
            minLength={signingUp ? 10 : undefined}
            required
            hint={signingUp ? 'At least 10 characters.' : undefined}
          />
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? 'Please wait…' : signingUp ? 'Create account' : 'Sign in'}
          </Button>
        </form>
      </Card>
      <p className="mt-4 text-center text-sm text-slate-600 dark:text-slate-400">
        {signingUp ? 'Already have an account? ' : 'New to PayGate? '}
        <Link
          href={signingUp ? '/login' : '/signup'}
          className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
        >
          {signingUp ? 'Sign in' : 'Create an account'}
        </Link>
      </p>
    </main>
  );
}
