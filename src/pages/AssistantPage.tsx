import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Bot,
  Loader2,
  MessageSquare,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { MessageText } from '@/components/assistant/MessageText';
import { ConfirmActionCard } from '@/components/assistant/ConfirmActionCard';
import { useAuth } from '@/context/AuthContext';
import { useProjects } from '@/context/ProjectsContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import {
  buildWorkspaceSnapshot,
  createThread,
  deriveThreadTitle,
  fetchAssistantStatus,
  sendAssistantMessage,
} from '@/lib/assistant';
import { toISODate } from '@/lib/workspaceData';
import type {
  AssistantPendingAction,
  ChatMessage,
  ChatThread,
  GoalStatus,
  ProjectPriority,
  ProjectStatus,
  TaskPriority,
  TaskRecurrence,
  TaskStatus,
  TimeBlockKind,
} from '@/types';

const QUICK_PROMPTS = [
  'Summarize my projects',
  'Analyze my pending and overdue tasks',
  'Suggest my daily priorities',
  'Generate a weekly summary',
  'Create a project plan for launching a personal blog',
];

const PROJECT_COLORS = ['#2dd4bf', '#38bdf8', '#a78bfa', '#f59e0b', '#fb7185', '#34d399'];

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function asProjectStatus(value: unknown): ProjectStatus {
  const v = asString(value);
  return v === 'planning' || v === 'active' || v === 'paused' || v === 'done' ? v : 'planning';
}

function asProjectPriority(value: unknown): ProjectPriority {
  const v = asString(value);
  return v === 'low' || v === 'medium' || v === 'high' || v === 'urgent' ? v : 'medium';
}

function asTaskStatus(value: unknown): TaskStatus {
  const v = asString(value);
  return v === 'todo' || v === 'in_progress' || v === 'done' ? v : 'todo';
}

function asTaskPriority(value: unknown): TaskPriority {
  const v = asString(value);
  return v === 'high' || v === 'medium' || v === 'low' ? v : 'medium';
}

function asTaskRecurrence(value: unknown): TaskRecurrence {
  const v = asString(value);
  return v === 'none' || v === 'daily' || v === 'weekly' || v === 'monthly' ? v : 'none';
}

function asGoalStatus(value: unknown): GoalStatus {
  const v = asString(value);
  return v === 'active' || v === 'achieved' || v === 'paused' ? v : 'active';
}

function asTimeBlockKind(value: unknown): TimeBlockKind {
  const v = asString(value);
  return v === 'deep' || v === 'work' || v === 'study' || v === 'health' || v === 'personal' || v === 'break'
    ? v
    : 'work';
}

