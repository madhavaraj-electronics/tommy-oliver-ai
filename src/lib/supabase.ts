import {
  createClient,
  type AuthChangeEvent,
  type Session,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js';

import { enforceHttpsUrl, isSecureOriginContext } from '@/lib/security';

const rawSupabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseUrl = enforceHttpsUrl(rawSupabaseUrl);
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) as string | undefined;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

interface MockProfile {
  id: string;
  display_name: string | null;
  email: string | null;
  timezone: string;
  created_at: string;
}

interface MockAccount {
  user: User;
  passwordHash: string;
  salt: string;
}

const PREVIEW_ACCOUNTS_KEY = 'workspace_preview_accounts_v1';
const PREVIEW_PROFILES_KEY = 'workspace_preview_profiles_v1';
const PREVIEW_SESSION_KEY = 'workspace_preview_session_v1';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashPreviewPassword(password: string, saltHex: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBytes = new Uint8Array(
    saltHex.match(/.{1,2}/g)?.map((byte) => parseInt(byte, 16)) ?? []
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derived));
}

function readJsonMap<T>(storageKey: string): Map<string, T> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return new Map();
    const entries = JSON.parse(raw) as [string, T][];
    return new Map(Array.isArray(entries) ? entries : []);
  } catch {
    return new Map();
  }
}

function writeJsonMap<T>(storageKey: string, map: Map<string, T>): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(Array.from(map.entries())));
  } catch {
    // Ignore storage errors gracefully.
  }
}

