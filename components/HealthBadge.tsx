import { STATUS_LABEL, type RowStatus } from "../lib/health";

const STYLE: Record<RowStatus, { pill: string; dot: string }> = {
  green: {
    pill: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
    dot: "bg-green-600",
  },
  amber: {
    pill: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  red: {
    pill: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
    dot: "bg-red-600",
  },
  planning: {
    pill: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
    dot: "bg-neutral-400",
  },
};

/** Status pill. The word is always shown, so the meaning never depends on colour alone. */
export default function HealthBadge({ status }: { status: RowStatus }) {
  const s = STYLE[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${s.pill}`}
    >
      <span aria-hidden className={`h-2 w-2 rounded-full ${s.dot}`} />
      {STATUS_LABEL[status]}
    </span>
  );
}
