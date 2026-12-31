import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';

const DEFAULT_GEMINI_MODEL = 'gemini-helium';
const DEEPSEEK_API_URL = 'https://api.deepseek.com/chat/completions';
const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';

const ALLOWED_ACTION_TYPES = new Set([
  'create_project',
  'delete_project',
  'create_task',
  'complete_task',
  'delete_task',
  'create_note',
  'delete_note',
  'create_goal',
  'delete_goal',
  'create_time_block',
  'delete_time_block',
]);

// Lightweight in-memory rate limiter (30 requests / minute per IP per warm instance).
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 30;
const rateBuckets = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (rateBuckets.get(ip) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_REQUESTS) {
    rateBuckets.set(ip, recent);
    return true;
  }
  recent.push(now);
  rateBuckets.set(ip, recent);
  return false;
}

interface IncomingMessage {
  role: 'user' | 'assistant';
  text: string;
}

interface RawProposedAction {
  id?: string;
  type?: string;
  summary?: string;
  risk?: string;
  payloadJson?: string;
}

interface SanitizedAction {
  id: string;
  type: string;
  summary: string;
  risk: 'normal' | 'high';
  payload: Record<string, unknown>;
  status: 'pending';
}

export type AIProvider = 'deepseek' | 'gemini';
export type AIProviderPreference = 'auto' | AIProvider;

export interface HandlerRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
  body?: unknown;
  ip?: string;
  socket?: { remoteAddress?: string };
}

export interface HandlerResponse {
  status: (code: number) => HandlerResponse;
  json: (data: unknown) => unknown;
  setHeader?: (name: string, value: string) => unknown;
}

function applyApiSecurityHeaders(res: HandlerResponse): void {
  res.setHeader?.('X-Content-Type-Options', 'nosniff');
  res.setHeader?.('Cache-Control', 'no-store');
  res.setHeader?.('Referrer-Policy', 'strict-origin-when-cross-origin');
}

function getHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  const raw = headers[name.toLowerCase()] ?? headers[name];
  if (Array.isArray(raw)) return raw[0];
  return typeof raw === 'string' ? raw : undefined;
}

function getClientIp(req: HandlerRequest): string {
  const forwarded = getHeader(req.headers, 'x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function normalizePreference(value: unknown): AIProviderPreference {
  const v = Array.isArray(value) ? value[0] : value;
  return v === 'gemini' || v === 'deepseek' ? v : 'auto';
}

function getGeminiModel(): string {
  const raw = process.env.GEMINI_MODEL?.trim();
  if (raw && /^gemini-[a-z0-9.-]{1,50}$/i.test(raw)) {
    return raw;
  }
  return DEFAULT_GEMINI_MODEL;
}

function getAvailableProviders(): { gemini: boolean; deepseek: boolean } {
  return {
    gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
    deepseek: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
  };
}

function buildProviderConfig(provider: AIProvider): {
  provider: AIProvider;
  model: string;
  apiKey: string;
} | null {
  if (provider === 'gemini') {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) return null;
    return { provider: 'gemini', model: getGeminiModel(), apiKey };
  }
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) return null;
  const rawModel = process.env.DEEPSEEK_MODEL?.trim();
  const model =
    rawModel === 'deepseek-reasoner' || rawModel === 'deepseek-chat'
      ? rawModel
      : DEFAULT_DEEPSEEK_MODEL;
  return { provider: 'deepseek', model, apiKey };
}

function getActiveProvider(
  preferred: AIProviderPreference = 'auto'
): { provider: AIProvider; model: string; apiKey: string } | null {
  if (preferred === 'gemini' || preferred === 'deepseek') {
    return buildProviderConfig(preferred);
  }
  return buildProviderConfig('gemini') ?? buildProviderConfig('deepseek');
}

function getGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function truncateText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.length > maxLen ? `${value.slice(0, maxLen)}…` : value;
}

function safeRecord(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as Record<string, unknown>;
}

