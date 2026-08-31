import { Inbox, PenLine, Send, Sparkles } from 'lucide-react';
import { Fragment, type CSSProperties } from 'react';

/**
 * A four-node email workflow, drawn the way the editor draws one and animated the way a
 * real run looks: each node wakes in turn, with a pulse travelling the edge ahead of it.
 *
 * Deliberately not React Flow — this is a static decoration, and the canvas library is
 * far too much to load on a page whose job is a login form. The node chrome mirrors
 * `features/editor/nodes` closely enough that the sign-in page previews the product.
 *
 * Geometry is hard-coded because there are only four nodes: each card is 188px wide
 * inside a 300px track, so a card at offset `x` has its ports at `x + 94`. The
 * connector paths below join those centres, which is what keeps the port dots and the
 * curves aligned without any measurement at runtime.
 */

const CARD_WIDTH = 188;
const TRACK_WIDTH = 300;

interface Step {
  icon: typeof Inbox;
  title: string;
  kind: string;
  /** Left offset inside the track, in px. */
  offset: number;
}

const STEPS: Step[] = [
  { icon: Inbox, title: 'New email', kind: 'Trigger', offset: 0 },
  { icon: Sparkles, title: 'Classify intent', kind: 'AI model', offset: 92 },
  { icon: PenLine, title: 'Draft reply', kind: 'AI model', offset: 24 },
  { icon: Send, title: 'Send', kind: 'Gmail', offset: 104 },
];

/** One curve per gap, from the port of STEPS[i] down to the port of STEPS[i + 1]. */
const CONNECTORS = [
  'M94 0 C94 22 186 18 186 40',
  'M186 0 C186 22 118 18 118 40',
  'M118 0 C118 22 198 18 198 40',
];

/** Nodes wake 1.6s apart; the edge pulse leaves 0.8s before the node it feeds. */
const STEP_INTERVAL_S = 1.6;
const EDGE_LEAD_S = 0.8;

function delay(seconds: number): CSSProperties {
  return { '--ff-delay': `${seconds}s` } as CSSProperties;
}

export function FlowPreview() {
  return (
    <div aria-hidden="true" style={{ width: TRACK_WIDTH }} className="relative select-none">
      {STEPS.map((step, index) => {
        const Icon = step.icon;

        return (
          <Fragment key={step.title}>
            {index > 0 && (
              <svg
                viewBox={`0 0 ${TRACK_WIDTH} 40`}
                className="h-10 w-full overflow-visible"
                fill="none"
              >
                <path d={CONNECTORS[index - 1]} stroke="hsl(var(--border))" strokeWidth="1.5" />
                <path
                  className="ff-flow-edge"
                  style={delay(EDGE_LEAD_S + (index - 1) * STEP_INTERVAL_S)}
                  d={CONNECTORS[index - 1]}
                  pathLength={100}
                  strokeDasharray="12 200"
                  stroke="hsl(var(--primary))"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </svg>
            )}

            <div
              className="ff-flow-node relative rounded-lg border border-border bg-surface-raised px-3 py-2.5 shadow-node"
              style={{
                ...delay(index * STEP_INTERVAL_S),
                width: CARD_WIDTH,
                marginLeft: step.offset,
              }}
            >
              {index > 0 && <Port className="-top-1" />}
              {index < STEPS.length - 1 && <Port className="-bottom-1" />}

              <div className="flex items-center gap-2.5">
                <span className="ff-flow-chip flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium leading-tight text-foreground">
                    {step.title}
                  </p>
                  <p className="truncate font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    {step.kind}
                  </p>
                </div>
              </div>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

/** The editor's connection handle, at the same size and offset the canvas uses. */
function Port({ className }: { className: string }) {
  return (
    <span
      className={`absolute left-1/2 h-2 w-2 -translate-x-1/2 rounded-full border-2 border-surface-sunken bg-muted-foreground ${className}`}
    />
  );
}
