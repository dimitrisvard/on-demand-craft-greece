// Texts of the page for design offices for the Worker: one import per language. The React page loads one
// language at a time instead (src/lib/designOffices.ts).
import type { Lang } from '../../types';
import type { DesignOfficesText } from '../types';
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

const TEXTS: Readonly<Record<Lang, DesignOfficesText>> = { en, de, fr, es, it, nl, pl, pt, sv, da, fi, nb, hu, cs };

export const designOfficesText = (lang: Lang): DesignOfficesText => TEXTS[lang] ?? en;