function sanitizeWorkspaceSnapshot(raw: unknown): Record<string, unknown> {
  const input = safeRecord(raw);
  const clipList = (
    val: unknown,
    limit: number,
    mapper: (item: Record<string, unknown>) => Record<string, unknown>
  ) => {
    if (!Array.isArray(val)) return [];
    return val.slice(0, limit).map((item) => mapper(safeRecord(item)));
  };

  return {
    userName: truncateText(input.userName, 80) || 'Guest',
    today: truncateText(input.today, 20),
    dailyLimitHours: typeof input.dailyLimitHours === 'number' ? input.dailyLimitHours : 8,
    projects: clipList(input.projects, 50, (p) => ({
      id: truncateText(p.id, 64),
      name: truncateText(p.name, 120),
      description: truncateText(p.description, 300),
      status: truncateText(p.status, 30),
      priority: truncateText(p.priority, 30),
      category: truncateText(p.category, 60),
      progress: typeof p.progress === 'number' ? p.progress : 0,
      dueDate: truncateText(p.dueDate, 20),
    })),
    tasks: clipList(input.tasks, 100, (t) => ({
      id: truncateText(t.id, 64),
      title: truncateText(t.title, 160),
      description: truncateText(t.description, 240),
      projectId: truncateText(t.projectId, 64),
      status: truncateText(t.status, 30),
      done: Boolean(t.done),
      priority: truncateText(t.priority, 20),
      dueDate: truncateText(t.dueDate, 20),
      estimatedMinutes: typeof t.estimatedMinutes === 'number' ? t.estimatedMinutes : 0,
      recurrence: truncateText(t.recurrence, 20),
      subtasksDone: typeof t.subtasksDone === 'number' ? t.subtasksDone : 0,
      subtasksTotal: typeof t.subtasksTotal === 'number' ? t.subtasksTotal : 0,
    })),
    timeBlocks: clipList(input.timeBlocks, 60, (b) => ({
      id: truncateText(b.id, 64),
      title: truncateText(b.title, 120),
      date: truncateText(b.date, 20),
      startTime: truncateText(b.startTime, 10),
      endTime: truncateText(b.endTime, 10),
      kind: truncateText(b.kind, 20),
      completed: Boolean(b.completed),
    })),
    notes: clipList(input.notes, 50, (n) => ({
      id: truncateText(n.id, 64),
      title: truncateText(n.title, 120),
      category: truncateText(n.category, 50),
      projectId: truncateText(n.projectId, 64),
      pinned: Boolean(n.pinned),
      excerpt: truncateText(n.excerpt, 300),
      updatedAt: truncateText(n.updatedAt, 32),
    })),
    goals: clipList(input.goals, 40, (g) => ({
      id: truncateText(g.id, 64),
      title: truncateText(g.title, 120),
      status: truncateText(g.status, 24),
      progress: typeof g.progress === 'number' ? g.progress : 0,
      target: truncateText(g.target, 40),
      category: truncateText(g.category, 40),
    })),
    habits: clipList(input.habits, 40, (h) => ({
      id: truncateText(h.id, 64),
      name: truncateText(h.name, 100),
      streak: typeof h.streak === 'number' ? h.streak : 0,
      weekDone: typeof h.weekDone === 'number' ? h.weekDone : 0,
    })),
    routines: clipList(input.routines, 30, (r) => ({
      name: truncateText(r.name, 100),
      timeOfDay: truncateText(r.timeOfDay, 20),
      startTime: truncateText(r.startTime, 10),
      stepsDone: typeof r.stepsDone === 'number' ? r.stepsDone : 0,
      stepsTotal: typeof r.stepsTotal === 'number' ? r.stepsTotal : 0,
    })),
    studyActivities: clipList(input.studyActivities, 30, (s) => ({
      subject: truncateText(s.subject, 80),
      topic: truncateText(s.topic, 120),
      minutesDone: typeof s.minutesDone === 'number' ? s.minutesDone : 0,
      minutesTarget: typeof s.minutesTarget === 'number' ? s.minutesTarget : 0,
      status: truncateText(s.status, 24),
      dueDate: truncateText(s.dueDate, 20),
    })),
    responsibilities: clipList(input.responsibilities, 30, (r) => ({
      title: truncateText(r.title, 120),
      area: truncateText(r.area, 30),
      frequency: truncateText(r.frequency, 20),
      nextDue: truncateText(r.nextDue, 20),
      done: Boolean(r.done),
      priority: truncateText(r.priority, 20),
    })),
    reminders: clipList(input.reminders, 30, (r) => ({
      title: truncateText(r.title, 120),
      date: truncateText(r.date, 20),
      time: truncateText(r.time, 10),
      category: truncateText(r.category, 30),
      completed: Boolean(r.completed),
    })),
  };
}

