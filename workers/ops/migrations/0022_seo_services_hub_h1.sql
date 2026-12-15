-- SEO work order (15 Dec 2026), Phase 6.2: data only. Services hub: the H1 ("European On-Demand Manufacturing
-- Services") said something else than the title ("Manufacturing Services for Custom Parts"). The H1 becomes the
-- title's phrase in every language; the English title takes the same sentence case. Each UPDATE names the previous
-- value in its WHERE clause (re-running changes nothing).

UPDATE "service_pages" SET "h1" = 'Výrobní služby pro zakázkovou výrobu dílů', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'cs' AND "h1" = 'Evropské on-demand výrobní služby';

UPDATE "service_pages" SET "h1" = 'Produktionsydelser: specialfremstillede dele', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'da' AND "h1" = 'Europæiske on-demand produktionsydelser';

UPDATE "service_pages" SET "h1" = 'Fertigungsdienstleistungen für Teile nach Maß', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'de' AND "h1" = 'Europäische On-Demand-Fertigungsdienstleistungen';

UPDATE "service_pages" SET "title" = 'Manufacturing services for custom parts | Microns Hub', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'en' AND "title" = 'Manufacturing Services for Custom Parts | Microns Hub';

UPDATE "service_pages" SET "h1" = 'Manufacturing services for custom parts', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'en' AND "h1" = 'European On-Demand Manufacturing Services';

UPDATE "service_pages" SET "h1" = 'Servicios de fabricación de piezas a medida', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'es' AND "h1" = 'Servicios de fabricación bajo demanda en Europa';

UPDATE "service_pages" SET "h1" = 'Valmistuspalvelut mittatilausosille Euroopassa', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'fi' AND "h1" = 'Eurooppalaiset on-demand-valmistuspalvelut';

UPDATE "service_pages" SET "h1" = 'Services de fabrication de pièces sur mesure', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'fr' AND "h1" = 'Services de fabrication européens à la demande';

UPDATE "service_pages" SET "h1" = 'Gyártási szolgáltatások egyedi alkatrészekhez', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'hu' AND "h1" = 'Európai on-demand gyártási szolgáltatások';

UPDATE "service_pages" SET "h1" = 'Servizi di produzione di parti su misura', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'it' AND "h1" = 'Servizi di produzione su richiesta in Europa';

UPDATE "service_pages" SET "h1" = 'Produksjonstjenester for spesialdeler', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'nb' AND "h1" = 'Europeiske on-demand-produksjonstjenester';

UPDATE "service_pages" SET "h1" = 'Productiediensten voor onderdelen op maat', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'nl' AND "h1" = 'Europese productiediensten op aanvraag';

UPDATE "service_pages" SET "h1" = 'Usługi produkcyjne: części na zamówienie', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'pl' AND "h1" = 'Europejskie usługi produkcji na zamówienie';

UPDATE "service_pages" SET "h1" = 'Serviços de fabrico de peças por medida', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'pt' AND "h1" = 'Serviços Europeus de Fabrico a Pedido';

UPDATE "service_pages" SET "h1" = 'Tillverkningstjänster för specialdetaljer', "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'index' AND "language" = 'sv' AND "h1" = 'Europeiska on-demand tillverkningstjänster';
