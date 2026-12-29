import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type {
  AssistantPendingAction,
  ChatMessage,
  ChatThread,
  Goal,
  Habit,
  Note,
  Project,
  Reminder,
  Responsibility,
  Routine,
  StudyActivity,
  Task,
  TimeBlock,
} from '@/types';

const CHAT_THREADS_PREFIX = 'workspace_ai_chats_';

export function getChatStorageKey(ownerId: string): string {
  return `${CHAT_THREADS_PREFIX}${ownerId}`;
}

export function createThread(userId: string, title = 'New conversation'): ChatThread {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    userId,
    title,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function readChatThreads(ownerId: string): ChatThread[] {
  const raw = localStorage.getItem(getChatStorageKey(ownerId));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as ChatThread[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((t) => t && typeof t.id === 'string' && Array.isArray(t.messages));
  } catch {
    return [];
  }
}

export function writeChatThreads(ownerId: string, threads: ChatThread[]): void {
  localStorage.setItem(getChatStorageKey(ownerId), JSON.stringify(threads));
}

export function deriveThreadTitle(firstMessage: string): string {
  const cleaned = firstMessage.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'New conversation';
  return cleaned.length > 42 ? `${cleaned.slice(0, 42)}…` : cleaned;
}

export interface WorkspaceSnapshotInput {
  userName: string;
  today: string;
  dailyLimitHours: number;
  projects: Project[];
  tasks: Task[];
  timeBlocks: TimeBlock[];
  notes: Note[];
  goals: Goal[];
  habits: Habit[];
  routines: Routine[];
  studyActivities: StudyActivity[];
  responsibilities: Responsibility[];
  reminders: Reminder[];
}

export function buildWorkspaceSnapshot(input: WorkspaceSnapshotInput): Record<string, unknown> {
  return {
    userName: input.userName,
    today: input.today,
    dailyLimitHours: input.dailyLimitHours,
    projects: input.projects.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      status: p.status,
      priority: p.priority,
      category: p.category,
      progress: p.progress,
      dueDate: p.dueDate,
    })),
    tasks: input.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      projectId: t.projectId,
      status: t.status,
      done: t.done,
      priority: t.priority,
      dueDate: t.dueDate,
      estimatedMinutes: t.estimatedMinutes,
      recurrence: t.recurrence,
      subtasksDone: t.subtasks.filter((s) => s.done).length,
      subtasksTotal: t.subtasks.length,
    })),
    timeBlocks: input.timeBlocks.map((b) => ({
      id: b.id,
      title: b.title,
      date: b.date,
      startTime: b.startTime,
      endTime: b.endTime,
      kind: b.kind,
      completed: b.completed,
    })),
    notes: input.notes.map((n) => ({
      id: n.id,
      title: n.title,
      category: n.category || n.tag,
      projectId: n.projectId,
      pinned: n.pinned,
      excerpt: n.body.slice(0, 300),
      updatedAt: n.updatedAt,
    })),
    goals: input.goals.map((g) => ({
      id: g.id,
      title: g.title,
      status: g.status,
      progress: g.progress,
      target: g.targetDate || g.target,
      category: g.category || 'Personal',
    })),
    habits: input.habits.map((h) => ({
      id: h.id,
      name: h.name,
      streak: h.streak,
      weekDone: h.week.filter(Boolean).length,
    })),
    routines: input.routines.map((r) => ({
      name: r.name,
      timeOfDay: r.timeOfDay,
      startTime: r.startTime,
      stepsDone: r.steps.filter((s) => s.done).length,
      stepsTotal: r.steps.length,
    })),
    studyActivities: input.studyActivities.map((s) => ({
      subject: s.subject,
      topic: s.topic,
      minutesDone: s.minutesDone,
      minutesTarget: s.minutesTarget,
      status: s.status,
      dueDate: s.dueDate,
    })),
    responsibilities: input.responsibilities.map((r) => ({
      title: r.title,
      area: r.area,
      frequency: r.frequency,
      nextDue: r.nextDue,
      done: r.done,
      priority: r.priority,
    })),
    reminders: input.reminders.map((r) => ({
      title: r.title,
      date: r.date,
      time: r.time,
      category: r.category,
      completed: r.completed,
    })),
  };
}

export type AIProviderPreference = 'auto' | 'gemini' | 'deepseek';

const PROVIDER_PREF_KEY = 'assistant_preferred_provider';

export function getPreferredAIProvider(): AIProviderPreference {
  const raw = localStorage.getItem(PROVIDER_PREF_KEY);
  return raw === 'gemini' || raw === 'deepseek' ? raw : 'auto';
}

export function setPreferredAIProvider(pref: AIProviderPreference): void {
  localStorage.setItem(PROVIDER_PREF_KEY, pref);
}

export interface AssistantStatus {
  configured: boolean;
  provider?: 'deepseek' | 'gemini' | null;
  model?: string;
  availableProviders: {
    gemini: boolean;
    deepseek: boolean;
  };
}

export async function fetchAssistantStatus(
  preferred: AIProviderPreference = getPreferredAIProvider()
): Promise<AssistantStatus> {
  try {
    const query = preferred && preferred !== 'auto' ? `?preferred=${encodeURIComponent(preferred)}` : '';
    const res = await fetch(`/api/assistant/status${query}`);
    if (!res.ok) {
      return {
        configured: false,
        provider: null,
        availableProviders: { gemini: false, deepseek: false },
      };
    }
    const data = (await res.json()) as {
      configured?: boolean;
      provider?: 'deepseek' | 'gemini' | null;
      model?: string;
      availableProviders?: { gemini?: boolean; deepseek?: boolean };
    };
    return {
      configured: Boolean(data.configured),
      provider: data.provider ?? null,
      model: data.model,
      availableProviders: {
        gemini: Boolean(data.availableProviders?.gemini),
        deepseek: Boolean(data.availableProviders?.deepseek),
      },
    };
  } catch {
    return {
      configured: false,
      provider: null,
      availableProviders: { gemini: false, deepseek: false },
    };
  }
}

export async function sendAssistantMessage(params: {
  messages: ChatMessage[];
  workspaceContext: Record<string, unknown>;
  preferredProvider?: AIProviderPreference;
}): Promise<{ reply: string; actions: AssistantPendingAction[]; provider?: 'deepseek' | 'gemini' }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (isSupabaseConfigured) {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Proceed without bearer header if session read fails.
    }
  }

  const res = await fetch('/api/assistant/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      messages: params.messages
        .filter((m) => !m.error)
        .slice(-20)
        .map((m) => ({ role: m.role, text: m.text })),
      workspaceContext: params.workspaceContext,
      preferredProvider: params.preferredProvider ?? getPreferredAIProvider(),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    reply?: string;
    actions?: AssistantPendingAction[];
    provider?: 'deepseek' | 'gemini';
    error?: string;
  };

  if (!res.ok) {
    throw new Error(data.error || 'The AI assistant could not process your request.');
  }

  if (typeof data.reply !== 'string' || !data.reply.trim()) {
    throw new Error('Received an empty response from the AI assistant.');
  }

  return {
    reply: data.reply,
    actions: Array.isArray(data.actions) ? data.actions : [],
    provider: data.provider,
  };
}