function readStoredSession(): Session | null {
  try {
    const raw = localStorage.getItem(PREVIEW_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    return parsed?.user?.id ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredSession(session: Session | null): void {
  try {
    if (session) {
      localStorage.setItem(PREVIEW_SESSION_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(PREVIEW_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors gracefully.
  }
}

function createMockSupabase(): SupabaseClient {
  console.warn(
    '[Workspace] VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY not set — using persistent local preview auth store (salted PBKDF2 hashes).'
  );

  let currentSession: Session | null = readStoredSession();
  const accounts = readJsonMap<MockAccount>(PREVIEW_ACCOUNTS_KEY);
  const profiles = readJsonMap<MockProfile>(PREVIEW_PROFILES_KEY);
  const listeners = new Set<(event: AuthChangeEvent, session: Session | null) => void>();

  const notify = (event: AuthChangeEvent, session: Session | null) => {
    listeners.forEach((cb) => cb(event, session));
  };

  const buildSession = (user: User): Session => ({
    access_token: `preview-${crypto.randomUUID()}`,
    refresh_token: `preview-refresh-${crypto.randomUUID()}`,
    expires_in: 60 * 60 * 24 * 30,
    token_type: 'bearer',
    user,
  });

  const mock = {
    auth: {
      getSession: async () => {
        currentSession = readStoredSession();
        return { data: { session: currentSession }, error: null };
      },
      getUser: async () => {
        currentSession = readStoredSession();
        return { data: { user: currentSession?.user ?? null }, error: null };
      },
      onAuthStateChange: (cb: (event: AuthChangeEvent, session: Session | null) => void) => {
        listeners.add(cb);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                listeners.delete(cb);
              },
            },
          },
        };
      },
      signUp: async ({
        email,
        password,
        options,
      }: {
        email: string;
        password: string;
        options?: { data?: { display_name?: string } };
      }) => {
        const normalizedEmail = email.trim().toLowerCase();
        if (accounts.has(normalizedEmail)) {
          return {
            data: { user: null, session: null },
            error: { message: 'An account with this email already exists. Please sign in.' },
          };
        }

        const now = new Date().toISOString();
        const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
        const passwordHash = await hashPreviewPassword(password, salt);
        const displayName =
          options?.data?.display_name?.trim() || normalizedEmail.split('@')[0] || 'User';

        const user = {
          id: `user-${crypto.randomUUID()}`,
          app_metadata: {},
          user_metadata: { display_name: displayName },
          aud: 'authenticated',
          created_at: now,
          email: normalizedEmail,
        } as User;

        accounts.set(normalizedEmail, { user, passwordHash, salt });
        writeJsonMap(PREVIEW_ACCOUNTS_KEY, accounts);

        profiles.set(user.id, {
          id: user.id,
          display_name: displayName,
          email: normalizedEmail,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
          created_at: now,
        });
        writeJsonMap(PREVIEW_PROFILES_KEY, profiles);

        currentSession = buildSession(user);
        writeStoredSession(currentSession);
        notify('SIGNED_IN', currentSession);
        return { data: { user, session: currentSession }, error: null };
      },
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        const normalizedEmail = email.trim().toLowerCase();
        const account = accounts.get(normalizedEmail);
        if (!account) {
          return {
            data: { user: null, session: null },
            error: { message: 'No account found for this email yet. Switch to Create account.' },
          };
        }
        const attemptHash = await hashPreviewPassword(password, account.salt);
        if (attemptHash !== account.passwordHash) {
          return {
            data: { user: null, session: null },
            error: { message: 'Incorrect email or password.' },
          };
        }
        currentSession = buildSession(account.user);
        writeStoredSession(currentSession);
        notify('SIGNED_IN', currentSession);
        return { data: { user: account.user, session: currentSession }, error: null };
      },
      signOut: async () => {
        currentSession = null;
        writeStoredSession(null);
        notify('SIGNED_OUT', null);
        return { error: null };
      },
      resetPasswordForEmail: async () => ({ data: {}, error: null }),
      updateUser: async (attrs: { data?: { display_name?: string } }) => {
        if (currentSession?.user && attrs.data?.display_name) {
          const updatedUser = {
            ...currentSession.user,
            user_metadata: {
              ...currentSession.user.user_metadata,
              display_name: attrs.data.display_name,
            },
          } as User;
          currentSession = { ...currentSession, user: updatedUser };
          writeStoredSession(currentSession);
          const emailKey = updatedUser.email?.trim().toLowerCase();
          if (emailKey && accounts.has(emailKey)) {
            const existing = accounts.get(emailKey)!;
            accounts.set(emailKey, { ...existing, user: updatedUser });
            writeJsonMap(PREVIEW_ACCOUNTS_KEY, accounts);
          }
        }
        return { data: { user: currentSession?.user ?? null }, error: null };
      },
    },
    from: (table: string) => ({
      select: () => ({
        eq: (_col: string, val: string) => ({
          maybeSingle: async () => ({
            data: table === 'profiles' ? profiles.get(val) ?? null : null,
            error: null,
          }),
        }),
      }),
      upsert: async (values: Partial<MockProfile> & { id?: string }) => {
        if (table === 'profiles' && values.id) {
          const existing = profiles.get(values.id) ?? {
            id: values.id,
            display_name: null,
            email: null,
            timezone: 'UTC',
            created_at: new Date().toISOString(),
          };
          profiles.set(values.id, { ...existing, ...values });
          writeJsonMap(PREVIEW_PROFILES_KEY, profiles);
        }
        return { data: null, error: null };
      },
      update: (values: Partial<MockProfile>) => ({
        eq: async (_col: string, val: string) => {
          if (table === 'profiles') {
            const existing = profiles.get(val) ?? {
              id: val,
              display_name: null,
              email: null,
              timezone: 'UTC',
              created_at: new Date().toISOString(),
            };
            profiles.set(val, { ...existing, ...values });
            writeJsonMap(PREVIEW_PROFILES_KEY, profiles);
          }
          return { data: null, error: null };
        },
      }),
    }),
  };

  return mock as unknown as SupabaseClient;
}

export const supabase: SupabaseClient =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          flowType: 'pkce',
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storage:
            typeof window !== 'undefined' && isSecureOriginContext()
              ? window.localStorage
              : undefined,
        },
      })
    : createMockSupabase();
