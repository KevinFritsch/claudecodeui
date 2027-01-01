import { memo } from 'react';
import { useTranslation } from 'react-i18next';

type KvnContextRingProps = {
  usage: Record<string, unknown> | null;
  onClick?: () => void;
};

/** The server's guess until a session's first reply since a restart tells the real size. */
const GUESSED_TOTAL = 160_000;

const readNumber = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

/**
 * Rendered by chat's ChatComposer: how full the session's context is, as a ring
 * and a percentage, opening the detailed token breakdown on click. Used instead
 * of upstream's TokenUsageSummary, which stays untouched next to it.
 */
function KvnContextRing({ usage, onClick }: KvnContextRingProps) {
  const { t } = useTranslation();
  const used = readNumber(usage?.used) || readNumber(usage?.inputTokens) + readNumber(usage?.outputTokens);
  const reportedTotal = readNumber(usage?.total);
  const total = reportedTotal === GUESSED_TOTAL ? 0 : reportedTotal;
  const percent = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  // Without the size of the context there is no percentage, so the count is shown.
  const label = total > 0 ? `${percent}%` : used >= 1_000 ? `${Math.round(used / 1_000)}K` : String(used);
  const isNearlyFull = percent >= 80;

  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-[13px] tabular-nums text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      title={t('chat:misc.tokensUsed', { count: used })}
      aria-label={t('chat:misc.showTokenUsage')}
    >
      <svg viewBox="0 0 16 16" className="h-4 w-4 -rotate-90" fill="none" strokeWidth="2.5" aria-hidden>
        <circle cx="8" cy="8" r="6.5" className="stroke-foreground/15" />
        <circle
          cx="8"
          cy="8"
          r="6.5"
          pathLength={100}
          strokeDasharray={`${percent} 100`}
          className={isNearlyFull ? 'stroke-destructive' : 'stroke-muted-foreground'}
        />
      </svg>
      {label}
    </button>
  );
}

/** Memoized: the composer re-renders on every keystroke and this number only moves when a turn ends. */
export default memo(KvnContextRing);
