'use client';

import { TEMPLATE_CATEGORY_LABELS, type WorkflowTemplate } from '@repo/shared';
import { AlertCircle, ArrowLeft, ArrowRight, Loader2, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { usePermissions } from '@/hooks/use-permissions';
import { useInstantiateTemplateMutation, useTemplatesQuery } from '@/hooks/use-template-queries';
import { getNodeIcon } from '@/lib/node-icons';

/**
 * Template gallery.
 *
 * Cloning a template creates a normal workflow in the caller's organization — there is no
 * link back to the template, so editing the clone is just editing a workflow. Templates
 * arrive with credential references empty and schedules inactive, which is why each card
 * lists what the user still has to supply before it will run.
 */
export default function TemplatesPage() {
  const router = useRouter();
  const { data, isPending, isError, error, refetch } = useTemplatesQuery();
  const instantiate = useInstantiateTemplateMutation();
  const { can } = usePermissions();
  const canCreate = can('EDIT_WORKFLOW');

  const [category, setCategory] = useState<string | null>(null);

  const categories = useMemo(() => {
    const found = new Set((data ?? []).map((template) => template.category));
    return [...found];
  }, [data]);

  const visible = useMemo(
    () => (data ?? []).filter((template) => !category || template.category === category),
    [category, data],
  );

  return (
    <div className="mx-auto max-w-5xl px-6 py-12">
      <header className="mb-8">
        <Button variant="ghost" size="sm" asChild className="mb-4 -ml-2 text-muted-foreground">
          <Link href="/">
            <ArrowLeft /> Workflows
          </Link>
        </Button>

        <h1 className="text-2xl font-semibold tracking-tight">Templates</h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Working starting points. Cloning one gives you a normal workflow you own — fill in
          the credentials it needs, and switch on any schedule when you are ready.
        </p>
      </header>

      {categories.length > 1 && (
        <div className="mb-6 flex flex-wrap gap-1.5">
          <FilterChip active={category === null} onClick={() => setCategory(null)}>
            All
          </FilterChip>
          {categories.map((value) => (
            <FilterChip
              key={value}
              active={category === value}
              onClick={() => setCategory(value)}
            >
              {TEMPLATE_CATEGORY_LABELS[value as WorkflowTemplate['category']] ?? value}
            </FilterChip>
          ))}
        </div>
      )}

      {instantiate.isError && (
        <div className="mb-6 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
          <span className="font-medium text-destructive">Could not create workflow: </span>
          <span className="text-muted-foreground">{instantiate.error.message}</span>
        </div>
      )}

      {isPending && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-[176px] w-full" />
          <Skeleton className="h-[176px] w-full" />
          <Skeleton className="h-[176px] w-full" />
          <Skeleton className="h-[176px] w-full" />
        </div>
      )}

      {isError && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <AlertCircle className="h-4 w-4" /> Could not load templates
            </CardTitle>
            <CardDescription>{error.message}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      )}

      {visible.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {visible.map((template) => {
            const Icon = getNodeIcon(template.icon);
            const pending =
              instantiate.isPending && instantiate.variables?.id === template.id;

            return (
              <Card key={template.id} className="flex h-full flex-col">
                <CardHeader className="flex-1">
                  <div className="mb-2 flex items-start justify-between gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
                      <Icon className="h-4 w-4" />
                    </span>
                    <Badge variant="outline">
                      {TEMPLATE_CATEGORY_LABELS[template.category]}
                    </Badge>
                  </div>

                  <CardTitle className="text-sm">{template.name}</CardTitle>
                  <CardDescription className="text-xs leading-relaxed">
                    {template.description}
                  </CardDescription>

                  <p className="mt-2 text-[11px] text-muted-foreground">
                    <span className="font-medium">{template.nodes.length} nodes</span>
                    {template.requires.length > 0 && ` · needs ${template.requires.join(', ')}`}
                  </p>
                </CardHeader>

                <CardContent>
                  <Button
                    size="sm"
                    className="w-full"
                    disabled={!canCreate || instantiate.isPending}
                    onClick={() =>
                      instantiate.mutate(
                        { id: template.id },
                        { onSuccess: (workflow) => router.push(`/workflows/${workflow.id}`) },
                      )
                    }
                  >
                    {pending ? <Loader2 className="animate-spin" /> : <Sparkles />}
                    Use this template
                    {!pending && <ArrowRight />}
                  </Button>

                  {!canCreate && (
                    <p className="mt-2 text-center text-[11px] text-muted-foreground">
                      Your role cannot create workflows.
                    </p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        active
          ? 'border-primary/50 bg-primary/10 text-primary'
          : 'border-border text-muted-foreground hover:text-foreground'
      }`}
    >
      {children}
    </button>
  );
}
