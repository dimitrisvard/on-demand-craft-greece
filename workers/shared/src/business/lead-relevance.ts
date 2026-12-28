// Is a public post about making parts at all? Used by the collectors (a post that is not can never be a high or medium
// lead) and by the Lead Feed (which hides the ones stored before this rule). Pure.
//
// The owner's keywords alone let everyday posts through: "one-off", "outsource", "any recommendations" and "in Europe"
// say nothing about manufacturing. So a lead must also name a process, a workshop material, or something only a buyer or
// maker of parts writes. Words with a common other meaning ("turning", "grinding", "prototype") do not count.

const MAKING = new RegExp(
  [
    'cnc', 'machin(?:ed|ist|ists)', '(?:re)?machining', 'machine shops?', 'can machine (?:this|these|it|my|an?|some|parts)', 'job shops?', 'mill(?:ed|ing) (?:part|parts|machine|shop|service)', 'lathes?', 'sheet ?metal', 'metal ?work(?:ing)?',
    'laser[- ]?cut(?:ting)?', 'water ?jet', 'plasma cut(?:ting)?', 'press brake', 'edm', 'weld(?:ed|er|ing|ment|ments)?', 'fabricat(?:e|ed|ing|ion|or|ors)',
    '3d[- ]?print(?:ed|er|ers|ing|s)?', 'sls', 'injection[- ]mou?ld(?:ed|ing|s)?', 'mou?ld(?:ing|maker)', 'die[- ]?cast(?:ing)?', 'extrusions?',
    'anodi[sz](?:ed|ing)', 'powder[- ]coat(?:ed|ing)?', 'stainless', 'alumini?um', 'brass', 'titanium', 'delrin', 'peek',
    '(?:custom|metal|plastic|machined|spare|prototype) parts?', 'brackets?', 'step files?', 'dxf', 'solidworks', 'fusion 360',
    'manufactur(?:e|ed|er|ers|ing)', 'rapid prototyping', 'xometry', 'protolabs', 'hubs\\.com', 'pcbway', 'jlc ?cnc', 'sendcutsend', 'fractory',
  ].map((w) => `(?:${w})`).join('|').replace(/^/, '(?<![a-z0-9])(?:').replace(/$/, ')(?![a-z0-9])'),
  'i',
);

export const aboutMaking = (text: string): boolean => MAKING.test(text);