function isValidISODate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isValidTime24h(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function formatThreadTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const today = toISODate(new Date());
  if (toISODate(date) === today) {
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function AssistantPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { userId, displayName } = useAuth();
  const { projects, createProject, deleteProject } = useProjects();
  const {
    ownerId,
    tasks,
    createTask,
    setTaskStatus,
    deleteTask,
    timeBlocks,
    dailyLimitHours,
    createTimeBlock,
    deleteTimeBlock,
    notes,
    createNote,
    deleteNote,
    goals,
    createGoal,
    deleteGoal,
    habits,
    routines,
    studyActivities,
    responsibilities,
    reminders,
    chatThreads,
    updateChatThreads,
    preferences,
    updatePreferences,
  } = useWorkspace();

  const chatOwnerId = userId || ownerId;
  const threads = chatThreads;
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const desktopHistoryOpen = preferences.assistantHistoryOpen;
  const [confirmDeleteThreadId, setConfirmDeleteThreadId] = useState<string | null>(null);

  const toggleDesktopHistory = (next: boolean) => {
    updatePreferences({ assistantHistoryOpen: next });
  };
  const [apiStatus, setApiStatus] = useState<{
    checked: boolean;
    configured: boolean;
    provider: 'deepseek' | 'gemini' | null;
  }>({
    checked: false,
    configured: false,
    provider: null,
  });

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Check server-side AI configuration status.
  useEffect(() => {
    let active = true;
    fetchAssistantStatus().then((status) => {
      if (active) {
        setApiStatus({
          checked: true,
          configured: status.configured,
          provider: status.provider ?? null,
        });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Optional one-time prompt prefill from Dashboard links.
  useEffect(() => {
    const promptParam = searchParams.get('prompt');
    if (promptParam) {
      setInput(promptParam);
      const next = new URLSearchParams(searchParams);
      next.delete('prompt');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const sortedThreads = useMemo(
    () => [...threads].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [threads]
  );

  // Select the most recent restored conversation automatically once loaded.
  useEffect(() => {
    if (!activeThreadId && sortedThreads.length > 0) {
      setActiveThreadId(sortedThreads[0].id);
    } else if (activeThreadId && !sortedThreads.some((t) => t.id === activeThreadId)) {
      setActiveThreadId(sortedThreads[0]?.id ?? null);
    }
  }, [activeThreadId, sortedThreads]);

  const activeThread = useMemo(
    () => sortedThreads.find((t) => t.id === activeThreadId) ?? null,
    [sortedThreads, activeThreadId]
  );

  const messages = useMemo(() => activeThread?.messages ?? [], [activeThread]);

  // Auto-scroll to latest message.
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending, activeThreadId]);

  const persistThreads = (updater: (prev: ChatThread[]) => ChatThread[]) => {
    updateChatThreads(updater);
  };

  const handleNewChat = () => {
    const thread = createThread(chatOwnerId);
    persistThreads((prev) => [thread, ...prev]);
    setActiveThreadId(thread.id);
    setConfirmDeleteThreadId(null);
    setHistoryOpen(false);
    setInput('');
  };

  const handleDeleteThread = (threadId: string) => {
    persistThreads((prev) => {
      const remaining = prev
        .filter((t) => t.id !== threadId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      if (activeThreadId === threadId) {
        setActiveThreadId(remaining[0]?.id ?? null);
      }
      return remaining;
    });
    setConfirmDeleteThreadId(null);
  };

  const updateActionState = (
    threadId: string,
    messageId: string,
    actionId: string,
    patch: Partial<AssistantPendingAction>
  ) => {
    const now = new Date().toISOString();
    persistThreads((prev) =>
      prev.map((thread) => {
        if (thread.id !== threadId) return thread;
        return {
          ...thread,
          updatedAt: now,
          messages: thread.messages.map((msg) => {
            if (msg.id !== messageId || !msg.actions) return msg;
            return {
              ...msg,
              actions: msg.actions.map((act) => (act.id === actionId ? { ...act, ...patch } : act)),
            };
          }),
        };
      })
    );
  };

  const executeProposedAction = async (
    threadId: string,
    messageId: string,
    action: AssistantPendingAction
  ) => {
    if (busyActionId || action.status !== 'pending') return;
    setBusyActionId(action.id);
    const p = action.payload ?? {};

    try {
      switch (action.type) {
        case 'create_project': {
          const name = asString(p.name);
          if (!name) throw new Error('Project name is missing.');
          const dueRaw = asString(p.dueDate);
          await createProject({
            name,
            description: asString(p.description),
            status: asProjectStatus(p.status),
            priority: asProjectPriority(p.priority),
            category: asString(p.category, 'General'),
            color: PROJECT_COLORS[projects.length % PROJECT_COLORS.length],
            progress: typeof p.progress === 'number' ? Math.min(100, Math.max(0, Math.round(p.progress))) : 0,
            dueDate: isValidISODate(dueRaw) ? dueRaw : '',
          });
          break;
        }
        case 'delete_project': {
          const id = asString(p.id);
          if (!id || !projects.some((proj) => proj.id === id)) {
            throw new Error('Matching project was not found.');
          }
          await deleteProject(id);
          break;
        }
        case 'create_task': {
          const title = asString(p.title);
          if (!title) throw new Error('Task title is missing.');
          const rawProjectId = asString(p.projectId);
          const validProjectId = projects.some((proj) => proj.id === rawProjectId) ? rawProjectId : '';
          const dueRaw = asString(p.dueDate);
          const estimatedRaw = typeof p.estimatedMinutes === 'number' ? p.estimatedMinutes : 30;
          createTask({
            title,
            description: asString(p.description),
            projectId: validProjectId,
            status: asTaskStatus(p.status),
            priority: asTaskPriority(p.priority),
            dueDate: isValidISODate(dueRaw) ? dueRaw : '',
            estimatedMinutes: Math.max(15, Math.min(480, Math.round(estimatedRaw))),
            recurrence: asTaskRecurrence(p.recurrence),
            tags: [],
            subtasks: [],
          });
          break;
        }
        case 'complete_task': {
          const id = asString(p.id);
          if (!id || !tasks.some((t) => t.id === id)) {
            throw new Error('Matching task was not found.');
          }
          setTaskStatus(id, 'done');
          break;
        }
        case 'delete_task': {
          const id = asString(p.id);
          if (!id || !tasks.some((t) => t.id === id)) {
            throw new Error('Matching task was not found.');
          }
          deleteTask(id);
          break;
        }
        case 'create_note': {
          const title = asString(p.title);
          if (!title) throw new Error('Note title is missing.');
          const rawProjectId = asString(p.projectId);
          const validProjectId = projects.some((proj) => proj.id === rawProjectId) ? rawProjectId : '';
          const tags = Array.isArray(p.tags)
            ? p.tags.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, 8)
            : [];
          await createNote({
            title,
            body: asString(p.body),
            category: asString(p.category, 'General'),
            projectId: validProjectId,
            tags,
            pinned: Boolean(p.pinned),
          });
          break;
        }
        case 'delete_note': {
          const id = asString(p.id);
          if (!id || !notes.some((n) => n.id === id)) {
            throw new Error('Matching note was not found.');
          }
          await deleteNote(id);
          break;
        }
        case 'create_goal': {
          const title = asString(p.title);
          if (!title) throw new Error('Goal title is missing.');
          const targetDateRaw = asString(p.targetDate);
          const milestones = Array.isArray(p.milestones)
            ? p.milestones
                .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
                .slice(0, 12)
                .map((label) => ({
                  id: crypto.randomUUID(),
                  label: label.trim(),
                  done: false,
                }))
            : [];
          createGoal({
            title,
            description: asString(p.description),
            category: asString(p.category, 'Personal'),
            status: asGoalStatus(p.status),
            targetDate: isValidISODate(targetDateRaw) ? targetDateRaw : undefined,
            target: asString(p.target) || (isValidISODate(targetDateRaw) ? targetDateRaw : 'Ongoing'),
            progress: 0,
            milestones,
          });
          break;
        }
        case 'delete_goal': {
          const id = asString(p.id);
          if (!id || !goals.some((g) => g.id === id)) {
            throw new Error('Matching goal was not found.');
          }
          deleteGoal(id);
          break;
        }
        case 'create_time_block': {
          const title = asString(p.title);
          const date = asString(p.date, toISODate(new Date()));
          const startTime = asString(p.startTime);
          const endTime = asString(p.endTime);
          if (!title) throw new Error('Time block title is missing.');
          if (!isValidISODate(date)) throw new Error('Invalid date for time block.');
          if (!isValidTime24h(startTime) || !isValidTime24h(endTime)) {
            throw new Error('Invalid start or end time for time block.');
          }
          if (endTime <= startTime) {
            throw new Error('End time must be after start time.');
          }
          createTimeBlock({
            title,
            date,
            startTime,
            endTime,
            kind: asTimeBlockKind(p.kind),
            notes: asString(p.notes) || undefined,
            completed: false,
          });
          break;
        }
        case 'delete_time_block': {
          const id = asString(p.id);
          if (!id || !timeBlocks.some((b) => b.id === id)) {
            throw new Error('Matching time block was not found.');
          }
          deleteTimeBlock(id);
          break;
        }
        default:
          throw new Error('Unsupported action type.');
      }

      updateActionState(threadId, messageId, action.id, {
        status: 'executed',
        error: undefined,
      });
    } catch (err) {
      updateActionState(threadId, messageId, action.id, {
        status: 'failed',
        error: err instanceof Error ? err.message : 'Failed to apply action.',
      });
    } finally {
      setBusyActionId(null);
    }
  };

  const requestAssistantReply = async (threadId: string, conversation: ChatMessage[]) => {
    setSending(true);
    try {
      const workspaceContext = buildWorkspaceSnapshot({
        userName: displayName || 'Guest',
        today: toISODate(new Date()),
        dailyLimitHours,
        projects,
        tasks,
        timeBlocks,
        notes,
        goals,
        habits,
        routines,
        studyActivities,
        responsibilities,
        reminders,
      });

      const result = await sendAssistantMessage({
        messages: conversation,
        workspaceContext,
      });

      const assistantMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        text: result.reply,
        createdAt: new Date().toISOString(),
        actions: result.actions.length > 0 ? result.actions : undefined,
      };

      const now = assistantMsg.createdAt!;
      persistThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? { ...t, updatedAt: now, messages: [...t.messages, assistantMsg] }
            : t
        )
      );
      setApiStatus((prev) => ({
        checked: true,
        configured: true,
        provider: result.provider ?? prev.provider,
      }));
    } catch (err) {
      const errorMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        text:
          err instanceof Error
            ? err.message
            : 'Something went wrong while contacting the AI assistant.',
        createdAt: new Date().toISOString(),
        error: true,
      };
      const now = errorMsg.createdAt!;
      persistThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? { ...t, updatedAt: now, messages: [...t.messages, errorMsg] }
            : t
        )
      );
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;

    const now = new Date().toISOString();
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text: trimmed,
      createdAt: now,
    };

    let targetThreadId = activeThread?.id ?? null;
    let conversationForRequest: ChatMessage[];

    if (!targetThreadId) {
      const newThread = createThread(chatOwnerId, deriveThreadTitle(trimmed));
      newThread.messages = [userMsg];
      newThread.updatedAt = now;
      targetThreadId = newThread.id;
      conversationForRequest = [userMsg];
      persistThreads((prev) => [newThread, ...prev]);
      setActiveThreadId(newThread.id);
    } else {
      const existing = threads.find((t) => t.id === targetThreadId);
      const isFirstUserMsg = !existing || existing.messages.filter((m) => m.role === 'user').length === 0;
      conversationForRequest = [...(existing?.messages ?? []), userMsg];
      persistThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                title: isFirstUserMsg ? deriveThreadTitle(trimmed) : t.title,
                updatedAt: now,
                messages: [...t.messages, userMsg],
              }
            : t
        )
      );
    }

    setInput('');
    await requestAssistantReply(targetThreadId, conversationForRequest);
  };

  const handleRetry = async (errorMessageId: string) => {
    if (!activeThread || sending) return;
    const cleaned = activeThread.messages.filter((m) => m.id !== errorMessageId);
    if (cleaned.length === 0 || cleaned[cleaned.length - 1].role !== 'user') return;

    const now = new Date().toISOString();
    persistThreads((prev) =>
      prev.map((t) => (t.id === activeThread.id ? { ...t, updatedAt: now, messages: cleaned } : t))
    );
    await requestAssistantReply(activeThread.id, cleaned);
  };

  const renderThreadList = () => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3.5">
        <span className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
          Conversations
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex items-center gap-1 rounded-lg bg-accent/15 px-2.5 py-1.5 text-xs font-semibold text-accent transition-colors hover:bg-accent/25"
          >
            <Plus size={13} />
            New chat
          </button>
          <button
            type="button"
            onClick={() => toggleDesktopHistory(false)}
            aria-label="Hide conversations bar"
            title="Hide conversations"
            className="hidden h-7 w-7 items-center justify-center rounded-lg text-ink-faint transition-colors hover:bg-white/[0.06] hover:text-ink lg:flex"
          >
            <PanelLeftClose size={15} />
          </button>
          <button
            type="button"
            onClick={() => setHistoryOpen(false)}
            aria-label="Close history"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-ink-faint hover:bg-white/[0.06] hover:text-ink lg:hidden"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
        {sortedThreads.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-6 text-center text-xs text-ink-faint">
            No conversations yet. Start a chat to save history here.
          </p>
        ) : (
          sortedThreads.map((thread) => {
            const isSelected = activeThread?.id === thread.id;
            const isConfirming = confirmDeleteThreadId === thread.id;
            return (
              <div
                key={thread.id}
                className={`group rounded-xl border transition-colors ${
                  isSelected
                    ? 'border-accent/30 bg-accent/10'
                    : 'border-transparent hover:border-white/[0.08] hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-start gap-2 p-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveThreadId(thread.id);
                      setConfirmDeleteThreadId(null);
                      setHistoryOpen(false);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p
                      className={`truncate text-sm font-medium ${
                        isSelected ? 'text-ink' : 'text-ink-muted group-hover:text-ink'
                      }`}
                    >
                      {thread.title}
                    </p>
                    <p className="mt-0.5 flex items-center gap-2 text-[11px] text-ink-faint">
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare size={10} />
                        {thread.messages.length}
                      </span>
                      <span>{formatThreadTime(thread.updatedAt)}</span>
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDeleteThreadId(isConfirming ? null : thread.id)
                    }
                    aria-label="Delete conversation"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-faint opacity-70 transition-colors hover:bg-red-500/15 hover:text-red-300 hover:opacity-100"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                {isConfirming && (
                  <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] px-2.5 py-2">
                    <span className="text-[11px] text-red-200">Delete chat?</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDeleteThread(thread.id)}
                        className="rounded-md bg-red-500/90 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-500"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteThreadId(null)}
                        className="rounded-md border border-white/[0.12] px-2 py-1 text-[11px] text-ink-muted hover:text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100vh-11rem)] animate-fade-up flex-col lg:h-[calc(100vh-9.5rem)]">
      <PageHeader
        title="AI Assistant"
        subtitle="Summarize projects, analyze tasks, plan your day, and ask about your workspace."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs font-medium text-ink-muted hover:text-ink lg:hidden"
            >
              <PanelLeft size={14} />
              History
            </button>
            {apiStatus.checked && (
              <Badge tone={apiStatus.configured ? 'accent' : 'amber'}>
                <Sparkles size={12} />
                {apiStatus.configured
                  ? `Connected · ${apiStatus.provider === 'gemini' ? 'Gemini' : 'DeepSeek'}`
                  : 'Server key needed'}
              </Badge>
            )}
          </div>
        }
      />

      <div className="relative flex min-h-0 flex-1 gap-3 lg:gap-4">
        {/* Desktop conversation sidebar (expanded or collapsed slim rail) */}
        <Card
          className={`hidden shrink-0 flex-col overflow-hidden transition-[width] duration-300 ease-in-out lg:flex ${
            desktopHistoryOpen ? 'w-72' : 'w-12'
          }`}
        >
          {desktopHistoryOpen ? (
            renderThreadList()
          ) : (
            <div className="flex h-full flex-col items-center gap-2 py-3">
              <button
                type="button"
                onClick={() => toggleDesktopHistory(true)}
                aria-label="Expand conversations bar"
                title="Expand conversations"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-ink-muted transition-colors hover:border-accent/35 hover:text-accent"
              >
                <PanelLeftOpen size={15} />
              </button>
              <button
                type="button"
                onClick={handleNewChat}
                aria-label="New chat"
                title="New chat"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/15 text-accent transition-colors hover:bg-accent/25"
              >
                <Plus size={15} />
              </button>
              <div className="my-1 h-px w-6 bg-white/[0.08]" />
              <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto px-1.5">
                {sortedThreads.map((thread) => {
                  const isSelected = activeThread?.id === thread.id;
                  return (
                    <button
                      key={thread.id}
                      type="button"
                      onClick={() => {
                        setActiveThreadId(thread.id);
                        setConfirmDeleteThreadId(null);
                      }}
                      aria-label={thread.title}
                      title={thread.title}
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                        isSelected
                          ? 'border-accent/35 bg-accent/15 text-accent'
                          : 'border-transparent text-ink-faint hover:border-white/[0.08] hover:bg-white/[0.05] hover:text-ink'
                      }`}
                    >
                      <MessageSquare size={14} />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </Card>

        {/* Mobile history drawer */}
        {historyOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <button
              type="button"
              aria-label="Close conversation history"
              onClick={() => setHistoryOpen(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            />
            <Card className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col overflow-hidden rounded-l-none">
              {renderThreadList()}
            </Card>
          </div>
        )}

        {/* Active chat panel */}
        <Card className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {activeThread && (
            <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3">
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-semibold text-ink">
                  {activeThread.title}
                </p>
                <p className="text-[11px] text-ink-faint">
                  {activeThread.messages.length}{' '}
                  {activeThread.messages.length === 1 ? 'message' : 'messages'} · Grounded in your
                  workspace
                </p>
              </div>
              <button
                type="button"
                onClick={handleNewChat}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-accent/30 hover:text-accent"
              >
                <Plus size={13} />
                New chat
              </button>
            </div>
          )}

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
            {!apiStatus.checked ? null : !apiStatus.configured ? (
              <div className="rounded-xl border border-amber-400/25 bg-amber-400/[0.07] px-4 py-3 text-xs leading-relaxed text-amber-100">
                <p className="flex items-center gap-2 font-semibold text-amber-200">
                  <AlertCircle size={14} />
                  Server API key not configured yet
                </p>
                <p className="mt-1 text-amber-100/85">
                  Add <span className="font-semibold">GEMINI_API_KEY</span> (or{' '}
                  <span className="font-semibold">DEEPSEEK_API_KEY</span>) in your hosting
                  provider&apos;s environment variables (e.g.,{' '}
                  <span className="font-semibold">
                    Vercel &gt; Project Settings &gt; Environment Variables
                  </span>
                  , or <span className="font-semibold">AI Studio &gt; Settings &gt; Secrets</span>),
                  then redeploy. Your key stays strictly on the server and is never exposed in the
                  browser.
                </p>
              </div>
            ) : null}

            {messages.length === 0 && !sending ? (
              <div className="flex min-h-[260px] flex-col items-center justify-center px-4 py-8 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent shadow-glow">
                  <Bot size={24} />
                </span>
                <h2 className="mt-4 font-display text-lg font-semibold text-ink">
                  How can I help with your workspace?
                </h2>
                <p className="mt-1.5 max-w-md text-sm text-ink-muted">
                  Ask in plain language about your projects, tasks, planner, goals, notes, or
                  routines. Any action that changes or deletes data will ask for your confirmation
                  first.
                </p>
                <div className="mt-6 flex max-w-xl flex-wrap justify-center gap-2">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={sending}
                      onClick={() => void handleSend(prompt)}
                      className="rounded-xl border border-white/[0.09] bg-white/[0.03] px-3.5 py-2 text-xs font-medium text-ink-muted transition-colors duration-200 hover:border-accent/35 hover:bg-accent/10 hover:text-accent disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      msg.role === 'user'
                        ? 'bg-white/[0.08] text-ink-muted'
                        : msg.error
                        ? 'bg-red-500/15 text-red-300'
                        : 'bg-accent/15 text-accent shadow-glow'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <User size={15} />
                    ) : msg.error ? (
                      <AlertCircle size={15} />
                    ) : (
                      <Bot size={15} />
                    )}
                  </span>

                  <div
                    className={`max-w-[85%] space-y-3 sm:max-w-[76%] ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        msg.role === 'user'
                          ? 'rounded-tr-sm bg-accent/15 text-ink'
                          : msg.error
                          ? 'rounded-tl-sm border border-red-400/25 bg-red-400/[0.08] text-red-100'
                          : 'rounded-tl-sm bg-white/[0.05] text-ink-muted'
                      }`}
                    >
                      {msg.role === 'assistant' && !msg.error ? (
                        <MessageText text={msg.text} />
                      ) : (
                        <p className="whitespace-pre-wrap">{msg.text}</p>
                      )}

                      {msg.error && (
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => void handleRetry(msg.id)}
                          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-red-300/30 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-100 transition-colors hover:bg-red-500/25 disabled:opacity-50"
                        >
                          <RotateCcw size={12} />
                          Retry
                        </button>
                      )}
                    </div>

                    {msg.actions && msg.actions.length > 0 && activeThread && (
                      <div className="space-y-2">
                        {msg.actions.map((action) => (
                          <ConfirmActionCard
                            key={action.id}
                            action={action}
                            busy={busyActionId === action.id}
                            onConfirm={() =>
                              void executeProposedAction(activeThread.id, msg.id, action)
                            }
                            onCancel={() =>
                              updateActionState(activeThread.id, msg.id, action.id, {
                                status: 'cancelled',
                              })
                            }
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}

            {sending && (
              <div className="flex gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent shadow-glow">
                  <Bot size={15} />
                </span>
                <div className="flex items-center gap-2 rounded-2xl rounded-tl-sm bg-white/[0.05] px-4 py-3 text-sm text-ink-muted">
                  <Loader2 size={14} className="animate-spin text-accent" />
                  Thinking…
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          <div className="border-t border-white/[0.06] p-4">
            {messages.length > 0 && (
              <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
                {QUICK_PROMPTS.slice(0, 4).map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={sending}
                    onClick={() => void handleSend(prompt)}
                    className="shrink-0 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs text-ink-muted transition-colors hover:border-accent/30 hover:text-accent disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend(input);
              }}
              className="flex items-end gap-3"
            >
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend(input);
                  }
                }}
                placeholder="Ask your assistant anything…"
                disabled={sending}
                className="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 py-2.5 text-sm leading-6 text-ink placeholder:text-ink-faint focus:border-accent/40 focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Send message"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent text-navy-deep shadow-glow transition-all duration-200 hover:brightness-110 active:scale-95 disabled:opacity-50"
              >
                {sending ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
              </button>
            </form>
          </div>
        </Card>
      </div>
    </div>
  );
}
