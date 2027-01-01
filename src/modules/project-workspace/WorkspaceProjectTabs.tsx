import { X } from 'lucide-react';

import { useProjectColors } from '@/shared/hooks/useProjectColors';
import { cn } from '@/shared/utils';

type ProjectTab = {
  projectId: string | null;
  label: string;
  sessionCount: number;
  isActive: boolean;
};

type WorkspaceProjectTabsProps = {
  tabs: ProjectTab[];
  onSelect: (projectId: string | null) => void;
  onClose: (projectId: string | null) => void;
};

/**
 * Rendered by WorkspaceMain at the start of the top bar: one pill per project,
 * each keeping its own split of sessions. A project can be closed once there
 * is another to fall back to.
 */
export default function WorkspaceProjectTabs({ tabs, onSelect, onClose }: WorkspaceProjectTabsProps) {
  const { getProjectColor } = useProjectColors();
  if (tabs.length === 0) return null;
  const canClose = tabs.length > 1;

  return (
    <div role="tablist" aria-label="Project tabs" className="scrollbar-hide flex items-center gap-1 overflow-x-auto">
      {tabs.map((tab) => (
        <div
          key={tab.projectId ?? 'unassigned'}
          role="tab"
          aria-selected={tab.isActive}
          tabIndex={0}
          onClick={() => onSelect(tab.projectId)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onSelect(tab.projectId);
            }
          }}
          onAuxClick={(event) => {
            // Middle-click closes, like browser tabs.
            if (event.button === 1 && canClose) onClose(tab.projectId);
          }}
          className={cn(
            'group/tab flex h-9 max-w-[220px] flex-shrink-0 cursor-pointer select-none items-center gap-2.5 rounded-[11px] px-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            tab.isActive ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
          )}
          title={tab.label}
        >
          <span
            className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md text-[11px] font-bold leading-none text-black/75"
            style={{ backgroundColor: getProjectColor(tab.projectId, tab.label) }}
            aria-hidden
          >
            {tab.label.trim().charAt(0).toUpperCase() || '?'}
          </span>
          <span className="truncate">{tab.label}</span>
          {/* The count gives its place to the close button on hover, so nothing moves. */}
          <span className="relative flex h-5 min-w-5 flex-shrink-0 items-center justify-center">
            <span className={cn(
              'flex h-5 min-w-5 items-center justify-center rounded-full bg-foreground/10 px-1.5 text-[11.5px] tabular-nums text-muted-foreground',
              tab.sessionCount === 0 && 'invisible',
              canClose && 'group-focus-within/tab:invisible group-hover/tab:invisible',
            )}>
              {tab.sessionCount}
            </span>
            {canClose && (
              <button
                type="button"
                aria-label={`Close ${tab.label}`}
                title={`Close ${tab.label}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onClose(tab.projectId);
                }}
                className="absolute inset-0 m-auto flex h-5 w-5 items-center justify-center rounded-md opacity-0 transition-opacity hover:bg-foreground/10 focus-visible:opacity-100 group-hover/tab:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}
