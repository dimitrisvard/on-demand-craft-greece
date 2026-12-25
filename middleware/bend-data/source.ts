// data/bend-rules.json for the Workers (roadmap WP 10.5), or null while it is marked "example" or has a problem. This is
// the second lock behind the flag (the first is its needs list): page, downloads, PDF, sitemap and menus ask it as well.
// Never import this file in React: the example values would end up in the public bundle.
import source from '../../data/bend-rules.json';
import { usableBendData, type BendData } from './rules';

const DATA: BendData | null = usableBendData(source);
export const bendData = (): BendData | null => DATA;
