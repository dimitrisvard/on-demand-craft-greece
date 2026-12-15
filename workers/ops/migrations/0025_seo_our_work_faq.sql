-- SEO work order (15 Dec 2026), rule 2 and Phase 6.2 (Our work, default "Example projects"): data only. The our-work
-- FAQ loses, in all 14 languages, the three items that present the examples as real customer case studies under NDA and
-- offer customer case studies with quotes (items 1, 2 and 4: "Can I see photos or videos of completed projects?", "Can
-- you replicate a process I see in one of these case studies?", "Can you provide case studies for my specific
-- industry?"). None of it is confirmed in FACTS.md. The items are in the same order in every language (checked on
-- 15 Dec). Only a FAQ that still has its five items changes, so running it again changes nothing. Previous values:
-- docs/seo-audit-2026-12-15/our-work-faq-before.json.

UPDATE "content_pages"
SET "faq" = json_remove("faq", '$[3]', '$[1]', '$[0]'),
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE "slug" = 'our-work' AND json_valid("faq") AND json_array_length("faq") = 5;
