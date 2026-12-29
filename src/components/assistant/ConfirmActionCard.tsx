import { AlertTriangle, CheckCircle2, Trash2, XCircle } from 'lucide-react';
import type { AssistantActionType, AssistantPendingAction } from '@/types';

const ACTION_LABELS: Record<AssistantActionType, string> = {
  create_project: 'Create project',
  delete_project: 'Delete project',
  create_task: 'Create task',
  complete_task: 'Complete task',
  delete_task: 'Delete task',
  create_note: 'Create note',
  delete_note: 'Delete note',
  create_goal: 'Create goal',
  delete_goal: 'Delete goal',
  create_time_block: 'Schedule block',
  delete_time_block: 'Delete block',
};

interface ConfirmActionCardProps {
  action: AssistantPendingAction;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmActionCard({
  action,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmActionCardProps) {
  const isHighRisk = action.risk === 'high' || action.type.startsWith('delete_');
  const label = ACTION_LABELS[action.type] ?? action.type;

  return (
    <div
      className={`rounded-xl border p-3.5 text-xs ${
        isHighRisk
          ? 'border-red-400/30 bg-red-400/[0.07]'
          : 'border-accent/25 bg-accent/[0.06]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {isHighRisk ? (
              <Trash2 size={13} className="shrink-0 text-red-300" />
            ) : (
              <AlertTriangle size={13} className="shrink-0 text-accent" />
            )}
            <span
              className={`font-semibold uppercase tracking-wider ${
                isHighRisk ? 'text-red-300' : 'text-accent'
              }`}
            >
              {label}
            </span>
            {isHighRisk && (
              <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-medium text-red-200">
                Requires confirmation
              </span>
            )}
          </div>
          <p className="mt-1.5 text-sm text-ink">{action.summary}</p>
        </div>
      </div>

      {action.status === 'pending' && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all disabled:opacity-60 ${
              isHighRisk
                ? 'bg-red-500/90 text-white hover:bg-red-500'
                : 'bg-accent text-navy-deep hover:brightness-110'
            }`}
          >
            {busy ? 'Applying…' : isHighRisk ? 'Confirm delete' : 'Confirm action'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-white/[0.14] px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink disabled:opacity-60"
          >
            Cancel
          </button>
        </div>
      )}

      {action.status === 'executed' && (
        <p className="mt-2.5 flex items-center gap-1.5 font-medium text-emerald-300">
          <CheckCircle2 size={14} />
          Confirmed &amp; applied
        </p>
      )}

      {action.status === 'cancelled' && (
        <p className="mt-2.5 flex items-center gap-1.5 font-medium text-ink-faint">
          <XCircle size={14} />
          Cancelled — no changes made
        </p>
      )}

      {action.status === 'failed' && (
        <p className="mt-2.5 text-xs font-medium text-red-300">
          {action.error || 'Could not apply this action.'}
        </p>
      )}
    </div>
  );
}
