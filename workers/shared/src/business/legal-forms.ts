// Legal forms of companies as they stand in names, for a regular expression with the flags iu. One list for the radar
// (workers/ops/src/radar/rules.ts) and for lists of exhibitors in the browser (./fairs.ts). No lookbehind here: older
// Safari cannot read it.

export const LEGAL_FORMS = String.raw`gmbh|mbh|kg|kgaa|ohg|ag|se|ug|ltd|limited|llp|plc|inc|llc|corp|corporation|sarl|s\.?a\.?r\.?l|sas|s\.?a\.?s|sasu|sa|s\.a|eurl|snc|s\.n\.c|scop|gie|oy|oyj|ky|ab|aktiebolag|hb|handelsbolag|kb|kommanditbolag|as|a\/s|asa|aps|bv|b\.v|nv|n\.v|srl|s\.r\.l|spa|s\.p\.a|sl|s\.l|slu|lda|kft|zrt|sro|s\.r\.o|sia|uab|ou|filial|soc|societe|société|sté|ets|etablissements?|établissements?`;
