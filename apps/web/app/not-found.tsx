import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <div className="flex h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">404</p>
      <h1 className="text-xl font-semibold">This page does not exist</h1>
      <Button asChild variant="outline" size="sm">
        <Link href="/">Back to workflows</Link>
      </Button>
    </div>
  );
}
