import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { readChatThreads } from '@/lib/assistant';
import type {
  ChatThread,
  Goal,
  Habit,
  Reminder,
  Responsibility,
  Routine,
  StudyActivity,
  Task,
  TimeBlock,
} from '@/types';

export interface UserPreferences {
  notifications: boolean;
  weeklyDigest: boolean;
  aiMemory: boolean;
  assistantHistoryOpen: boolean;
  sidebarCollapsed: boolean;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  notifications: true,
  weeklyDigest: false,
  aiMemory: true,
  assistantHistoryOpen: true,
  sidebarCollapsed: false,
};

export interface UserWorkspaceSnapshot {
  tasks: Task[];
  timeBlocks: TimeBlock[];
  routines: Routine[];
  studyActivities: StudyActivity[];
  responsibilities: Responsibility[];
  reminders: Reminder[];
  habits: Habit[];
  goals: Goal[];
  chatThreads: ChatThread[];
  dailyLimitHours: number;
  preferences: UserPreferences;
}

interface WorkspaceStateRow {
  user_id: string;
  email: string | null;
  tasks: Task[] | null;
  time_blocks: TimeBlock[] | null;
  routines: Routine[] | null;
  study_activities: StudyActivity[] | null;
  responsibilities: Responsibility[] | null;
  reminders: Reminder[] | null;
  habits: Habit[] | null;
  goals: Goal[] | null;
  chat_threads: ChatThread[] | null;
  daily_limit_hours: number | null;
  preferences: Partial<UserPreferences> | null;
}

const LOCAL_STATE_PREFIX = 'workspace_state_v2_';

export function emptyWorkspaceSnapshot(): UserWorkspaceSnapshot {
  return {
    tasks: [],
    timeBlocks: [],
    routines: [],
    studyActivities: [],
    responsibilities: [],
    reminders: [],
    habits: [],
    goals: [],
    chatThreads: [],
    dailyLimitHours: 8,
    preferences: { ...DEFAULT_USER_PREFERENCES },
  };
}

function getLocalStateKey(userId: string): string {
  return `${LOCAL_STATE_PREFIX}${userId}`;
}

function clampDailyLimit(hours: unknown): number {
  const num = Number(hours);
  return Number.isFinite(num) && num >= 4 && num <= 12 ? Math.round(num) : 8;
}

function normalizePreferences(raw: unknown): UserPreferences {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<UserPreferences>) : {};
  return {
    notifications:
      typeof obj.notifications === 'boolean'
        ? obj.notifications
        : DEFAULT_USER_PREFERENCES.notifications,
    weeklyDigest:
      typeof obj.weeklyDigest === 'boolean'
        ? obj.weeklyDigest
        : DEFAULT_USER_PREFERENCES.weeklyDigest,
    aiMemory:
      typeof obj.aiMemory === 'boolean' ? obj.aiMemory : DEFAULT_USER_PREFERENCES.aiMemory,
    assistantHistoryOpen:
      typeof obj.assistantHistoryOpen === 'boolean'
        ? obj.assistantHistoryOpen
        : DEFAULT_USER_PREFERENCES.assistantHistoryOpen,
    sidebarCollapsed:
      typeof obj.sidebarCollapsed === 'boolean'
        ? obj.sidebarCollapsed
        : DEFAULT_USER_PREFERENCES.sidebarCollapsed,
  };
}

function safeArray<T>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

