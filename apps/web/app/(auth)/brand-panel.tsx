import { Eye, Lock, RotateCcw } from 'lucide-react';
import { BrandMark } from './brand-mark';
import { FlowPreview } from './flow-preview';

/**
 * The three claims are the product's stated principles, not marketing: observable runs,
 * retries with error branches, encrypted credentials. Each one is something the app
 * actually does, so the panel does not promise more than the form leads to.
 */
const PROOF_POINTS = [
  { icon: Eye, label: 'Every step visible' },
  { icon: RotateCcw, label: 'Retries and error branches' },
  { icon: Lock, label: 'Credentials encrypted at rest' },
];

export function BrandPanel() {
  return (
    <aside className="relative hidden overflow-hidden border-r border-border bg-surface-sunken lg:flex lg:flex-col lg:px-14 lg:py-12">
      {/* The canvas ground — same dot grid the editor uses — so the page reads as this
          product rather than as a generic sign-in screen. */}
      <div aria-hidden="true" className="ff-auth-grid absolute inset-0 opacity-70" />
      <div aria-hidden="true" className="ff-auth-glow absolute inset-0" />

      {/* Capped and centred so the column stays composed on very wide displays instead
          of stranding the copy against the left edge. */}
      <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col justify-between">
        <div className="flex items-center gap-2.5">
          <BrandMark className="h-9 w-9" />
          <span className="text-lg font-semibold tracking-tight">FlowForge</span>
        </div>

        <div className="flex flex-col gap-12 py-12">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-primary">
              AI email automation
            </p>
            <p className="mt-4 text-[2.5rem] font-semibold leading-[1.08] tracking-tight text-foreground">
              Your inbox,
              <br />
              on autopilot.
            </p>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              Wire up a trigger, a model and an action. Then watch each run move through the graph,
              one node at a time.
            </p>
          </div>

          <FlowPreview />
        </div>

        <ul className="flex flex-col gap-2.5">
          {PROOF_POINTS.map(({ icon: Icon, label }) => (
            <li key={label} className="flex items-center gap-2.5 text-xs text-muted-foreground">
              <Icon className="h-3.5 w-3.5 shrink-0 text-primary/80" />
              {label}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
