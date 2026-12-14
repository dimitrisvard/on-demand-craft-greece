import {
  Plane, Car, Stethoscope, Bot, Cpu, Zap, ShoppingBag, Cog, FlaskConical, Anchor, Factory, type LucideIcon,
} from 'lucide-react';

/** Decorative lucide icon for an industry anchor (aerospace, automotive, ...). Unknown anchors get a factory. */
const ICONS: Array<[string, LucideIcon]> = [
  ['aerospace', Plane],
  ['automotive', Car],
  ['medical', Stethoscope],
  ['robotics', Bot],
  ['electronics', Cpu],
  ['energy', Zap],
  ['consumer', ShoppingBag],
  ['industrial', Cog],
  ['machine', Cog],
  ['research', FlaskConical],
  ['marine', Anchor],
];

export function industryIcon(anchor: string): LucideIcon {
  const id = anchor.toLowerCase();
  return ICONS.find(([k]) => id.startsWith(k))?.[1] ?? Factory;
}
