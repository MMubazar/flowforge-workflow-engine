import {
  Braces,
  Circle,
  Clock,
  Code2,
  Globe,
  Mail,
  Sparkles,
  Table2,
  Terminal,
  Webhook,
  type LucideIcon,
} from 'lucide-react';

/**
 * Maps the `icon` string carried by a shared NodeDefinition to a component.
 * Keeping the mapping here (and not in @repo/shared) stops the domain package from
 * depending on React.
 */
const ICONS: Record<string, LucideIcon> = {
  webhook: Webhook,
  globe: Globe,
  braces: Braces,
  terminal: Terminal,
  sparkles: Sparkles,
  clock: Clock,
  code: Code2,
  mail: Mail,
  table: Table2,
};

export function getNodeIcon(name: string): LucideIcon {
  return ICONS[name] ?? Circle;
}
