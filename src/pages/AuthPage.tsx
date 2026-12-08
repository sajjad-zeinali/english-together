import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { appRedirectUrl, isSupabaseConfigured, supabase } from '../lib/supabase';
import { friendlyMessage } from '../lib/errors';
import { useSession } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Field, inputClass } from '../components/ui/Field';

export type AuthMode = 'login' | 'signup' | 'forgot' | 'update';

const COPY: Record<AuthMode, { title: string; subtitle: string; submit: string }> = {
  login: { title: 'Welcome back', subtitle: 'Sign in to continue learning together.', submit: 'Sign in' },
  signup: { title: 'Create your account', subtitle: 'One account per person, please.', submit: 'Create account' },
  forgot: {
    title: 'Reset your password',
    subtitle: 'We will email you a link to choose a new password.',
    submit: 'Send reset link',
  },
  update: { title: 'Choose a new password', subtitle: 'Enter a new password for your account.', submit: 'Update password' },
};

export function AuthPage({ mode }: { mode: AuthMode }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { session } = useSession();
  const copy = COPY[mode];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setNotice('');
    if (!isSupabaseConfigured) {
      showToast('Supabase is not configured. See README.md.', 'error');
      return;
    }
    // The form uses noValidate for consistent messages, so validate before
    // sending a request with empty credentials.
    if (mode !== 'update' && !email.trim()) {
      setNotice('Enter your email address.');
      return;
    }
    if (mode === 'login' && !password) {
      setNotice('Enter your password.');
      return;
    }
    if ((mode === 'signup' || mode === 'update') && password.length < 6) {
      setNotice('Use a password of at least 6 characters.');
      return;
    }
    if ((mode === 'signup' || mode === 'update') && password !== confirmPassword) {
      setNotice('The passwords do not match.');
      return;
    }
    setBusy(true);

    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        showToast('Signed in.', 'success');
        navigate('/', { replace: true });
      } else if (mode === 'signup') {
        if (password.length < 6) {
          setNotice('Use a password of at least 6 characters.');
          return;
        }
        if (password !== confirmPassword) {
          setNotice('The passwords do not match.');
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { display_name: displayName.trim() || email.split('@')[0] },
            emailRedirectTo: appRedirectUrl(),
          },
        });
        if (error) throw error;
        if (data.session) {
          showToast('Account created.', 'success');
          navigate('/', { replace: true });
        } else {
          setNotice('Check your email and follow the confirmation link to finish signing up.');
        }
      } else if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: appRedirectUrl(),
        });
        if (error) throw error;
        setNotice('If that email is registered, a reset link is on its way.');
      } else {
        if (!session) {
          setNotice('Open the reset link from your email first, then choose a new password.');
          return;
        }
        if (password.length < 6) {
          setNotice('Use a password of at least 6 characters.');
          return;
        }
        if (password !== confirmPassword) {
          setNotice('The passwords do not match.');
          return;
        }
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        showToast('Password updated.', 'success');
        navigate('/', { replace: true });
      }
    } catch (error) {
      showToast(friendlyMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="et-auth-bg flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-7 flex items-center justify-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-sm font-bold text-white shadow-md shadow-indigo-600/25">
            ET
          </span>
          <span className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
            English Together
          </span>
        </div>

        {!isSupabaseConfigured && (
          <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
            Supabase is not configured yet. Add <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code> to <code>.env.local</code> and restart the dev server.
          </div>
        )}

        <Card key={mode} className="et-rise p-6 sm:p-7">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-300">
            Welcome
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {copy.title}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            {copy.subtitle}
          </p>

          {notice && (
            <p role="alert" className="mt-4 rounded-lg bg-indigo-50 p-3 text-sm text-indigo-900 dark:bg-indigo-950 dark:text-indigo-100">
              {notice}
            </p>
          )}

          <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
            {(mode === 'login' || mode === 'signup' || mode === 'forgot') && (
              <Field label="Email" htmlFor="auth-email">
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  className={inputClass}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </Field>
            )}

            {mode === 'signup' && (
              <Field label="Your name" htmlFor="auth-name">
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  className={inputClass}
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="How should we call you?"
                />
              </Field>
            )}

            {(mode === 'login' || mode === 'signup' || mode === 'update') && (
              <Field label="Password" htmlFor="auth-password">
                <input
                  id="auth-password"
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  className={inputClass}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </Field>
            )}

            {(mode === 'signup' || mode === 'update') && (
              <Field label="Confirm password" htmlFor="auth-confirm">
                <input
                  id="auth-confirm"
                  type="password"
                  autoComplete="new-password"
                  required
                  className={inputClass}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                />
              </Field>
            )}

            <Button type="submit" className="w-full" loading={busy}>
              {copy.submit}
            </Button>
          </form>

          <div className="mt-6 flex flex-col gap-2.5 border-t border-slate-100 pt-5 text-center text-sm text-indigo-600 dark:border-slate-800 dark:text-indigo-300">
            {mode === 'login' && (
              <>
                <Link to="/signup">Create an account</Link>
                <Link to="/join">Have an invitation code? Join a workspace</Link>
                <Link to="/forgot-password">Forgot your password?</Link>
              </>
            )}
            {mode === 'signup' && (
              <>
                <Link to="/login">Already have an account? Sign in</Link>
                <Link to="/join">Have an invitation code? Join a workspace</Link>
              </>
            )}
            {mode === 'forgot' && <Link to="/login">Back to sign in</Link>}
            {mode === 'update' && <Link to="/forgot-password">Request a new reset link</Link>}
          </div>
        </Card>
      </div>
    </div>
  );
}
