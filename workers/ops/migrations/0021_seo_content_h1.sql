-- SEO work order (15 Dec 2026), Phase 6.1 and 6.2: data only. H1 corrections of content pages:
-- about in it nl pl pt sv da fi nb cs hu ("About Microns Hub" in the language, as en de fr es have; the Hungarian H1
-- was old copy), our-work in all 14 languages (new English H1 "Custom parts we have made", no case-study count),
-- contact hu and education hu (aligned with the other languages). Each UPDATE names the previous H1 in its WHERE
-- clause, so it changes only that value and running it again changes nothing.

UPDATE "content_pages" SET "h1" = 'O společnosti Microns Hub', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'about' AND "language" = 'cs' AND "h1" = 'O nás';

UPDATE "content_pages" SET "h1" = 'Om Microns Hub', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'about' AND "language" = 'da' AND "h1" = 'Om os';

UPDATE "content_pages" SET "h1" = 'Tietoa Microns Hubista', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'about' AND "language" = 'fi' AND "h1" = 'Meistä';

UPDATE "content_pages" SET "h1" = 'A Microns Hubról', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'about' AND "language" = 'hu' AND "h1" = 'Európai gyártás — mérnök által vezérelt, 14 nyelven';

UPDATE "content_pages" SET "h1" = 'Chi è Microns Hub', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'about' AND "language" = 'it' AND "h1" = 'Chi siamo';

UPDATE "content_pages" SET "h1" = 'Om Microns Hub', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'about' AND "language" = 'nb' AND "h1" = 'Om oss';

UPDATE "content_pages" SET "h1" = 'Over Microns Hub', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'about' AND "language" = 'nl' AND "h1" = 'Over ons';

UPDATE "content_pages" SET "h1" = 'O Microns Hub', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'about' AND "language" = 'pl' AND "h1" = 'O nas';

UPDATE "content_pages" SET "h1" = 'Sobre a Microns Hub', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'about' AND "language" = 'pt' AND "h1" = 'Sobre nós';

UPDATE "content_pages" SET "h1" = 'Om Microns Hub', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'about' AND "language" = 'sv' AND "h1" = 'Om oss';

UPDATE "content_pages" SET "h1" = 'Kapcsolat', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'contact' AND "language" = 'hu' AND "h1" = 'Kapcsolat — Microns Hub';

UPDATE "content_pages" SET "h1" = 'Oktatási és kutatási partnerségek', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'education' AND "language" = 'hu' AND "h1" = 'Oktatás és kutatás — gyártási partnerség európai egyetemekkel';

UPDATE "content_pages" SET "h1" = 'Díly na zakázku, které jsme vyrobili', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'cs' AND "h1" = 'Projekty';

UPDATE "content_pages" SET "h1" = 'Specialdele, vi har fremstillet', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'da' AND "h1" = 'Projekter';

UPDATE "content_pages" SET "h1" = 'Kundenspezifische Teile, die wir gefertigt haben', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'de' AND "h1" = 'Referenzen';

UPDATE "content_pages" SET "h1" = 'Custom parts we have made', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'en' AND "h1" = 'Our Work';

UPDATE "content_pages" SET "h1" = 'Piezas a medida que hemos fabricado', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'es' AND "h1" = 'Trabajos';

UPDATE "content_pages" SET "h1" = 'Valmistamiamme mittatilausosia', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'fi' AND "h1" = 'Projektit';

UPDATE "content_pages" SET "h1" = 'Pièces sur mesure que nous avons fabriquées', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'fr' AND "h1" = 'Réalisations';

UPDATE "content_pages" SET "h1" = 'Egyedi alkatrészek, amelyeket gyártottunk', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'hu' AND "h1" = 'Megvalósított projektek — esettanulmányok 11 iparágból';

UPDATE "content_pages" SET "h1" = 'Parti su misura che abbiamo realizzato', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'it' AND "h1" = 'Lavori';

UPDATE "content_pages" SET "h1" = 'Spesialdeler vi har laget', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'nb' AND "h1" = 'Prosjekter';

UPDATE "content_pages" SET "h1" = 'Maatwerkonderdelen die we hebben gemaakt', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'nl' AND "h1" = 'Projecten';

UPDATE "content_pages" SET "h1" = 'Części na zamówienie, które wykonaliśmy', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'pl' AND "h1" = 'Projekty';

UPDATE "content_pages" SET "h1" = 'Peças por medida que fabricámos', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'pt' AND "h1" = 'Projetos';

UPDATE "content_pages" SET "h1" = 'Specialdetaljer vi har tillverkat', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND "language" = 'sv' AND "h1" = 'Projekt';
