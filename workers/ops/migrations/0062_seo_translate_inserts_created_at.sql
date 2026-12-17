-- SEO work order (15 Dec 2026), Phase 8: data only. The language versions created by migrations 0036-0061
-- (revision change sets translate-insert-seo-repair-bNN) were inserted with created_at = the time of the insert, so
-- all of them shared one timestamp: they went to the top of their language's blog list and of the home page's
-- newest guides, in an order the list query left open. They are translations of older English articles, so they take
-- the English row's created_at (the date the article was first published); updated_at stays the insert time.
-- Previous value: the insert time, which the row's own marker revision (field content, change set
-- translate-insert-seo-repair-bNN) carries as its created_at (article_revisions accepts no created_at field).
-- Idempotent.
UPDATE "articles"
  SET "created_at" = (SELECT en."created_at" FROM "articles" en WHERE en."translation_id" = "articles"."translation_id" AND en."language" = 'en')
  WHERE "id" IN (SELECT "article_id" FROM "article_revisions" WHERE "field" = 'content' AND "change_set" LIKE 'translate-insert-seo-repair-b%')
    AND EXISTS (SELECT 1 FROM "articles" en WHERE en."translation_id" = "articles"."translation_id" AND en."language" = 'en');
