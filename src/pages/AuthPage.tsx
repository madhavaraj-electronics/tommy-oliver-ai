import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Mail, ShieldCheck, User as UserIcon, Zap } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

const fieldClass =
  'w-full rounded-xl border border-white/[0.12] bg-navy-deep/90 px-3.5 py-3 text-sm text-ink placeholder:text-ink-faint focus:border-accent/50 focus:outline-none focus:ring-2 focus:ring-accent/20';
const labelClass = 'mb-1.5 block text-xs font-medium text-ink-muted';

export function AuthPage() {
  const { isSupabaseConfigured, signIn, signUpDirect } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isSignup = mode === 'signup';

  const switchMode = (next: 'signin' | 'signup') => {
    setMode(next);
    setError(null);
    setNotice(null);
    setPassword('');
    setShowPassword(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);

    try {
      const result = isSignup
        ? await signUpDirect({ name, email, password })
        : await signIn({ email, password });

      if (result.error) {
        setError(result.error);
      } else if (result.notice) {
        setNotice(result.notice);
      } else {
        setPassword('');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-navy-deep px-4 py-10">
      <div className="w-full max-w-md animate-fade-up">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/15 text-accent shadow-glow">
            <Zap size={28} />
          </span>
          <h1 className="mt-4 font-display text-3xl font-semibold tracking-tight text-ink">
            Tommy Oliver
          </h1>
          <p className="mt-1.5 max-w-sm text-sm text-ink-muted">
            Sign in to access your projects, tasks, planner, notes, goals, and AI assistant.
          </p>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-navy-surface/90 p-6 shadow-2xl backdrop-blur-xl sm:p-7">
          <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-navy-deep/75 p-1">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={`rounded-lg py-2.5 text-xs font-semibold transition-colors ${
                !isSignup ? 'bg-accent/20 text-accent' : 'text-ink-muted hover:text-ink'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => switchMode('signup')}
              className={`rounded-lg py-2.5 text-xs font-semibold transition-colors ${
                isSignup ? 'bg-accent/20 text-accent' : 'text-ink-muted hover:text-ink'
              }`}
            >
              Create account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {isSignup && (
              <div>
                <label htmlFor="gate-name" className={labelClass}>
                  Full name
                </label>
                <div className="relative">
                  <UserIcon
                    size={16}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint"
                  />
                  <input
                    id="gate-name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className={`${fieldClass} pl-10`}
                    autoFocus
                    required
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="gate-email" className={labelClass}>
                Email address
              </label>
              <div className="relative">
                <Mail
                  size={16}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint"
                />
                <input
                  id="gate-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className={`${fieldClass} pl-10`}
                  autoFocus={!isSignup}
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="gate-password" className={labelClass}>
                Password
              </label>
              <div className="relative">
                <Lock
                  size={16}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint"
                />
                <input
                  id="gate-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSignup ? 'At least 6 characters' : 'Enter your password'}
                  className={`${fieldClass} pl-10 pr-10`}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-faint hover:text-ink"
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {error && (
              <p className="rounded-xl border border-red-400/30 bg-red-400/10 px-3.5 py-2.5 text-xs leading-relaxed text-red-300">
                {error}
              </p>
            )}

            {notice && (
              <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
                {notice}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="mt-2 w-full rounded-xl bg-accent py-3 text-sm font-semibold text-navy-deep shadow-glow transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
            >
              {busy
                ? 'Please wait…'
                : isSignup
                ? 'Create account & continue'
                : 'Sign in to workspace'}
            </button>
          </form>

          <div className="mt-5 flex items-start gap-2 rounded-xl border border-white/[0.06] bg-navy-deep/55 px-3.5 py-3 text-[11px] leading-relaxed text-ink-faint">
            <ShieldCheck size={14} className="mt-0.5 shrink-0 text-accent" />
            <span>
              {isSupabaseConfigured
                ? 'Your session stays signed in on this browser until you log out. All workspace data is synced privately to your Supabase account.'
                : 'Preview mode: your session and hashed account stay persisted in this browser until you log out. Connect Supabase environment variables to sync across devices.'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
