import type { ReactNode } from 'react';
import { GitBranch } from 'lucide-react';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-sunken px-6 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center justify-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <GitBranch className="h-5 w-5" />
          </span>
          <span className="text-lg font-semibold tracking-tight">FlowForge</span>
        </div>
        {children}
      </div>
    </div>
  );
}
