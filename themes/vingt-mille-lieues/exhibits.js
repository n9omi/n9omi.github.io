// The salon's catalogue and the soundings of the dive. One entry per section of the site.
// `node` is the Blender object the exhibit lives in; `depth` is where the dive passes it.
const FLICKR = 'https://www.flickr.com/photos/kuruntang/albums/72177720323354601';
const SPOTIFY = 'https://open.spotify.com/playlist/0TKUS1V4Awm7Hsk1J2kLBo';

export const EXHIBITS = [
  { id: 'maps', name: 'Maps', href: '/maps/', node: 'obj_maps', kicker: 'The chart table',
    label: 'Charts of the voyage, weighted at the corners.',
    line: 'She learned a city from its lots, its flood lines, and the parts of the grid running short of power.', depth: 30 },
  { id: 'commodities', name: 'Commodities', href: '/commodities/', node: 'case_commodities', kicker: 'Case I',
    label: 'Gold ingots, raised from the galleons sunk in Vigo Bay.',
    line: 'Gold on the sea floor, oil in the holds, soybeans crossing overhead: prices moving with the weather of the whole world.', depth: 150 },
  { id: 'energy', name: 'Energy', href: '/energy/', node: 'case_energy', kicker: 'Case II',
    label: 'A Bunsen cell. The ship ran on electricity.',
    line: 'The ship ran on electricity, and so does the city. Who decides what gets built, and who pays for it?', depth: 300 },
  { id: 'econometrics', name: 'Econometrics', href: '/econometrics/', node: 'case_econometrics', kicker: 'Case III',
    label: 'A manometer: one gauge, one needle.',
    line: 'She put the same question to every instrument on board. Would you have seen it coming?', depth: 500 },
  { id: 'ml', name: 'ML', href: '/ml/', node: 'case_ml', kicker: 'Case IV',
    label: 'A chambered shell, grown along a logarithmic spiral.',
    line: 'When a machine said eighty percent, she wanted proof that it meant it.', depth: 700 },
  { id: 'labor', name: 'Labor', href: '/labor/', node: 'case_labor', kicker: 'Case V',
    label: 'A diving helmet, for work on the sea floor.',
    line: 'Who leaves, who stays, and who takes over the work at home.', depth: 900 },
  { id: 'law', name: 'Law', href: '/law/', node: 'case_law', kicker: 'Case VI',
    label: 'A balance, true to a grain.',
    line: 'Rules for the new machines arrived one notice at a time. She kept a ledger.', depth: 1100 },
  { id: 'whb', name: 'Workers Hotline Bling', href: '/workersHLB/', node: 'case_whb', kicker: 'Case VII',
    label: 'A conch, for calling across water.',
    line: 'Some messages arrive with no return address.', depth: 1500 },
  { id: 'mathnotes', name: 'Math Notes', href: '/math-notes/', node: 'case_mathnotes', kicker: 'Case VIII',
    label: 'A sea urchin: symmetry in fives.',
    line: 'Below the reach of daylight, only the mathematics still made sense.', depth: 2000 },
  { id: 'film35', name: '35mm', href: FLICKR, node: 'case_film35', kicker: 'Case IX', photo: true,
    label: 'A brass lens.',
    line: 'Photographs, shot on 35mm since 2012, on every continent but one.', depth: 2600 },
  { id: 'radio', name: 'Radio', href: SPOTIFY, node: 'obj_radio', kicker: 'The organ', squid: true,
    label: 'Seventeen pipes, and a bench for one.',
    line: 'Something vast moved past the lantern. She put on a song.', depth: 3200 },
  { id: 'publications', name: 'Publications', href: '/publications/', node: 'obj_publications', kicker: 'The library',
    label: 'Bound volumes, salt-stained at the spine.',
    line: 'Some of it was written down.', depth: 3800 },
  { id: 'cv', name: 'CV', href: '/cv/', node: 'case_cv', kicker: 'Case X',
    label: 'The log, open at the latest page.',
    line: 'The record, in order.', depth: 4400 },
  { id: 'github', name: 'GitHub', href: 'https://github.com/n9omi', node: 'case_github', kicker: 'Case XI',
    label: 'Branching coral.',
    line: 'The work, in the open, branch by branch.', depth: 5000 },
  { id: 'smile', name: ':)', href: '/img/smile.jpg', node: 'case_smile', kicker: 'Case XII', smile: true,
    label: 'A starfish.',
    line: 'Someone smiling back.', depth: 5600 },
  { id: 'contact', name: 'Contact', href: 'https://www.linkedin.com/in/naomitinga/', go: 'LinkedIn', node: 'obj_contact', kicker: 'The basin', contact: true,
    label: 'A pearl, in the shell of a giant clam.',
    line: 'At the bottom of the sea, a city older than any chart.', depth: 6000 },
];

// the dive opens at the surface, then passes each exhibit in turn
export const STOPS = [{ id: 'surface', depth: 0, line: 'The iron panels slid back. Outside, the sea was lit like the inside of a lantern.' }]
  .concat(EXHIBITS.map((e) => ({ id: e.id, depth: e.depth, line: e.line, exhibit: e })));
