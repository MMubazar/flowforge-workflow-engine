'use client';

import { scheduleTriggerConfigSchema } from '@repo/shared';
import { AlertCircle, CalendarClock, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useCronPreviewQuery, useSchedulesQuery } from '@/hooks/use-workflow-queries';
import { useWorkflowEditorStore } from '@/stores/workflow-editor-store';
import { Field } from '../field';
import { fieldErrors, readBoolean, readString } from '../read-config';
import { useConfigForm } from './use-config-form';
import type { NodeConfigFormProps } from './registry';

const COMMON_PRESETS = [
  { label: 'Every 15 minutes', cron: '*/15 * * * *' },
  { label: 'Hourly', cron: '0 * * * *' },
  { label: 'Weekdays at 09:00', cron: '0 9 * * 1-5' },
  { label: 'Daily at midnight', cron: '0 0 * * *' },
  { label: 'Mondays at 08:30', cron: '30 8 * * 1' },
];

export function ScheduleTriggerForm({ node }: NodeConfigFormProps) {
  const { patch, beginEdit } = useConfigForm(node);
  const errors = fieldErrors(scheduleTriggerConfigSchema, node.data.config);

  const workflowId = useWorkflowEditorStore((state) => state.workflowId);
  const dirty = useWorkflowEditorStore((state) => state.dirty);

  const cron = readString(node.data.config, 'cron') || '0 9 * * 1-5';
  const timezone = readString(node.data.config, 'timezone') || 'UTC';
  const active = readBoolean(node.data.config, 'active');

  const preview = useCronPreviewQuery(cron, timezone, true);
  const schedules = useSchedulesQuery(workflowId ?? '');
  const registered = schedules.data?.find((schedule) => schedule.nodeId === node.id);

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-surface-sunken p-3">
        <div className="space-y-0.5">
          <Label htmlFor="schedule-active" className="normal-case tracking-normal text-foreground">
            Schedule active
          </Label>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Off by default. Saving with this on registers the schedule; turning it off (and
            saving) stops it.
          </p>
        </div>
        <Switch
          id="schedule-active"
          checked={active}
          onCheckedChange={(checked) => {
            beginEdit();
            patch({ active: checked });
          }}
        />
      </div>

      {active && dirty && (
        <p className="flex items-start gap-1.5 rounded-lg border border-warning/40 bg-warning/10 p-3 text-[11px] leading-relaxed text-muted-foreground">
          <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0 text-warning" />
          Save the workflow to apply this schedule.
        </p>
      )}

      <Field
        label="Cron expression"
        htmlFor="schedule-cron"
        error={errors.cron}
        hint="Five fields: minute hour day month weekday."
      >
        <Input
          id="schedule-cron"
          value={cron}
          onFocus={beginEdit}
          onChange={(event) => patch({ cron: event.target.value })}
          invalid={Boolean(errors.cron) || preview.isError}
          className="font-mono text-xs"
        />
      </Field>

      <div className="flex flex-wrap gap-1.5">
        {COMMON_PRESETS.map((preset) => (
          <button
            key={preset.cron}
            type="button"
            onClick={() => {
              beginEdit();
              patch({ cron: preset.cron });
            }}
            className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {preset.label}
          </button>
        ))}
      </div>

      <Field
        label="Timezone"
        htmlFor="schedule-timezone"
        error={errors.timezone}
        hint="IANA name, e.g. Europe/Berlin or Asia/Karachi. The cron fires in this zone."
      >
        <Input
          id="schedule-timezone"
          value={timezone}
          onFocus={beginEdit}
          onChange={(event) => patch({ timezone: event.target.value })}
          placeholder="UTC"
          className="font-mono text-xs"
        />
      </Field>

      <section className="space-y-2 rounded-lg border border-border bg-surface-sunken p-3">
        <h4 className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          <CalendarClock className="h-3 w-3" /> Next runs
        </h4>

        {preview.isPending && (
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" /> Calculating…
          </p>
        )}

        {preview.isError && (
          <p className="text-[11px] text-destructive">{preview.error.message}</p>
        )}

        {preview.data && (
          <ol className="space-y-1">
            {preview.data.nextRuns.map((run) => (
              <li key={run} className="font-mono text-[11px] text-muted-foreground">
                {new Date(run).toLocaleString()}
              </li>
            ))}
          </ol>
        )}

        {registered && (
          <p className="border-t border-border pt-2 text-[11px] text-muted-foreground">
            {registered.nextRunAt ? (
              <>
                Registered in the queue · next{' '}
                <span className="font-medium text-foreground">
                  {new Date(registered.nextRunAt).toLocaleString()}
                </span>
              </>
            ) : (
              <Badge variant="outline">Not registered</Badge>
            )}
          </p>
        )}
      </section>

      <p className="rounded-lg border border-border bg-surface-sunken p-3 text-[11px] leading-relaxed text-muted-foreground">
        The trigger outputs{' '}
        <code className="font-mono">{'{{ $node["Schedule Trigger"].json.firedAt }}'}</code>.
        Pressing Run activates every trigger, so a scheduled workflow stays testable by hand.
      </p>
    </div>
  );
}
