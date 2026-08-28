'use client';

import { Keyboard } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const GROUPS: Array<{ title: string; items: Array<[string, string]> }> = [
  {
    title: 'General',
    items: [
      ['⌘/Ctrl + K', 'Command palette'],
      ['⌘/Ctrl + S', 'Save'],
      ['⌘/Ctrl + Z', 'Undo'],
      ['⌘/Ctrl + Shift + Z', 'Redo'],
      ['?', 'This help'],
    ],
  },
  {
    title: 'Canvas',
    items: [
      ['⌘/Ctrl + C', 'Copy selection'],
      ['⌘/Ctrl + V', 'Paste'],
      ['⌘/Ctrl + D', 'Duplicate selection'],
      ['⌘/Ctrl + A', 'Select all'],
      ['Backspace / Delete', 'Delete selection'],
      ['Shift + drag', 'Box-select nodes'],
      ['⌘/Ctrl + click', 'Add to selection'],
    ],
  },
];

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Keyboard className="h-4 w-4" /> Keyboard shortcuts
          </DialogTitle>
          <DialogDescription>Everything here is also in the ⌘K palette.</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {GROUPS.map((group) => (
            <section key={group.title}>
              <h4 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {group.title}
              </h4>
              <dl className="space-y-1.5">
                {group.items.map(([keys, description]) => (
                  <div key={keys} className="flex items-center justify-between gap-4">
                    <dt className="text-xs text-muted-foreground">{description}</dt>
                    <dd>
                      <kbd className="rounded border border-border bg-surface-sunken px-1.5 py-0.5 font-mono text-[10px]">
                        {keys}
                      </kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
