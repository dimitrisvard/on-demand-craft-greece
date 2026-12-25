// What the outcome of an answer of the website assistant says about the website (roadmap WP 3.3). Pure; used by the
// dashboard, by the list of asked questions and by the topic input of WP 7.1, so that all three mean the same.
//
//   missingTopic(outcome)   the website has no answer to this question: a possible new article
//   outcomeKnown(outcome)   false after a technical failure ('failed', or no answer stored): it says nothing about the pages
//
// Values: Outcome in workers/ops/src/chat/answer.ts. 'filtered' counts as missing: no sentence was backed by a page.
// 'refused' (the model declined) is neither an answer nor a missing topic.

export const missingTopic = (outcome: string | null): boolean => outcome === 'no_answer' || outcome === 'filtered';

export const outcomeKnown = (outcome: string | null): boolean => outcome !== null && outcome !== 'failed';
