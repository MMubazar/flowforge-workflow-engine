import { cn } from '@/lib/utils';

/**
 * The app icon (`app/icon.svg`) as a component: one input branching into two outputs.
 *
 * The tile gradient is a CSS gradient rather than an SVG `<linearGradient>` so the mark
 * can appear more than once in a document — the panel wordmark and the small-screen
 * header are both mounted — without duplicate gradient ids.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-lg',
        'bg-gradient-to-br from-[#A78BFA] to-[#5B3FD6]',
        className,
      )}
    >
      <svg viewBox="0 0 32 32" fill="none" className="h-full w-full">
        <g stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" opacity="0.95">
          <path d="M11.5 16h2.6c1.5 0 1.9-1.1 1.9-2.6s.5-2.6 2-2.6h2.5" />
          <path d="M11.5 16h2.6c1.5 0 1.9 1.1 1.9 2.6s.5 2.6 2 2.6h2.5" />
        </g>
        <g fill="#FFFFFF">
          <circle cx="9" cy="16" r="3.1" />
          <circle cx="23" cy="10.8" r="2.6" />
          <circle cx="23" cy="21.2" r="2.6" />
        </g>
      </svg>
    </span>
  );
}