function readLocalWorkspaceState(userId: string): UserWorkspaceSnapshot | null {
  try {
    const raw = localStorage.getItem(getLocalStateKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserWorkspaceSnapshot>;
    return {
      tasks: safeArray<Task>(parsed.tasks),
      timeBlocks: safeArray<TimeBlock>(parsed.timeBlocks),
      routines: safeArray<Routine>(parsed.routines),
      studyActivities: safeArray<StudyActivity>(parsed.studyActivities),
      responsibilities: safeArray<Responsibility>(parsed.responsibilities),
      reminders: safeArray<Reminder>(parsed.reminders),
      habits: safeArray<Habit>(parsed.habits),
      goals: safeArray<Goal>(parsed.goals),
      chatThreads: safeArray<ChatThread>(parsed.chatThreads),
      dailyLimitHours: clampDailyLimit(parsed.dailyLimitHours),
      preferences: normalizePreferences(parsed.preferences),
    };
  } catch {
    return null;
  }
}

export function writeLocalWorkspaceState(userId: string, snapshot: UserWorkspaceSnapshot): void {
  try {
    localStorage.setItem(getLocalStateKey(userId), JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors gracefully.
  }
}

function mapRowToSnapshot(row: WorkspaceStateRow): UserWorkspaceSnapshot {
  return {
    tasks: safeArray<Task>(row.tasks),
    timeBlocks: safeArray<TimeBlock>(row.time_blocks),
    routines: safeArray<Routine>(row.routines),
    studyActivities: safeArray<StudyActivity>(row.study_activities),
    responsibilities: safeArray<Responsibility>(row.responsibilities),
    reminders: safeArray<Reminder>(row.reminders),
    habits: safeArray<Habit>(row.habits),
    goals: safeArray<Goal>(row.goals),
    chatThreads: safeArray<ChatThread>(row.chat_threads),
    dailyLimitHours: clampDailyLimit(row.daily_limit_hours),
    preferences: normalizePreferences(row.preferences),
  };
}

function readLegacyPerUserState(userId: string): Partial<UserWorkspaceSnapshot> {
  const readList = <T,>(name: string): T[] => {
    try {
      const raw = localStorage.getItem(`workspace_${name}_${userId}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  };
  return {
    tasks: readList<Task>('tasks'),
    timeBlocks: readList<TimeBlock>('time_blocks'),
    routines: readList<Routine>('routines'),
    studyActivities: readList<StudyActivity>('study'),
    responsibilities: readList<Responsibility>('responsibilities'),
    reminders: readList<Reminder>('reminders'),
    habits: readList<Habit>('habits'),
    goals: readList<Goal>('goals'),
    chatThreads: readChatThreads(userId),
  };
}

function hasAnyData(snapshot: Partial<UserWorkspaceSnapshot>): boolean {
  return Boolean(
    snapshot.tasks?.length ||
      snapshot.timeBlocks?.length ||
      snapshot.routines?.length ||
      snapshot.studyActivities?.length ||
      snapshot.responsibilities?.length ||
      snapshot.reminders?.length ||
      snapshot.habits?.length ||
      snapshot.goals?.length ||
      snapshot.chatThreads?.length
  );
}

export async function loadUserWorkspaceState(
  userId: string,
  email: string
): Promise<{ snapshot: UserWorkspaceSnapshot; syncError: string | null }> {
  const localCache = readLocalWorkspaceState(userId);

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from('user_workspace_state')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (error) {
        return {
          snapshot: localCache ?? emptyWorkspaceSnapshot(),
          syncError: error.message,
        };
      }

      if (data) {
        const snapshot = mapRowToSnapshot(data as WorkspaceStateRow);
        writeLocalWorkspaceState(userId, snapshot);
        return { snapshot, syncError: null };
      }

      // First login with no DB row yet: seed cleanly from any user-scoped local state, or empty.
      const legacy = readLegacyPerUserState(userId);
      const initial: UserWorkspaceSnapshot =
        localCache ??
        (hasAnyData(legacy) ? { ...emptyWorkspaceSnapshot(), ...legacy } : emptyWorkspaceSnapshot());

      writeLocalWorkspaceState(userId, initial);
      await saveUserWorkspaceState(userId, email, initial);
      return { snapshot: initial, syncError: null };
    } catch (err) {
      return {
        snapshot: localCache ?? emptyWorkspaceSnapshot(),
        syncError: err instanceof Error ? err.message : 'Could not restore workspace from database.',
      };
    }
  }

  // Preview mode (no Supabase env vars): strictly scoped to authenticated preview user.
  if (localCache) {
    return { snapshot: localCache, syncError: null };
  }
  const legacy = readLegacyPerUserState(userId);
  const initial: UserWorkspaceSnapshot = hasAnyData(legacy)
    ? { ...emptyWorkspaceSnapshot(), ...legacy }
    : emptyWorkspaceSnapshot();
  writeLocalWorkspaceState(userId, initial);
  return { snapshot: initial, syncError: null };
}

export async function saveUserWorkspaceState(
  userId: string,
  email: string,
  snapshot: UserWorkspaceSnapshot
): Promise<{ error: string | null }> {
  writeLocalWorkspaceState(userId, snapshot);

  if (!isSupabaseConfigured) {
    return { error: null };
  }

  try {
    const { error } = await supabase.from('user_workspace_state').upsert({
      user_id: userId,
      email: email || null,
      tasks: snapshot.tasks,
      time_blocks: snapshot.timeBlocks,
      routines: snapshot.routines,
      study_activities: snapshot.studyActivities,
      responsibilities: snapshot.responsibilities,
      reminders: snapshot.reminders,
      habits: snapshot.habits,
      goals: snapshot.goals,
      chat_threads: snapshot.chatThreads,
      daily_limit_hours: clampDailyLimit(snapshot.dailyLimitHours),
      preferences: snapshot.preferences,
    });
    return { error: error ? error.message : null };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to sync workspace to database.' };
  }
}