function buildSystemInstruction(
  snapshot: Record<string, unknown>,
  verifiedEmail: string | null
): string {
  const userLabel = verifiedEmail
    ? `${String(snapshot.userName)} (${verifiedEmail})`
    : String(snapshot.userName);
  return [
    'You are the built-in AI assistant inside Tommy Oliver, a personal life and project workspace.',
    `Current authorized user: ${userLabel}. Today is ${String(snapshot.today || new Date().toISOString().slice(0, 10))}.`,
    'Your capabilities:',
    '- Understand natural-language requests clearly and concisely.',
    '- Summarize projects accurately using only the provided workspace data.',
    '- Analyze pending and overdue tasks, highlighting blockers, workload, and priorities.',
    '- Suggest realistic daily priorities respecting the user daily focus cap (dailyLimitHours).',
    '- Create structured project plans with clear phases, tasks, timelines, and milestones.',
    '- Generate crisp weekly summaries covering projects, tasks, focus blocks, study time, habits, and notes.',
    '- Answer questions strictly using the authorized user workspace data below. Never invent fake projects, tasks, notes, or numbers.',
    'Critical safety and confirmation rules:',
    '- NEVER claim you already created, modified, completed, or deleted any record.',
    '- Whenever the user explicitly asks to create, complete, or delete a project, task, note, goal, or time block, put the proposed operation(s) in `pendingActions` and ask the user to confirm using the confirmation buttons shown below your reply.',
    '- Only emit actions for these exact types: create_project, delete_project, create_task, complete_task, delete_task, create_note, delete_note, create_goal, delete_goal, create_time_block, delete_time_block.',
    '- Mark delete actions with risk="high". Mark create/complete actions with risk="normal".',
    '- For delete/complete actions, always reference the exact `id` from the authorized workspace data. If no matching item exists, explain that and leave `pendingActions` empty.',
    '- Required `payloadJson` JSON string shapes:',
    '  - create_project: {"name":"...","description":"...","status":"planning|active|paused|done","priority":"low|medium|high|urgent","category":"...","dueDate":"YYYY-MM-DD or empty","progress":0}',
    '  - delete_project: {"id":"exact-project-id","name":"..."}',
    '  - create_task: {"title":"...","description":"...","projectId":"existing-id or empty","status":"todo|in_progress|done","priority":"high|medium|low","dueDate":"YYYY-MM-DD or empty","estimatedMinutes":60,"recurrence":"none|daily|weekly|monthly"}',
    '  - complete_task: {"id":"exact-task-id","title":"..."}',
    '  - delete_task: {"id":"exact-task-id","title":"..."}',
    '  - create_note: {"title":"...","body":"...","category":"Documentation|Planning|Work|Ideas|Meeting|Study|Personal|General","projectId":"existing-id or empty","tags":[],"pinned":false}',
    '  - delete_note: {"id":"exact-note-id","title":"..."}',
    '  - create_goal: {"title":"...","description":"...","category":"Personal|Health|Career|Finance|Learning|Product","status":"active","targetDate":"YYYY-MM-DD or empty","target":"...","milestones":["step 1","step 2"]}',
    '  - delete_goal: {"id":"exact-goal-id","title":"..."}',
    '  - create_time_block: {"title":"...","date":"YYYY-MM-DD","startTime":"HH:MM","endTime":"HH:MM","kind":"deep|work|study|health|personal|break","notes":"..."}',
    '  - delete_time_block: {"id":"exact-block-id","title":"..."}',
    '- Keep responses friendly, clear, and well-structured using short headings or bullet points (use plain markdown style like **bold** and `- bullet`). Display times in 12-hour AM/PM format (e.g., 9:00 AM – 10:30 AM) inside `reply`, while keeping `HH:MM` 24-hour format inside `payloadJson`.',
    '- If the workspace is currently empty, acknowledge that clearly and offer helpful next steps (such as proposing a project plan with ready-to-confirm items).',
    '- Always respond with a single valid JSON object matching this exact shape (no markdown code fences around the JSON):',
    '  {"reply":"string","pendingActions":[{"id":"string","type":"string","summary":"string","risk":"normal|high","payloadJson":"JSON string"}]}',
    '- Set `pendingActions` to `[]` when no create, complete, or delete action is requested.',
    '',
    'Authorized user workspace snapshot (JSON):',
    JSON.stringify(snapshot),
  ].join('\n');
}

