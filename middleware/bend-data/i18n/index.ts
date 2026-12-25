// Texts of the bend data page (roadmap WP 10.5) for the Workers (page and PDF): one import per language. The React page loads one
// language at a time instead (src/lib/bendData.ts).
import type { Lang } from '../../types';
import type { BendDataText } from '../types';
import en from './en.json';
import de from './de.json';
import fr from './fr.json';
import es from './es.json';
import it from './it.json';
import nl from './nl.json';
import pl from './pl.json';
import pt from './pt.json';
import sv from './sv.json';
import da from './da.json';
import fi from './fi.json';
import nb from './nb.json';
import hu from './hu.json';
import cs from './cs.json';

const TEXTS: Readonly<Record<Lang, BendDataText>> = { en, de, fr, es, it, nl, pl, pt, sv, da, fi, nb, hu, cs };

export const bendDataText = (lang: Lang): BendDataText => TEXTS[lang] ?? en;
