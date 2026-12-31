import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '@/context/AuthContext';
import {
  createNoteRecord,
  deleteNoteRecord,
  listNotes,
  updateNoteRecord,
} from '@/lib/notes';
import {
  addDays,
  addMonths,
  findNextOpenSlot,
  nextDateForRecurrence,
  toISODate,
} from '@/lib/workspaceData';
import {
  DEFAULT_USER_PREFERENCES,
  loadUserWorkspaceState,
  saveUserWorkspaceState,
  type UserPreferences,
  type UserWorkspaceSnapshot,
} from '@/lib/workspacePersistence';
import type {
  ChatThread,
  Goal,
  GoalInput,
  Habit,
  Note,
  NoteInput,
  Reminder,
  Responsibility,
  Routine,
  StudyActivity,
  Task,
  TaskInput,
  TaskStatus,
  TimeBlock,
  TimeBlockInput,
} from '@/types';

interface WorkspaceContextValue {
  ownerId: string;
  workspaceLoading: boolean;
  workspaceSyncError: string | null;
  // Tasks
  tasks: Task[];
  createTask: (input: TaskInput) => Task;
  updateTask: (id: string, input: Partial<TaskInput>) => void;
  setTaskStatus: (id: string, status: TaskStatus) => void;
  toggleSubtask: (taskId: string, subtaskId: string) => void;
  deleteTask: (id: string) => void;
  // Planner & Time Blocks
  timeBlocks: TimeBlock[];
  dailyLimitHours: number;
  setDailyLimitHours: (hours: number) => void;
  createTimeBlock: (input: TimeBlockInput) => TimeBlock;
  updateTimeBlock: (id: string, input: Partial<TimeBlockInput>) => void;
  deleteTimeBlock: (id: string) => void;
  scheduleTaskOnDate: (task: Task, date: string) => TimeBlock;
  rescheduleBlockToDate: (blockId: string, newDate: string) => void;
  // Personal Life
  routines: Routine[];
  saveRoutine: (routine: Omit<Routine, 'id' | 'userId'> & { id?: string }) => void;
  toggleRoutineStep: (routineId: string, stepId: string) => void;
  resetRoutine: (routineId: string) => void;
  deleteRoutine: (id: string) => void;

  studyActivities: StudyActivity[];
  saveStudyActivity: (item: Omit<StudyActivity, 'id' | 'userId'> & { id?: string }) => void;
  logStudyMinutes: (id: string, minutes: number) => void;
  deleteStudyActivity: (id: string) => void;

  responsibilities: Responsibility[];
  saveResponsibility: (item: Omit<Responsibility, 'id' | 'userId'> & { id?: string }) => void;
  toggleResponsibility: (id: string) => void;
  deleteResponsibility: (id: string) => void;

  reminders: Reminder[];
  saveReminder: (item: Omit<Reminder, 'id' | 'userId'> & { id?: string }) => void;
  toggleReminder: (id: string) => void;
  deleteReminder: (id: string) => void;

  habits: Habit[];
  saveHabit: (item: Omit<Habit, 'id' | 'userId'> & { id?: string }) => void;
  toggleHabitDay: (habitId: string, dayIndex: number) => void;
  deleteHabit: (id: string) => void;
  // Goals
  goals: Goal[];
  createGoal: (input: GoalInput) => Goal;
  updateGoal: (id: string, input: Partial<GoalInput>) => void;
  toggleGoalMilestone: (goalId: string, milestoneId: string) => void;
  deleteGoal: (id: string) => void;
  // AI Assistant chat history (persisted per user in DB)
  chatThreads: ChatThread[];
  updateChatThreads: (updater: (prev: ChatThread[]) => ChatThread[]) => void;
  // User preferences (persisted per user in DB)
  preferences: UserPreferences;
  updatePreferences: (patch: Partial<UserPreferences>) => void;
  // Notes & Knowledge
  notes: Note[];
  notesLoading: boolean;
  notesError: string | null;
  createNote: (input: NoteInput) => Promise<Note>;
  updateNote: (id: string, input: Partial<NoteInput>) => Promise<Note>;
  togglePinNote: (id: string) => Promise<void>;
  deleteNote: (id: string) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { userId, email } = useAuth();
  const ownerId = userId ?? '';