function sanitizeProposedActions(raw: unknown): SanitizedAction[] {
  if (!Array.isArray(raw)) return [];
  const actions: SanitizedAction[] = [];
  for (const entry of raw.slice(0, 8)) {
    const item = entry as RawProposedAction;
    if (!item || typeof item !== 'object') continue;
    if (typeof item.type !== 'string' || !ALLOWED_ACTION_TYPES.has(item.type)) continue;
    const summary = truncateText(item.summary, 240).trim();
    if (!summary) continue;

    let payload: Record<string, unknown> = {};
    if (typeof item.payloadJson === 'string' && item.payloadJson.trim()) {
      try {
        const parsed = JSON.parse(item.payloadJson);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          payload = parsed as Record<string, unknown>;
        } else {
          continue;
        }
      } catch {
        continue;
      }
    }

    const isHighRisk = item.type.startsWith('delete_') || item.risk === 'high';
    actions.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.slice(0, 64) : crypto.randomUUID(),
      type: item.type,
      summary,
      risk: isHighRisk ? 'high' : 'normal',
      payload,
      status: 'pending',
    });
  }
  return actions;
}

function normalizeHttpsSupabaseUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    // Block loopback and link-local/private metadata addresses on server-side verification fetch.
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return null;
    }
    if (parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
    }
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

async function verifyBearerTokenIfConfigured(authHeader: string | undefined): Promise<{
  ok: boolean;
  email: string | null;
}> {
  const rawSupabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL)?.trim();
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY)?.trim();

  // In preview environments without Supabase credentials configured, allow local preview testing.
  if (!rawSupabaseUrl || !supabaseAnonKey) {
    return { ok: true, email: null };
  }

  if (!authHeader) {
    return { ok: false, email: null };
  }

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return { ok: false, email: null };
  const token = match[1].trim();
  if (!token) return { ok: false, email: null };

  const supabaseUrl = normalizeHttpsSupabaseUrl(rawSupabaseUrl);
  if (!supabaseUrl) return { ok: false, email: null };

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey,
      },
    });
    if (!res.ok) return { ok: false, email: null };
    const data = (await res.json()) as { email?: string };
    return { ok: true, email: typeof data.email === 'string' ? data.email : null };
  } catch {
    return { ok: false, email: null };
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function createInteractionWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['interactions']['create']>[0]
) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await ai.interactions.create(params);
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      const retryable =
        status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
      if (!retryable || attempt === 2) throw err;
      await sleep(500 * Math.pow(2, attempt));
    }
  }
  throw lastError;
}

class ProviderHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function callDeepSeekWithRetry(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  messages: IncomingMessage[];
}): Promise<string> {
  const body: Record<string, unknown> = {
    model: params.model,
    messages: [
      { role: 'system', content: params.systemInstruction },
      ...params.messages.map((m) => ({ role: m.role, content: m.text })),
    ],
    stream: false,
  };
  if (params.model === 'deepseek-chat') {
    body.response_format = { type: 'json_object' };
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 45_000);
      let response: globalThis.Response;
      try {
        response = await fetch(DEEPSEEK_API_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${params.apiKey}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!response.ok) {
        const errBody = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        const errMsg = errBody?.error?.message || `DeepSeek request failed (${response.status}).`;
        const retryable =
          response.status === 429 ||
          response.status === 500 ||
          response.status === 502 ||
          response.status === 503 ||
          response.status === 504;
        if (retryable && attempt < 2) {
          await sleep(500 * Math.pow(2, attempt));
          continue;
        }
        throw new ProviderHttpError(response.status, errMsg);
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return data.choices?.[0]?.message?.content?.trim() || '';
    } catch (err) {
      lastError = err;
      if (err instanceof ProviderHttpError) throw err;
      if (attempt === 2) throw err;
      await sleep(500 * Math.pow(2, attempt));
    }
  }
  throw lastError;
}

function mapProviderError(provider: AIProvider, err: unknown): { status: number; message: string } {
  const status = (err as { status?: number })?.status;
  const rawMessage = err instanceof Error ? err.message : 'AI request failed.';

  if (provider === 'deepseek') {
    if (status === 401) {
      return {
        status: 401,
        message: 'The DeepSeek API key appears invalid. Please check DEEPSEEK_API_KEY in your server environment variables.',
      };
    }
    if (status === 402) {
      return {
        status: 402,
        message: 'Your DeepSeek account has insufficient balance. Please add credits to your DeepSeek account.',
      };
    }
    if (status === 429) {
      return {
        status: 429,
        message: 'DeepSeek rate limit reached. Please wait a moment and try again.',
      };
    }
    if (status === 400 || status === 403 || status === 404) {
      return {
        status: 502,
        message: 'DeepSeek rejected the request. Please verify DEEPSEEK_API_KEY and DEEPSEEK_MODEL in your server environment variables.',
      };
    }
    return {
      status: 502,
      message: 'Unable to reach DeepSeek right now. Please try again in a moment.',
    };
  }

  if (status === 400 && rawMessage.toLowerCase().includes('api_key')) {
    return {
      status: 400,
      message: 'The Gemini API key appears invalid. Please check GEMINI_API_KEY in your server environment variables.',
    };
  }
  if (status === 403 || rawMessage.toLowerCase().includes('permission_denied')) {
    return {
      status: 403,
      message: 'Access to the AI model was denied. Please check GEMINI_API_KEY in your server environment variables.',
    };
  }
  if (status === 429 || rawMessage.toLowerCase().includes('resource_exhausted')) {
    return {
      status: 429,
      message: 'AI rate limit reached. Please wait a moment and try again.',
    };
  }
  if (status === 404) {
    return {
      status: 502,
      message: 'The configured AI model is currently unavailable. Please try again shortly.',
    };
  }
  return {
    status: 502,
    message: 'Unable to reach the AI assistant right now. Please try again in a moment.',
  };
}

