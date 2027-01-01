/** Used by KvnSidebarHeader and SidebarCollapsed: the Kvn AI robot on a plain tile that follows the theme. */
export default function KvnLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="9" className="fill-foreground" />
      <g className="stroke-background" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 13h14v9a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2zM16 13V8.5" strokeWidth="2.4" />
        <path d="M13.5 18v1M18.5 18v1" strokeWidth="2.6" />
      </g>
    </svg>
  );
}