  const [workspaceLoading, setWorkspaceLoading] = useState<boolean>(true);
  const [workspaceSyncError, setWorkspaceSyncError] = useState<string | null>(null);

  const [tasks, setTasks] = useState<Task[]>([]);
  const [timeBlocks, setTimeBlocks] = useState<TimeBlock[]>([]);
  const [dailyLimitHours, setDailyLimitHoursState] = useState<number>(8);
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [studyActivities, setStudyActivities] = useState<StudyActivity[]>([]);
  const [responsibilities, setResponsibilities] = useState<Responsibility[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [chatThreads, setChatThreads] = useState<ChatThread[]>([]);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);

  const [notes, setNotes] = useState<Note[]>([]);
  const [notesLoading, setNotesLoading] = useState<boolean>(true);
  const [notesError, setNotesError] = useState<string | null>(null);

  // Guard so initial empty state never overwrites saved DB data before restoration completes.
  const hydratedRef = useRef<boolean>(false);
  const saveTimerRef = useRef<number | null>(null);

  // Restore full workspace state + notes from DB whenever the authenticated user changes.
  useEffect(() => {
    if (!ownerId) {
      hydratedRef.current = false;
      setWorkspaceLoading(false);
      return;
    }

    let active = true;
    hydratedRef.current = false;
    setWorkspaceLoading(true);
    setWorkspaceSyncError(null);
    setNotesLoading(true);
    setNotesError(null);

    loadUserWorkspaceState(ownerId, email).then(({ snapshot, syncError }) => {
      if (!active) return;
      setTasks(snapshot.tasks);
      setTimeBlocks(snapshot.timeBlocks);
      setDailyLimitHoursState(snapshot.dailyLimitHours);
      setRoutines(snapshot.routines);
      setStudyActivities(snapshot.studyActivities);
      setResponsibilities(snapshot.responsibilities);
      setReminders(snapshot.reminders);
      setHabits(snapshot.habits);
      setGoals(snapshot.goals);
      setChatThreads(snapshot.chatThreads);
      setPreferences(snapshot.preferences);
      setWorkspaceSyncError(syncError);
      hydratedRef.current = true;
      setWorkspaceLoading(false);
    });

    listNotes()
      .then((items) => {
        if (!active) return;
        setNotes(items);
      })
      .catch((err) => {
        if (!active) return;
        setNotesError(err instanceof Error ? err.message : 'Failed to load notes.');
      })
      .finally(() => {
        if (active) setNotesLoading(false);
      });

    return () => {
      active = false;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [ownerId, email]);

  // Persist every post-hydration state update to local cache immediately + Supabase (debounced).
  useEffect(() => {
    if (!ownerId || !hydratedRef.current) return;

    const snapshot: UserWorkspaceSnapshot = {
      tasks,
      timeBlocks,
      routines,
      studyActivities,
      responsibilities,
      reminders,
      habits,
      goals,
      chatThreads,
      dailyLimitHours,
      preferences,
    };

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }

    saveTimerRef.current = window.setTimeout(() => {
      void saveUserWorkspaceState(ownerId, email, snapshot).then(({ error }) => {
        setWorkspaceSyncError(error);
      });
    }, 250);

    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [
    ownerId,
    email,
    tasks,
    timeBlocks,
    routines,
    studyActivities,
    responsibilities,
    reminders,
    habits,
    goals,
    chatThreads,
    dailyLimitHours,
    preferences,
  ]);

  // Tasks
  const createTask = useCallback(
    (input: TaskInput): Task => {
      const now = new Date().toISOString();
      const created: Task = {
        id: crypto.randomUUID(),
        userId: ownerId,
        ...input,
        title: input.title.trim(),
        description: input.description.trim(),
        done: input.status === 'done',
        createdAt: now,
        updatedAt: now,
      };
      setTasks((prev) => [created, ...prev]);
      return created;
    },
    [ownerId]
  );

  const updateTask = useCallback((id: string, input: Partial<TaskInput>) => {
    setTasks((prev) =>
      prev.map((task) => {
        if (task.id !== id) return task;
        const nextStatus = input.status ?? task.status;
        return {
          ...task,
          ...input,
          status: nextStatus,
          done: nextStatus === 'done',
          updatedAt: new Date().toISOString(),
        };
      })
    );
  }, []);

  const setTaskStatus = useCallback((id: string, status: TaskStatus) => {
    setTasks((prev) => {
      const target = prev.find((t) => t.id === id);
      if (!target) return prev;
      const now = new Date().toISOString();
      const updated = prev.map((t) =>
        t.id === id ? { ...t, status, done: status === 'done', updatedAt: now } : t
      );

      // Spawn next occurrence automatically when completing a recurring task
      if (status === 'done' && !target.done && target.recurrence !== 'none') {
        const nextDue = nextDateForRecurrence(target.dueDate, target.recurrence);
        const nextTask: Task = {
          ...target,
          id: crypto.randomUUID(),
          status: 'todo',
          done: false,
          dueDate: nextDue,
          subtasks: target.subtasks.map((s) => ({ ...s, id: crypto.randomUUID(), done: false })),
          createdAt: now,
          updatedAt: now,
        };
        return [nextTask, ...updated];
      }

      return updated;
    });
  }, []);

  const toggleSubtask = useCallback((taskId: string, subtaskId: string) => {
    setTasks((prev) =>
      prev.map((task) => {
        if (task.id !== taskId) return task;
        return {
          ...task,
          subtasks: task.subtasks.map((s) => (s.id === subtaskId ? { ...s, done: !s.done } : s)),
          updatedAt: new Date().toISOString(),
        };
      })
    );
  }, []);

  const deleteTask = useCallback((id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    setTimeBlocks((prev) => prev.map((b) => (b.taskId === id ? { ...b, taskId: undefined } : b)));
  }, []);

  // Planner / Time Blocks
  const setDailyLimitHours = useCallback((hours: number) => {
    setDailyLimitHoursState(Math.min(12, Math.max(4, Math.round(hours))));
  }, []);

  const createTimeBlock = useCallback(
    (input: TimeBlockInput): TimeBlock => {
      const created: TimeBlock = {
        id: crypto.randomUUID(),
        userId: ownerId,
        ...input,
        title: input.title.trim(),
        completed: input.completed ?? false,
      };
      setTimeBlocks((prev) => [...prev, created]);
      return created;
    },
    [ownerId]
  );

  const updateTimeBlock = useCallback((id: string, input: Partial<TimeBlockInput>) => {
    setTimeBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, ...input } : b)));
  }, []);

  const deleteTimeBlock = useCallback((id: string) => {
    setTimeBlocks((prev) => prev.filter((b) => b.id !== id));
  }, []);

  const scheduleTaskOnDate = useCallback(
    (task: Task, date: string): TimeBlock => {
      const slot = findNextOpenSlot(timeBlocks, date, Math.max(30, task.estimatedMinutes || 60));
      return createTimeBlock({
        title: task.title,
        date,
        startTime: slot.startTime,
        endTime: slot.endTime,
        kind: task.priority === 'high' ? 'deep' : 'work',
        taskId: task.id,
        completed: false,
        notes: task.description || undefined,
      });
    },
    [timeBlocks, createTimeBlock]
  );

  const rescheduleBlockToDate = useCallback((blockId: string, newDate: string) => {
    setTimeBlocks((prev) => {
      const block = prev.find((b) => b.id === blockId);
      if (!block) return prev;
      const duration =
        Number(block.endTime.split(':')[0]) * 60 +
        Number(block.endTime.split(':')[1]) -
        (Number(block.startTime.split(':')[0]) * 60 + Number(block.startTime.split(':')[1]));
      const slot = findNextOpenSlot(
        prev.filter((b) => b.id !== blockId),
        newDate,
        Math.max(30, duration)
      );
      return prev.map((b) =>
        b.id === blockId
          ? { ...b, date: newDate, startTime: slot.startTime, endTime: slot.endTime }
          : b
      );
    });
  }, []);

  // Routines
  const saveRoutine = useCallback(
    (item: Omit<Routine, 'id' | 'userId'> & { id?: string }) => {
      if (item.id) {
        setRoutines((prev) => prev.map((r) => (r.id === item.id ? { ...r, ...item } : r)));
      } else {
        const created: Routine = { ...item, id: crypto.randomUUID(), userId: ownerId };
        setRoutines((prev) => [created, ...prev]);
      }
    },
    [ownerId]
  );

  const toggleRoutineStep = useCallback((routineId: string, stepId: string) => {
    setRoutines((prev) =>
      prev.map((r) => {
        if (r.id !== routineId) return r;
        const wasAllDone = r.steps.length > 0 && r.steps.every((s) => s.done);
        const steps = r.steps.map((s) => (s.id === stepId ? { ...s, done: !s.done } : s));
        const nowAllDone = steps.length > 0 && steps.every((s) => s.done);
        return {
          ...r,
          steps,
          completedDays: !wasAllDone && nowAllDone ? r.completedDays + 1 : r.completedDays,
        };
      })
    );
  }, []);

  const resetRoutine = useCallback((routineId: string) => {
    setRoutines((prev) =>
      prev.map((r) =>
        r.id === routineId ? { ...r, steps: r.steps.map((s) => ({ ...s, done: false })) } : r
      )
    );
  }, []);

  const deleteRoutine = useCallback((id: string) => {
    setRoutines((prev) => prev.filter((r) => r.id !== id));
  }, []);

  // Study activities
  const saveStudyActivity = useCallback(
    (item: Omit<StudyActivity, 'id' | 'userId'> & { id?: string }) => {
      if (item.id) {
        setStudyActivities((prev) => prev.map((s) => (s.id === item.id ? { ...s, ...item } : s)));
      } else {
        const created: StudyActivity = { ...item, id: crypto.randomUUID(), userId: ownerId };
        setStudyActivities((prev) => [created, ...prev]);
      }
    },
    [ownerId]
  );

  const logStudyMinutes = useCallback((id: string, minutes: number) => {
    setStudyActivities((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        const nextDone = Math.max(0, s.minutesDone + minutes);
        const status =
          nextDone >= s.minutesTarget ? 'completed' : nextDone > 0 ? 'in_progress' : 'planned';
        return { ...s, minutesDone: nextDone, status };
      })
    );
  }, []);

  const deleteStudyActivity = useCallback((id: string) => {
    setStudyActivities((prev) => prev.filter((s) => s.id !== id));
  }, []);

  // Responsibilities
  const saveResponsibility = useCallback(
    (item: Omit<Responsibility, 'id' | 'userId'> & { id?: string }) => {
      if (item.id) {
        setResponsibilities((prev) => prev.map((r) => (r.id === item.id ? { ...r, ...item } : r)));
      } else {
        const created: Responsibility = { ...item, id: crypto.randomUUID(), userId: ownerId };
        setResponsibilities((prev) => [created, ...prev]);
      }
    },
    [ownerId]
  );

  const toggleResponsibility = useCallback((id: string) => {
    setResponsibilities((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        if (!r.done && r.frequency !== 'once') {
          const base = r.nextDue || toISODate(new Date());
          const nextDue =
            r.frequency === 'daily'
              ? addDays(base, 1)
              : r.frequency === 'weekly'
              ? addDays(base, 7)
              : addMonths(base, 1);
          return { ...r, nextDue, done: false };
        }
        return { ...r, done: !r.done };
      })
    );
  }, []);

  const deleteResponsibility = useCallback((id: string) => {
    setResponsibilities((prev) => prev.filter((r) => r.id !== id));
  }, []);

  // Reminders
  const saveReminder = useCallback(
    (item: Omit<Reminder, 'id' | 'userId'> & { id?: string }) => {
      if (item.id) {
        setReminders((prev) => prev.map((r) => (r.id === item.id ? { ...r, ...item } : r)));
      } else {
        const created: Reminder = { ...item, id: crypto.randomUUID(), userId: ownerId };
        setReminders((prev) => [created, ...prev]);
      }
    },
    [ownerId]
  );

  const toggleReminder = useCallback((id: string) => {
    setReminders((prev) =>
      prev.map((r) => (r.id === id ? { ...r, completed: !r.completed } : r))
    );
  }, []);

  const deleteReminder = useCallback((id: string) => {
    setReminders((prev) => prev.filter((r) => r.id !== id));
  }, []);

  // Habits
  const saveHabit = useCallback(
    (item: Omit<Habit, 'id' | 'userId'> & { id?: string }) => {
      if (item.id) {
        setHabits((prev) => prev.map((h) => (h.id === item.id ? { ...h, ...item } : h)));
      } else {
        const created: Habit = { ...item, id: crypto.randomUUID(), userId: ownerId };
        setHabits((prev) => [created, ...prev]);
      }
    },
    [ownerId]
  );

  const toggleHabitDay = useCallback((habitId: string, dayIndex: number) => {
    setHabits((prev) =>
      prev.map((h) => {
        if (h.id !== habitId) return h;
        const week = [...h.week];
        const wasDone = week[dayIndex];
        week[dayIndex] = !wasDone;
        const streak = wasDone ? Math.max(0, h.streak - 1) : h.streak + 1;
        return { ...h, week, streak };
      })
    );
  }, []);

  const deleteHabit = useCallback((id: string) => {
    setHabits((prev) => prev.filter((h) => h.id !== id));
  }, []);

  // Goals
  const createGoal = useCallback(
    (input: GoalInput): Goal => {
      const now = new Date().toISOString();
      const milestones = input.milestones
        .map((m) => ({ ...m, label: m.label.trim() }))
        .filter((m) => m.label.length > 0);
      const progress =
        milestones.length > 0
          ? Math.round((milestones.filter((m) => m.done).length / milestones.length) * 100)
          : input.status === 'achieved'
          ? 100
          : Math.min(100, Math.max(0, Math.round(input.progress)));
      const status =
        milestones.length > 0 && progress === 100
          ? 'achieved'
          : input.status === 'achieved' && progress < 100
          ? 'active'
          : input.status;
      const created: Goal = {
        id: crypto.randomUUID(),
        userId: ownerId,
        ...input,
        title: input.title.trim(),
        description: input.description.trim(),
        target: input.target.trim(),
        category: input.category?.trim() || 'Personal',
        milestones,
        progress,
        status,
        createdAt: now,
        updatedAt: now,
      };
      setGoals((prev) => [created, ...prev]);
      return created;
    },
    [ownerId]
  );

  const updateGoal = useCallback((id: string, input: Partial<GoalInput>) => {
    setGoals((prev) =>
      prev.map((g) => {
        if (g.id !== id) return g;
        const milestones = (input.milestones ?? g.milestones)
          .map((m) => ({ ...m, label: m.label.trim() }))
          .filter((m) => m.label.length > 0);
        const requestedStatus = input.status ?? g.status;
        const progress =
          milestones.length > 0
            ? Math.round((milestones.filter((m) => m.done).length / milestones.length) * 100)
            : requestedStatus === 'achieved'
            ? 100
            : Math.min(100, Math.max(0, Math.round(input.progress ?? g.progress)));
        const status =
          milestones.length > 0 && progress === 100
            ? 'achieved'
            : requestedStatus === 'achieved' && progress < 100
            ? 'active'
            : requestedStatus;
        return {
          ...g,
          ...input,
          title: (input.title ?? g.title).trim(),
          description: (input.description ?? g.description).trim(),
          target: (input.target ?? g.target).trim(),
          category: (input.category ?? g.category ?? 'Personal').trim() || 'Personal',
          milestones,
          progress,
          status,
          updatedAt: new Date().toISOString(),
        };
      })
    );
  }, []);

  const toggleGoalMilestone = useCallback((goalId: string, milestoneId: string) => {
    setGoals((prev) =>
      prev.map((g) => {
        if (g.id !== goalId) return g;
        const milestones = g.milestones.map((m) =>
          m.id === milestoneId ? { ...m, done: !m.done } : m
        );
        const progress =
          milestones.length > 0
            ? Math.round((milestones.filter((m) => m.done).length / milestones.length) * 100)
            : g.progress;
        const status =
          progress === 100 ? 'achieved' : g.status === 'achieved' ? 'active' : g.status;
        return {
          ...g,
          milestones,
          progress,
          status,
          updatedAt: new Date().toISOString(),
        };
      })
    );
  }, []);

  const deleteGoal = useCallback((id: string) => {
    setGoals((prev) => prev.filter((g) => g.id !== id));
  }, []);

  // AI chat threads
  const updateChatThreads = useCallback((updater: (prev: ChatThread[]) => ChatThread[]) => {
    setChatThreads((prev) => updater(prev));
  }, []);

  // User preferences
  const updatePreferences = useCallback((patch: Partial<UserPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
  }, []);

  // Notes & Knowledge
  const createNote = useCallback(async (input: NoteInput): Promise<Note> => {
    const created = await createNoteRecord(input);
    setNotes((prev) => [created, ...prev]);
    return created;
  }, []);

  const updateNote = useCallback(async (id: string, input: Partial<NoteInput>): Promise<Note> => {
    const updated = await updateNoteRecord(id, input);
    setNotes((prev) => prev.map((n) => (n.id === id ? updated : n)));
    return updated;
  }, []);

  const togglePinNote = useCallback(
    async (id: string): Promise<void> => {
      const target = notes.find((n) => n.id === id);
      if (!target) return;
      const updated = await updateNoteRecord(id, { pinned: !target.pinned });
      setNotes((prev) => prev.map((n) => (n.id === id ? updated : n)));
    },
    [notes]
  );

  const deleteNote = useCallback(async (id: string): Promise<void> => {
    await deleteNoteRecord(id);
    setNotes((prev) => prev.filter((n) => n.id !== id));
  }, []);

  return (
    <WorkspaceContext.Provider
      value={{
        ownerId,
        workspaceLoading,
        workspaceSyncError,
        tasks,
        createTask,
        updateTask,
        setTaskStatus,
        toggleSubtask,
        deleteTask,
        timeBlocks,
        dailyLimitHours,
        setDailyLimitHours,
        createTimeBlock,
        updateTimeBlock,
        deleteTimeBlock,
        scheduleTaskOnDate,
        rescheduleBlockToDate,
        routines,
        saveRoutine,
        toggleRoutineStep,
        resetRoutine,
        deleteRoutine,
        studyActivities,
        saveStudyActivity,
        logStudyMinutes,
        deleteStudyActivity,
        responsibilities,
        saveResponsibility,
        toggleResponsibility,
        deleteResponsibility,
        reminders,
        saveReminder,
        toggleReminder,
        deleteReminder,
        habits,
        saveHabit,
        toggleHabitDay,
        deleteHabit,
        goals,
        createGoal,
        updateGoal,
        toggleGoalMilestone,
        deleteGoal,
        chatThreads,
        updateChatThreads,
        preferences,
        updatePreferences,
        notes,
        notesLoading,
        notesError,
        createNote,
        updateNote,
        togglePinNote,
        deleteNote,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider');
  return ctx;
}