export function handleAssistantStatus(req: HandlerRequest, res: HandlerResponse): void {
  applyApiSecurityHeaders(res);
  if (req.method && req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  const preferred = normalizePreference(req.query?.preferred);
  const active = getActiveProvider(preferred);
  const availableProviders = getAvailableProviders();
  res.status(200).json({
    configured: Boolean(active),
    provider: active?.provider ?? null,
    model: active?.model ?? (preferred === 'deepseek' ? DEFAULT_DEEPSEEK_MODEL : getGeminiModel()),
    availableProviders,
  });
}

export async function handleAssistantChat(
  req: HandlerRequest,
  res: HandlerResponse
): Promise<void> {
  applyApiSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const clientIp = getClientIp(req);
  if (isRateLimited(clientIp)) {
    res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
    return;
  }

  const authCheck = await verifyBearerTokenIfConfigured(getHeader(req.headers, 'authorization'));
  if (!authCheck.ok) {
    res.status(401).json({ error: 'Your session could not be verified. Please sign in again.' });
    return;
  }

  const body = safeRecord(req.body);
  const preferred = normalizePreference(body.preferredProvider);
  const active = getActiveProvider(preferred);
  if (!active) {
    const secretName = preferred === 'deepseek' ? 'DEEPSEEK_API_KEY' : 'GEMINI_API_KEY';
    res.status(503).json({
      error:
        preferred === 'auto'
          ? 'No AI API key is configured on the server yet. Add GEMINI_API_KEY in your host environment variables (Vercel Project Settings > Environment Variables, or AI Studio Settings > Secrets) and redeploy.'
          : `${secretName} is not configured on the server yet. Add it in your host environment variables and redeploy.`,
    });
    return;
  }

  const rawMessages = body.messages;
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
    res.status(400).json({ error: 'Please send at least one message.' });
    return;
  }

  const messages: IncomingMessage[] = [];
  for (const msg of rawMessages.slice(-20)) {
    const m = safeRecord(msg);
    const role = m.role === 'assistant' ? 'assistant' : m.role === 'user' ? 'user' : null;
    const text = typeof m.text === 'string' ? m.text.trim() : '';
    if (!role || !text) continue;
    messages.push({ role, text: truncateText(text, 4000) });
  }

  if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
    res.status(400).json({ error: 'The latest message must be a non-empty user message.' });
    return;
  }

  const snapshot = sanitizeWorkspaceSnapshot(body.workspaceContext);
  const systemInstruction = buildSystemInstruction(snapshot, authCheck.email);

  const inputTranscript = messages
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
    .join('\n\n');

  try {
    let rawOutput = '';

    if (active.provider === 'deepseek') {
      rawOutput = await callDeepSeekWithRetry({
        apiKey: active.apiKey,
        model: active.model,
        systemInstruction,
        messages,
      });
    } else {
      const ai = getGeminiClient(active.apiKey);
      const interaction = await createInteractionWithRetry(ai, {
        model: active.model,
        input: inputTranscript,
        system_instruction: systemInstruction,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: {
                type: 'string',
                description:
                  'Clear, helpful natural-language response grounded in the authorized workspace data.',
              },
              pendingActions: {
                type: 'array',
                description:
                  'Optional proposed mutations that require explicit user confirmation before executing.',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    type: { type: 'string' },
                    summary: { type: 'string' },
                    risk: { type: 'string' },
                    payloadJson: { type: 'string' },
                  },
                  required: ['id', 'type', 'summary', 'risk', 'payloadJson'],
                },
              },
            },
            required: ['reply', 'pendingActions'],
          },
        },
      });
      rawOutput = interaction.output_text?.trim() || '';
    }

    if (!rawOutput) {
      res.status(502).json({ error: 'The AI returned an empty response. Please try again.' });
      return;
    }

    const cleanedOutput = rawOutput
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();

    let replyText = rawOutput;
    let actions: SanitizedAction[] = [];

    try {
      const parsed = JSON.parse(cleanedOutput) as { reply?: unknown; pendingActions?: unknown };
      if (typeof parsed.reply === 'string' && parsed.reply.trim()) {
        replyText = parsed.reply.trim();
      }
      actions = sanitizeProposedActions(parsed.pendingActions);
    } catch {
      actions = [];
    }

    res.status(200).json({
      reply: replyText,
      actions,
      provider: active.provider,
    });
  } catch (err) {
    const mapped = mapProviderError(active.provider, err);
    res.status(mapped.status).json({ error: mapped.message });
  }
}
