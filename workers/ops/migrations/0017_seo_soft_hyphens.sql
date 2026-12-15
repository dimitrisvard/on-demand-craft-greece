-- SEO work order (15 Dec 2026), Phase 5.7: data only. Soft hyphens (U+00AD) are removed from every text and JSON
-- column of service_pages and content_pages (Danish, Finnish and Norwegian rows carry them, inside headings too).
-- Line breaks in long words come from CSS (hyphens: auto with the page's lang, src/design/design.css). Both forms
-- are removed: the character itself and the JSON escape \u00ad. Only rows that contain one change; running it again
-- changes nothing. The previous values are in the D1 Time Travel history (the change only drops an invisible
-- character).
UPDATE "service_pages"
SET "title" = replace(replace("title", char(173), ''), '\u00ad', ''),
    "meta_description" = replace(replace("meta_description", char(173), ''), '\u00ad', ''),
    "h1" = replace(replace("h1", char(173), ''), '\u00ad', ''),
    "tagline" = replace(replace("tagline", char(173), ''), '\u00ad', ''),
    "lead_paragraph" = replace(replace("lead_paragraph", char(173), ''), '\u00ad', ''),
    "capabilities" = replace(replace("capabilities", char(173), ''), '\u00ad', ''),
    "applications" = replace(replace("applications", char(173), ''), '\u00ad', ''),
    "materials" = replace(replace("materials", char(173), ''), '\u00ad', ''),
    "tolerances" = replace(replace("tolerances", char(173), ''), '\u00ad', ''),
    "process_steps" = replace(replace("process_steps", char(173), ''), '\u00ad', ''),
    "lead_times" = replace(replace("lead_times", char(173), ''), '\u00ad', ''),
    "faq" = replace(replace("faq", char(173), ''), '\u00ad', ''),
    "differentiators" = replace(replace("differentiators", char(173), ''), '\u00ad', ''),
    "cross_links" = replace(replace("cross_links", char(173), ''), '\u00ad', ''),
    "internal_links" = replace(replace("internal_links", char(173), ''), '\u00ad', ''),
    "schema_offer" = replace(replace("schema_offer", char(173), ''), '\u00ad', ''),
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE instr("title", char(173)) > 0 OR instr("title", '\u00ad') > 0 OR instr("meta_description", char(173)) > 0 OR instr("meta_description", '\u00ad') > 0 OR instr("h1", char(173)) > 0 OR instr("h1", '\u00ad') > 0 OR instr("tagline", char(173)) > 0 OR instr("tagline", '\u00ad') > 0 OR instr("lead_paragraph", char(173)) > 0 OR instr("lead_paragraph", '\u00ad') > 0 OR instr("capabilities", char(173)) > 0 OR instr("capabilities", '\u00ad') > 0 OR instr("applications", char(173)) > 0 OR instr("applications", '\u00ad') > 0 OR instr("materials", char(173)) > 0 OR instr("materials", '\u00ad') > 0 OR instr("tolerances", char(173)) > 0 OR instr("tolerances", '\u00ad') > 0 OR instr("process_steps", char(173)) > 0 OR instr("process_steps", '\u00ad') > 0 OR instr("lead_times", char(173)) > 0 OR instr("lead_times", '\u00ad') > 0 OR instr("faq", char(173)) > 0 OR instr("faq", '\u00ad') > 0 OR instr("differentiators", char(173)) > 0 OR instr("differentiators", '\u00ad') > 0 OR instr("cross_links", char(173)) > 0 OR instr("cross_links", '\u00ad') > 0 OR instr("internal_links", char(173)) > 0 OR instr("internal_links", '\u00ad') > 0 OR instr("schema_offer", char(173)) > 0 OR instr("schema_offer", '\u00ad') > 0;

UPDATE "content_pages"
SET "title" = replace(replace("title", char(173), ''), '\u00ad', ''),
    "meta_description" = replace(replace("meta_description", char(173), ''), '\u00ad', ''),
    "h1" = replace(replace("h1", char(173), ''), '\u00ad', ''),
    "tagline" = replace(replace("tagline", char(173), ''), '\u00ad', ''),
    "lead_paragraph" = replace(replace("lead_paragraph", char(173), ''), '\u00ad', ''),
    "sections" = replace(replace("sections", char(173), ''), '\u00ad', ''),
    "faq" = replace(replace("faq", char(173), ''), '\u00ad', ''),
    "cross_links" = replace(replace("cross_links", char(173), ''), '\u00ad', ''),
    "internal_links" = replace(replace("internal_links", char(173), ''), '\u00ad', ''),
    "structured_data" = replace(replace("structured_data", char(173), ''), '\u00ad', ''),
    "updated_at" = rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'
WHERE instr("title", char(173)) > 0 OR instr("title", '\u00ad') > 0 OR instr("meta_description", char(173)) > 0 OR instr("meta_description", '\u00ad') > 0 OR instr("h1", char(173)) > 0 OR instr("h1", '\u00ad') > 0 OR instr("tagline", char(173)) > 0 OR instr("tagline", '\u00ad') > 0 OR instr("lead_paragraph", char(173)) > 0 OR instr("lead_paragraph", '\u00ad') > 0 OR instr("sections", char(173)) > 0 OR instr("sections", '\u00ad') > 0 OR instr("faq", char(173)) > 0 OR instr("faq", '\u00ad') > 0 OR instr("cross_links", char(173)) > 0 OR instr("cross_links", '\u00ad') > 0 OR instr("internal_links", char(173)) > 0 OR instr("internal_links", '\u00ad') > 0 OR instr("structured_data", char(173)) > 0 OR instr("structured_data", '\u00ad') > 0;
