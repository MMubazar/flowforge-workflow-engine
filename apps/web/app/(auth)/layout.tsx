import type { ReactNode } from 'react';
import { BrandMark } from './brand-mark';
import { BrandPanel } from './brand-panel';

/**
 * Split shell: the brand panel explains what the product is, the right column does the
 * one job the page has.
 *
 * Below `lg` the panel is dropped — on a phone the form is the whole point, and the
 * diagram would push the fields under the fold — so the identity is carried instead by
 * the wordmark, one line of positioning, and the same ground the panel uses.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <BrandPanel />

      <main className="relative flex items-center justify-center px-6 py-12">
        <div aria-hidden="true" className="ff-auth-grid absolute inset-0 opacity-50 lg:hidden" />
        <div aria-hidden="true" className="ff-auth-glow absolute inset-0 lg:hidden" />

        <div className="relative w-full max-w-sm">
          <div className="mb-10 lg:hidden">
            <div className="flex items-center gap-2.5">
              <BrandMark className="h-8 w-8" />
              <span className="text-base font-semibold tracking-tight">FlowForge</span>
            </div>
            <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.22em] text-primary">
              AI email automation
            </p>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
