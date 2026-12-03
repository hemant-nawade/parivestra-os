import { useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { Button, Input, Label } from '@/components/form';
import { ErrorBox } from '@/components/ui';

export default function Login() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [info, setInfo] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo('');
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: name } },
        });
        if (error) throw error;
        if (!data.session) setInfo('Account ban gaya. Email confirm karke sign in karo.');
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <div className="w-full max-w-sm rounded-xl border border-line bg-white p-6">
        <div className="mb-5 flex items-center gap-2.5">
          <span className="h-[30px] w-[30px] rounded-lg bg-accent" />
          <div>
            <div className="text-[15px] font-bold tracking-tight text-navy">Parivestra OS</div>
            <div className="text-[11px] text-muted">People and agents moving revenue to target</div>
          </div>
        </div>

        <form onSubmit={submit} className="flex flex-col gap-3">
          {mode === 'signup' && (
            <div>
              <Label>FULL NAME</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
          )}
          <div>
            <Label>EMAIL</Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </div>
          <div>
            <Label>PASSWORD</Label>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            />
          </div>
          {error !== null && <ErrorBox error={error} />}
          {info && <p className="rounded-lg bg-ok/10 p-2.5 text-[11.5px] text-ok">{info}</p>}
          <Button type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </Button>
        </form>

        <p className="mt-4 text-center text-[11.5px] text-muted">
          {mode === 'signin' ? 'Naya account?' : 'Account hai?'}{' '}
          <button
            type="button"
            className="font-semibold text-navy hover:underline"
            onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}
          >
            {mode === 'signin' ? 'Sign up' : 'Sign in'}
          </button>
        </p>
        {mode === 'signup' && (
          <p className="mt-2 text-center text-[10.5px] text-muted">Pehla account automatically admin banta hai.</p>
        )}
      </div>
    </div>
  );
}
