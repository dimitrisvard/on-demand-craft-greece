import { Cog, Layers, Printer, Container, SprayCan, Zap, Factory, type LucideIcon } from 'lucide-react';

/** Decorative lucide icon per service slug (service cards and lists). */
const ICONS: Record<string, LucideIcon> = {
  'cnc-machining': Cog,
  'sheet-metal': Layers,
  '3d-printing': Printer,
  'injection-molding': Container,
  'surface-finishes': SprayCan,
  'rapid-prototyping': Zap,
};

export function serviceIcon(slug: string): LucideIcon {
  return ICONS[slug] ?? Factory;
}
