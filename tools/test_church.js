'use strict';
// Church Latin tier 1: every Mass token has a lemma, every new entry declines,
// and turning Church mode on or off does not rewrite Leitner cards.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const Morph = require('../morph.js');
const Church = require('../church.js');
const root = path.join(__dirname, '..');
const classical = JSON.parse(fs.readFileSync(path.join(root, 'data/words.json'), 'utf8')).filter(w => !w.d);
const pack = JSON.parse(fs.readFileSync(path.join(root, 'data/church/tier1.json'), 'utf8'));
const plain = s => Morph.plain(s).toLowerCase();
const key = la => Church.headKey(la, Morph.plain);

let n = 0;
const ok = (cond, msg) => { assert(cond, msg); n++; };

const POS = new Set(['noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'interjection', 'indeclinable', 'prefix']);
const INFLECTED = new Set(['noun', 'verb', 'adjective', 'pronoun']);

ok(Array.isArray(pack.words) && pack.words.length > 0, 'church words');
ok(Array.isArray(pack.overlays) && pack.overlays.length > 0, 'overlays');
ok(Array.isArray(pack.texts) && pack.texts.length >= 8, 'texts');
ok(Array.isArray(pack.lessons) && pack.lessons.length >= 6 && pack.lessons.length <= 10, 'lesson count');
ok(pack.about && /Missale Romanum/.test(pack.about.sources), 'missal credit');
ok(/Clementine/.test(pack.about.sources) && /Nunn/.test(pack.about.sources) && /Beeson/.test(pack.about.sources) && /Harden/.test(pack.about.sources), 'other credits');
ok(/Ecclesiastical/.test(pack.about.pronunciation) && /tsi/.test(pack.about.pronunciation), 'pronunciation note');

const ids = new Set();
const churchKeys = new Map();
for (const w of pack.words) {
  ok(Number.isInteger(w.id) && w.id >= 10000, 'church id ' + w.id);
  ok(!ids.has(w.id), 'duplicate church id ' + w.id);
  ids.add(w.id);
  ok(typeof w.la === 'string' && w.la.trim(), 'la ' + w.id);
  ok(typeof w.en === 'string' && w.en.trim(), 'en ' + w.id);
  ok(POS.has(w.pos), 'pos ' + w.la);
  ok(w.church === true, 'church flag ' + w.la);
  const k = key(w.la);
  ok(!churchKeys.has(k), 'duplicate church lemma ' + k);
  churchKeys.set(k, w);
  const a = Morph.analyze(w);
  ok(!a.skip || !/error|not recognized|could not|unrecognized|unusual|Greek/.test(a.skip), 'analyze ' + w.la + ' ' + a.skip);
  if (INFLECTED.has(w.pos)) {
    ok(a.tbl && !a.skip, 'paradigm ' + w.la + ' ' + (a.skip || ''));
    for (const cell of Object.keys(a.tbl)) {
      const forms = [].concat(a.tbl[cell]);
      ok(forms.length && forms.every(f => typeof f === 'string' && f.trim()), 'empty form ' + w.la + ' ' + cell);
    }
  }
}

const classicalIds = new Set(classical.map(w => w.id));
const classicalKeys = new Map();
for (const w of classical) {
  ok(!ids.has(w.id), 'church id collides with ' + w.id);
  const k = key(w.la);
  if (!classicalKeys.has(k)) classicalKeys.set(k, []);
  classicalKeys.get(k).push(w);
}
for (const [k, w] of churchKeys) {
  if (classicalKeys.has(k)) ok(w.homograph === true, 'church lemma duplicates Diederich without homograph: ' + k);
  else ok(!w.homograph, 'homograph flag on a new lemma ' + k);
}

const overlayKeys = new Set();
for (const o of pack.overlays) {
  const k = plain(o.lemma);
  ok(!overlayKeys.has(k), 'duplicate overlay ' + k);
  overlayKeys.add(k);
  ok(classicalKeys.has(k), 'overlay is not a Diederich lemma ' + k);
  ok(!churchKeys.has(k), 'overlay is also a new church word ' + k);
  ok(typeof o.en === 'string' && o.en.trim(), 'overlay gloss ' + k);
  if (o.la) ok(key(o.la) === k, 'overlay spelling changes the lemma ' + k);
}

const known = new Set([...classicalKeys.keys(), ...churchKeys.keys()]);
let tokens = 0;
for (const tok of Church.tokensOf(pack)) {
  tokens++;
  ok(known.has(tok.lemma), 'unresolved ' + tok.section + ' ' + tok.surface + ' -> ' + tok.lemma);
}
ok(tokens > 400, 'token count');

for (const l of pack.lessons) {
  ok(l.id && l.title && l.sum && l.sec === 'The Mass', 'lesson shape ' + l.id);
  ok(Array.isArray(l.sections) && l.sections.length, 'lesson sections ' + l.id);
  for (const sid of l.sections) ok(pack.texts.some(t => t.id === sid), 'missing section ' + sid);
  for (const k of l.words || []) ok(known.has(k), 'lesson word ' + l.id + ' ' + k);
  ok(l.quiz && l.quiz.t === 'mc' && l.quiz.qs.length >= 3, 'quiz ' + l.id);
}

// Progress: toggling the mode hides Church-only cards and does not rewrite any card.
const shared = classical[0];
const church = pack.words[0];
const cards = {};
cards['r:' + shared.id] = { box: 3, due: 10 };
cards['p:' + shared.id] = { box: 2, due: 11 };
cards['r:' + church.id] = { box: 4, due: 0 };
cards['p:' + church.id] = { box: 1, due: 0 };
const before = JSON.stringify(cards);
const overlays = Church.overlayMap(pack, Morph.plain);
const off = Church.activeWords(classical, pack.words, overlays, false, Morph.plain);
const on = Church.activeWords(classical, pack.words, overlays, true, Morph.plain);
ok(off.some(w => w.id === shared.id) && !off.some(w => w.id === church.id), 'church word hidden when off');
ok(on.some(w => w.id === shared.id) && on.some(w => w.id === church.id), 'church word visible when on');
const dueOff = Church.dueCardKeys(cards, off, 10);
const dueOn = Church.dueCardKeys(cards, on, 10);
ok(dueOff.includes('r:' + shared.id) && !dueOff.some(k => k.endsWith(':' + church.id)), 'church card not due when off');
ok(dueOn.includes('r:' + church.id) && dueOn.includes('p:' + church.id), 'church card due when on');
ok(JSON.stringify(cards) === before, 'toggle rewrote a card');
ok(cards['r:' + shared.id].box === 3 && cards['r:' + church.id].box === 4, 'boxes kept');

const original = classical.find(w => key(w.la) === 'gratia');
const faced = Church.faceWord(original, overlays, true, Morph.plain);
ok(faced !== original && /grace/.test(faced.en) && original.en === classical.find(w => w.id === original.id).en, 'overlay copy');
ok(Church.faceWord(original, overlays, false, Morph.plain) === original, 'no overlay when off');

// New Church words enter under the same daily cap, a few at a time, not as a dump.
const sampleC = classical.slice(0, 20).map(w => Object.assign({}, w));
const sampleH = pack.words.slice(0, 10);
const deck = sampleC.concat(sampleH);
const keys = Church.newWordKeys(deck, {}, 6, true);
ok(keys.length === 6, 'daily cap');
ok(keys.filter(k => Number(k.slice(2)) >= 10000).length >= 1, 'a church word in the first day');
ok(keys.filter(k => Number(k.slice(2)) >= 10000).length <= 2, 'church words stay a minority of a day');
ok(Church.newWordKeys(sampleC, {}, 6, false).every(k => Number(k.slice(2)) < 10000), 'classical queue unchanged');

// --- approved fixes ---
const Identify = require('../identify.js');
const dex = classical.find(w => key(w.la) === 'dexter');
const dexC = Morph.analyze(dex);
const dexH = Morph.analyze(dex, { church: true });
ok(dexC.tbl['f.nom.sg'][0] === 'dextra' && dexC.tbl['f.acc.sg'][0] === 'dextram', 'classical dextra');
ok(dexC.tbl['f.nom.sg'].includes('dextera') && Morph.grade('dextera', dexC.tbl['f.nom.sg'], true).alternate, 'classical dextera is the alternate');
ok(dexH.tbl['f.nom.sg'][0] === 'dextera' && dexH.tbl['f.acc.sg'][0] === 'dexteram', 'church dextera / dexteram');
ok(Morph.grade('dextram', dexH.tbl['f.acc.sg'], true).alternate && Morph.grade('dexteram', dexH.tbl['f.acc.sg'], true).alternate === false, 'church dextram is the alternate');
ok(dexH.tbl['m.gen.sg'][0] === 'dextrī', 'church leaves the masculine on dextr-');

const nos = Morph.analyze(classical.find(w => key(w.la) === 'nos'));
const vos = Morph.analyze(classical.find(w => key(w.la) === 'vos'));
ok(Morph.shown(nos.tbl['gen.pl']) === 'gen. (partitive) nostrum; gen. (objective) nostrī', 'nostrum label');
ok(Morph.shown(vos.tbl['gen.pl']) === 'gen. (partitive) vestrum; gen. (objective) vestrī', 'vestrum label');
for (const [cell, form] of [[nos.tbl['gen.pl'], 'nostrum'], [nos.tbl['gen.pl'], 'nostrī'], [vos.tbl['gen.pl'], 'vestrum'], [vos.tbl['gen.pl'], 'vestrī']]) {
  const g = Morph.grade(form, cell, true);
  ok(g.ok && !g.alternate, 'genitive ' + form + ' is not an alternate');
}
const ego = Morph.analyze(classical.find(w => key(w.la) === 'ego'));
ok(Morph.grade('mī', ego.tbl['dat.sg'], true).alternate, 'mī stays an alternate of mihi');
const DEF = { types: ['verb', 'noun', 'adj', 'pron'], moods: ['ind'], voices: ['act', 'dep'], tenses: ['pres', 'impf', 'fut', 'perf', 'plup', 'fperf'], conj: ['1', '2', '3', '3io', '4', 'irr'], cases: ['nom', 'gen', 'dat', 'acc', 'abl'], nums: ['sg', 'pl'], decl: ['1', '2', '3', '4', '5', 'irr'] };
const vw = classical.find(w => key(w.la) === 'vos');
const part = Identify.parses(vos, vw, 'vestrum', DEF), obj = Identify.parses(vos, vw, 'vestrī', DEF);
ok(part.length === 1 && part[0].use === 'partitive' && Identify.parseLabel(vos, part[0]).includes('partitive'), 'identify vestrum');
ok(obj.length === 1 && obj[0].use === 'objective' && Identify.parseLabel(vos, obj[0]).includes('objective'), 'identify vestrī');
ok(Identify.others(part, part).length === 0 && Identify.others(obj, obj).length === 0, 'And…? does not ask for the other genitive');

function formsOf(la) { const a = Morph.analyze(pack.words.find(w => w.la.startsWith(la))); return a; }
for (const [la, nom] of [['Iēsus', 'Iēsus'], ['Chrīstus', 'Chrīstus'], ['Māria', 'Māria'], ['Andreās', 'Andreās'], ['Iōannēs', 'Iōannēs'], ['Paulus', 'Paulus'], ['Petrus', 'Petrus'], ['Mīchaēl', 'Mīchaēl']]) {
  const a = formsOf(la);
  ok(a.tbl['nom.sg'][0] === nom, 'capital ' + la);
  ok(Morph.grade(nom.toLowerCase(), a.tbl['nom.sg'], true).ok, 'case-insensitive ' + la);
}
ok(Morph.analyze(classical.find(w => key(w.la) === 'deus')).tbl['nom.sg'][0] === 'deus', 'deus stays lowercase');
const john = formsOf('Iōannēs'), jesus = formsOf('Iēsus'), andrew = formsOf('Andreās');
ok(!Object.keys(john.tbl).some(k => k.endsWith('.pl')) && !Object.keys(jesus.tbl).some(k => k.endsWith('.pl')) && !Object.keys(andrew.tbl).some(k => k.endsWith('.pl')), 'singular-only names');
const res = formsOf('resurgō');
ok(res.tbl['sup.um'][0] === 'resurrēctum' && res.tbl['sup.u'][0] === 'resurrēctū' && res.tbl['ptc.act.fut'][0] === 'resurrēctūrus', 'resurgō supine and future participle');
ok(res.tbl['ind.act.perf.3s'][0] === 'resurrēxit' && !Object.keys(res.tbl).some(k => k.includes('.pas.')), 'resurgō has no personal passive');
const paulN = pack.words.find(w => w.la.startsWith('Paulus'));
const paulA = classical.find(w => key(w.la) === 'paulus' && w.pos === 'adjective');
ok(paulN && paulN.pos === 'noun' && /apostle/.test(paulN.en) && paulN.la.startsWith('Paulus'), 'Paulus the apostle');
ok(paulA && paulA.la.startsWith('paulus') && /little/.test(paulA.en), 'paulus the adjective');

// --- tier 2: five prayers, seven lessons after the Mass ---
const tier2 = JSON.parse(fs.readFileSync(path.join(root, 'data/church/tier2.json'), 'utf8'));
const merged = Church.merge([pack, tier2]);
ok(merged.lessons.length === pack.lessons.length + 7, 'seven prayer lessons follow the Mass');
ok(merged.lessons.slice(0, pack.lessons.length).every(l => l.sec === 'The Mass'), 'Mass lessons stay first');
ok(merged.lessons.slice(pack.lessons.length).every(l => l.sec === 'Prayers'), 'prayer lessons are their own section');
ok(tier2.words.length === 22 && tier2.overlays.length === 3 && tier2.lessons.length === 7, 'tier 2 counts');
ok(/Compendium/.test(tier2.about.sources) && /Clementine/.test(tier2.about.sources) && /preces-latinae/.test(tier2.about.sources), 'tier 2 credits');
ok(/Regina Caeli/.test(tier2.about.sources) && !/Act of Contrition is set/.test(JSON.stringify(tier2.texts)), 'Regina Caeli is mentioned, not taught as a text');
const tier1Max = Math.max(...pack.words.map(w => w.id));
const byKey = new Map();
for (const w of classical.concat(pack.words, tier2.words)) {
  const k = key(w.la);
  if (!byKey.has(k)) byKey.set(k, []);
  byKey.get(k).push(w);
}
for (const w of tier2.words) {
  ok(w.id > tier1Max && w.id >= 10076 && !classicalIds.has(w.id) && !ids.has(w.id), 'tier 2 id ' + w.id);
  ok(w.church === true && POS.has(w.pos), 'tier 2 word ' + w.la);
  ids.add(w.id);
  const a = Morph.analyze(w, { church: true });
  ok(!a.skip || !/error|not recognized|could not|unrecognized|unusual|Greek/.test(a.skip), 'tier 2 analyze ' + w.la + ' ' + a.skip);
  if (INFLECTED.has(w.pos)) ok(a.tbl && !a.skip, 'tier 2 paradigm ' + w.la);
}
for (const o of tier2.overlays) {
  const k = plain(o.lemma);
  ok(classicalKeys.has(k) && !tier2.words.some(w => key(w.la) === k), 'tier 2 overlay ' + k);
  ok(!pack.overlays.some(x => plain(x.lemma) === k), 'tier 2 overlay collides with tier 1 ' + k);
}
function bareTok(s) { return String(s).replace(/[.,;:!?“”"«»()]/g, ''); }
function grades(form, cell) { return Morph.grade(form, cell, true).ok || Morph.grade(form, cell, false).ok; }
function ptcAdj(std) {
  if (!std) return null;
  if (/us$/.test(std)) return Morph.analyze({ pos: 'adjective', la: std + ', -a, -um' });
  if (/ēns$/.test(std)) return Morph.analyze({ pos: 'adjective', la: std + ', -entis' });
  if (/āns$/.test(std)) return Morph.analyze({ pos: 'adjective', la: std + ', -antis' });
  if (/ns$/.test(std)) return Morph.analyze({ pos: 'adjective', la: std + ', -ntis' });
  return null;
}
function dictAlts(la) {
  const out = [];
  const raw = String(la);
  out.push(raw.split(/[ ,]/)[0]);
  const m = raw.match(/\(([^)]*)\)/);
  if (m) m[1].split(/[,/]/).forEach(x => out.push(x.trim()));
  return out.filter(Boolean);
}
function formOk(word, surface) {
  const form = bareTok(surface);
  if (!form) return false;
  const a = Morph.analyze(word, { church: true });
  const cells = a && a.tbl ? Object.values(a.tbl) : [];
  if (cells.some(c => grades(form, c))) return true;
  if (a && a.tbl) for (const k of Object.keys(a.tbl)) if (String(k).startsWith('ptc.')) {
    const std = Morph.standard(a.tbl[k]);
    const adj = ptcAdj(std);
    if (adj && adj.tbl && Object.values(adj.tbl).some(c => grades(form, c))) return true;
    if (adj && adj.tbl && adj.tbl['m.abl.sg']) {
      const eform = Morph.standard(adj.tbl['m.abl.sg']).replace(/ī$/, 'e');
      if (Morph.normM(form) === Morph.normM(eform)) return true;
    }
  }
  if (dictAlts(word.la).some(h => Morph.norm(form) === Morph.norm(h) || Morph.normM(form) === Morph.normM(h))) return true;
  if (/cum$/i.test(form) && a && a.tbl) {
    for (const k of ['abl.sg', 'abl.pl']) if (a.tbl[k] && Morph.norm(form) === Morph.norm(Morph.standard(a.tbl[k]) + 'cum')) return true;
  }
  return false;
}
let t2tokens = 0;
const gloriaLemmas = new Set();
for (const tok of Church.tokensOf(tier2)) {
  t2tokens++;
  const lemmas = [].concat(tok.lemma);
  for (const lem of lemmas) {
    const hits = byKey.get(lem) || [];
    ok(hits.length > 0, 'tier 2 unresolved ' + tok.section + ' ' + tok.surface + ' -> ' + lem);
    ok(hits.some(w => formOk(w, tok.surface)), 'tier 2 form ' + tok.section + ' ' + tok.surface + ' -> ' + lem);
  }
  if (tok.section === 'gloria-patri') lemmas.forEach(l => { if (tier2.words.some(w => key(w.la) === l)) gloriaLemmas.add(l); });
}
ok(t2tokens > 200, 'tier 2 token count ' + t2tokens);
ok(gloriaLemmas.size === 0, 'Gloria Patri adds no new lemma');
const prayers = ['gloria-patri', 'ave', 'salve-a', 'salve-b', 'versicle', 'creed-a', 'creed-b', 'ang-nuntio', 'ang-ecce', 'ang-verbum', 'ang-collect'];
for (const id of prayers) ok(tier2.texts.some(t => t.id === id), 'prayer section ' + id);
ok(!JSON.stringify(tier2.texts).includes('Rogamus') && !/Deus, cuius Unigenitus/.test(JSON.stringify(tier2)), 'no long Salve collect');
for (const l of tier2.lessons) {
  ok(l.quiz && l.quiz.qs.length === 3, 'three checks ' + l.id);
  for (const sid of l.sections) ok(tier2.texts.some(t => t.id === sid), 'lesson section ' + l.id + ' ' + sid);
  for (const k of l.words) ok(byKey.has(k), 'lesson word ' + l.id + ' ' + k);
}
const eva = Morph.analyze(tier2.words.find(w => w.la.startsWith('Eva')));
ok(eva.tbl['nom.sg'][0] === 'Eva' && eva.tbl['gen.sg'][0] === 'Evae' && !eva.tbl['gen.sg'].includes('Hevae'), 'Evae is shown, Hevae is not listed');
ok(Morph.shown(eva.tbl['gen.sg']) === 'Evae', 'chart shows Evae');
const heva = Morph.grade('Hevae', eva.tbl['gen.sg'], true);
ok(heva.ok && !heva.alternate && heva.standard === 'Evae', 'Hevae is accepted and not flagged as an alternate');
ok(Morph.grade('eva', eva.tbl['nom.sg'], true).ok, 'Eva is case-insensitive');
const exsul = Morph.analyze(tier2.words.find(w => w.la.startsWith('exsul')));
const exsil = Morph.analyze(tier2.words.find(w => w.la.startsWith('exsilium')));
ok(exsul.tbl['nom.sg'][0] === 'exsul' && exsul.tbl['nom.pl'][0] === 'exsulēs', 'exsul is the shown spelling');
const exul = Morph.grade('exul', exsul.tbl['nom.sg'], true);
ok(exul.ok && !exul.alternate, 'exul is the existing exs- spelling, not a listed alternate');
ok(Morph.grade('exulēs', exsul.tbl['nom.pl'], true).ok && !Morph.grade('exulēs', exsul.tbl['nom.pl'], true).alternate, 'exulēs accepted');
ok(exsil.tbl['acc.sg'][0] === 'exsilium', 'exsilium is shown');
ok(Morph.grade('exilium', exsil.tbl['acc.sg'], true).ok && !Morph.grade('exilium', exsil.tbl['acc.sg'], true).alternate, 'exilium accepted like other exs- spellings');
const inf = Morph.analyze(classical.find(w => key(w.la) === 'inferus'), { church: true });
ok(inf.tbl['m.acc.pl'][0] === 'īnferōs', 'ad inferos is the adjective’s masculine accusative');
const facedInf = Church.faceWord(classical.find(w => key(w.la) === 'inferus'), Church.overlayMap(merged, Morph.plain), true, Morph.plain);
ok(/those below/.test(facedInf.en) && /low/.test(facedInf.en), 'inferus overlay keeps the classical sense');
const facedVerb = Church.faceWord(classical.find(w => key(w.la) === 'verbum'), Church.overlayMap(merged, Morph.plain), true, Morph.plain);
ok(/^the Word/.test(facedVerb.en), 'verbum overlay');
const caelC = Morph.analyze(classical.find(w => key(w.la) === 'caelum'));
const caelH = Morph.analyze(classical.find(w => key(w.la) === 'caelum'), { church: true });
ok(caelC.tbl['acc.pl'][0] === 'caela' && caelC.tbl['nom.pl'][0] === 'caela', 'classical caela');
ok(caelH.tbl['acc.pl'][0] === 'caelōs' && caelH.tbl['nom.pl'][0] === 'caelī', 'church caelōs / caelī');
ok(Morph.grade('caela', caelH.tbl['acc.pl'], true).alternate, 'caela stays accepted in church mode');
const creedB = tier2.texts.find(t => t.id === 'creed-b').lines[0].words.map(w => w.t).join(' ');
const creedA = tier2.texts.find(t => t.id === 'creed-a').lines.map(l => l.words.map(w => w.t).join(' ')).join(' ');
ok(creedB.startsWith('Et in Spīritum Sānctum') && /īnferōs/.test(creedA) && !/Crēdō in Spīritum/.test(JSON.stringify(tier2.texts)), 'creed wording');
const angel = tier2.words.find(w => w.la.startsWith('angelus'));
ok(Morph.analyze(angel).tbl['nom.sg'][0] === 'angelus', 'angelus is a common noun, not a capitalized name');
const off2 = Church.activeWords(classical, merged.words, Church.overlayMap(merged, Morph.plain), false, Morph.plain);
const on2 = Church.activeWords(classical, merged.words, Church.overlayMap(merged, Morph.plain), true, Morph.plain);
ok(!off2.some(w => w.id === 10076) && on2.some(w => w.id === 10076), 'tier 2 word follows church mode');
const cards2 = { 'r:10084': { box: 2, due: 0 }, 'p:10084': { box: 1, due: 0 } };
const snap = JSON.stringify(cards2);
ok(!Church.dueCardKeys(cards2, off2, 5).some(k => k.endsWith(':10084')) && Church.dueCardKeys(cards2, on2, 5).includes('r:10084'), 'tier 2 card hidden while mode is off');
ok(JSON.stringify(cards2) === snap, 'tier 2 toggle rewrote a card');
const weave = Church.newWordKeys(classical.slice(0, 12).concat(tier2.words.slice(0, 6)), {}, 6, true);
ok(weave.length === 6 && weave.filter(k => Number(k.slice(2)) >= 10076).length >= 1 && weave.filter(k => Number(k.slice(2)) >= 10076).length <= 2, 'tier 2 words use the 1:2 weave');
ok(!fs.readFileSync(path.join(root, 'sw.js'), 'utf8').includes('tier2.json') === false, 'tier 2 is in the service worker');

// --- tier 3: six readings after the prayers ---
const tier3 = JSON.parse(fs.readFileSync(path.join(root, 'data/church/tier3.json'), 'utf8'));
const allPacks = Church.merge([pack, tier2, tier3]);
ok(allPacks.lessons.length === pack.lessons.length + tier2.lessons.length + 6, 'six reading lessons follow the prayers');
ok(allPacks.lessons.slice(0, pack.lessons.length).every(l => l.sec === 'The Mass'), 'Mass lessons still lead');
ok(allPacks.lessons.slice(pack.lessons.length, pack.lessons.length + tier2.lessons.length).every(l => l.sec === 'Prayers'), 'prayers stay between the Mass and the readings');
ok(allPacks.lessons.slice(pack.lessons.length + tier2.lessons.length).every(l => l.sec === 'Reading'), 'readings are their own section');
ok(tier3.lessons.length === 6 && tier3.lessons.reduce((n, l) => n + l.quiz.qs.length, 0) === 18, 'six lessons, eighteen checks');
ok(/Migne/.test(tier3.about.sources) && /Leonine/.test(tier3.about.sources) && /Confessiones/.test(tier3.about.sources), 'tier 3 credits');
const tier2Max = Math.max(...tier2.words.map(w => w.id));
const byAll = new Map();
for (const w of classical.concat(pack.words, tier2.words, tier3.words)) {
  const k = key(w.la);
  if (!byAll.has(k)) byAll.set(k, []);
  byAll.get(k).push(w);
}
for (const w of tier3.words) {
  ok(w.id > tier2Max && !classicalIds.has(w.id) && !ids.has(w.id), 'tier 3 id ' + w.id);
  ok(w.church === true, 'tier 3 flag ' + w.la);
  ids.add(w.id);
  const a = Morph.analyze(w, { church: true });
  ok(!a.skip || !/error|not recognized|could not|unrecognized|unusual|Greek/.test(a.skip), 'tier 3 analyze ' + w.la + ' ' + a.skip);
  if (INFLECTED.has(w.pos)) ok(a.tbl && !a.skip, 'tier 3 paradigm ' + w.la);
  ok(byAll.get(key(w.la)).length === 1, 'tier 3 lemma collides ' + w.la);
}
for (const o of tier3.overlays) {
  const k = plain(o.lemma);
  ok(classicalKeys.has(k) && !tier3.words.some(w => key(w.la) === k), 'tier 3 overlay ' + k);
  ok(!pack.overlays.some(x => plain(x.lemma) === k) && !tier2.overlays.some(x => plain(x.lemma) === k), 'tier 3 overlay repeats an earlier one ' + k);
}
const eru = tier3.words.find(w => w.la.startsWith('ērudiō'));
ok(Morph.analyze(eru).tbl['inf.act.pres'][0] === 'ērudīre', 'ērudīre is the infinitive');
let t3tokens = 0;
for (const tok of Church.tokensOf(tier3)) {
  t3tokens++;
  const lemmas = [].concat(tok.lemma);
  for (const lem of lemmas) {
    const hits = byAll.get(lem) || [];
    ok(hits.length > 0, 'tier 3 unresolved ' + tok.section + ' ' + tok.surface + ' -> ' + lem);
    ok(hits.some(w => formOk(w, tok.surface)), 'tier 3 form ' + tok.section + ' ' + tok.surface + ' -> ' + lem);
  }
}
ok(t3tokens > 80, 'tier 3 token count ' + t3tokens);
const joined = sec => tier3.texts.find(t => t.id === sec).lines.map(l => l.words.map(w => w.t).join(' ')).join(' ');
ok(joined('aug-1').startsWith('Magnus es, Domine') && joined('aug-1').endsWith('creātūrae tuae.'), 'Confessions 1.1.1 boundaries');
ok(joined('aug-2') === 'Tū excitās, ut laudāre tē dēlectet; quia fēcistī nōs ad tē, et inquiētum est cor nostrum, dōnec requiēscat in tē.', 'the next sentence only');
ok(joined('aug-3').startsWith('Sērō tē amāvī') && joined('aug-3').endsWith('nōn eram.') && !/tenēbant/.test(joined('aug-3')), 'the shorter Sero te amavi cut');
ok(joined('aq-pro').startsWith('Quia Catholicae vēritātis doctor') && joined('aq-pro').endsWith('incipientium.'), 'the prologue sentence is complete');
ok(joined('aq-gratia').includes('Cum enim grātia nōn tollat nātūram') && joined('aq-gratia').endsWith('cāritātī.'), 'the grace sentence is the Leonine reply, not the short saying');
ok(joined('aq-revel').startsWith('Respondeō dīcendum quod necessārium fuit') && joined('aq-revel').endsWith('investīgantur.') && !/Prīmō/.test(joined('aq-revel')), 'the reply stops at investigantur');
ok(!/Psal\./.test(JSON.stringify(tier3.texts)) && !/Isaiae/.test(JSON.stringify(tier3.texts)), 'editorial citations are not inserted as text');
for (const l of tier3.lessons) {
  ok(/not beginner Latin/.test(l.lead), 'difficulty labeled ' + l.id);
  ok(l.quiz.qs.length === 3, 'three checks ' + l.id);
  for (const sid of l.sections) ok(tier3.texts.some(t => t.id === sid), 'section ' + sid);
  for (const k of l.words) ok(byAll.has(k), 'lesson word ' + l.id + ' ' + k);
}
const off3 = Church.activeWords(classical, allPacks.words, Church.overlayMap(allPacks, Morph.plain), false, Morph.plain);
const on3 = Church.activeWords(classical, allPacks.words, Church.overlayMap(allPacks, Morph.plain), true, Morph.plain);
ok(!off3.some(w => w.id === 10100) && on3.some(w => w.id === 10100), 'a tier 3 word is hidden until Church mode is on');
const cards3 = { 'r:10100': { box: 5, due: 0 } };
const snap3 = JSON.stringify(cards3);
ok(!Church.dueCardKeys(cards3, off3, 3).includes('r:10100') && Church.dueCardKeys(cards3, on3, 3).includes('r:10100'), 'tier 3 review waits for Church mode');
ok(JSON.stringify(cards3) === snap3, 'a reading word’s card was rewritten');
const weave3 = Church.newWordKeys(classical.slice(0, 12).concat(tier3.words.slice(0, 6)), {}, 6, true);
ok(weave3.length === 6 && weave3.filter(k => Number(k.slice(2)) >= 10098).length >= 1 && weave3.filter(k => Number(k.slice(2)) >= 10098).length <= 2, 'tier 3 words use the same 1:2 weave');
ok(fs.readFileSync(path.join(root, 'sw.js'), 'utf8').includes('data/church/tier3.json'), 'tier 3 is cached for offline use');
ok(/S\.lessons\[id\]/.test(fs.readFileSync(path.join(root, 'app.js'), 'utf8')) && !/function markLesson[\s\S]{0,240}S\.cards/.test(fs.readFileSync(path.join(root, 'app.js'), 'utf8')), 'finishing a reading does not write a Leitner card');

ok(Church.packOf({ church: true }) === 'church', 'church: true migrates to the church pack');
ok(Church.packOf({ church: false }) === 'classical' && Church.packOf({}) === 'classical', 'no church switch is the classical pack');
ok(Church.packOf({ pack: 'classical', church: true }) === 'classical', 'an explicit classical pack wins');
ok(Church.packOf({ pack: 'church' }) === 'church' && Church.packOf({ pack: 'nope', church: true }) === 'church', 'a saved church pack stays, a bad pack falls through');
const appSrc = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
ok(/function activePack\(\)/.test(appSrc) && /id="pack"/.test(appSrc) && !/Church Latin mode/.test(appSrc), 'settings use a pack choice, not the old mode switch');
const credits = appSrc.slice(appSrc.indexOf('Sources &amp; credits'), appSrc.indexOf('How it works') > appSrc.indexOf('Sources') ? appSrc.indexOf('document.querySelectorAll(\'#pack') : appSrc.length);
ok(/Paul B\. Diederich, <i>The Frequency of Latin Words and Their Endings<\/i> \(1939\)/.test(credits) && /Free to use and share\./.test(credits) && !/classroom use/.test(appSrc) && /href="privacy.html">Privacy policy</.test(appSrc) && /Made by Eric Ianni/.test(credits) && /const VERSION = '1\.0'/.test(appSrc) && /Version \$\{VERSION\}\./.test(credits), 'credits name Diederich’s 1939 list, the free-to-share line, the privacy policy link, the author, and the version');
ok(/Latin 1400 has no accounts, ads, or tracking\. Your progress is saved only on this device\. It leaves the device only if you export or share a copy\. The optional feedback form below is run by Google Forms\./.test(appSrc) && /target="_blank" rel="noopener">Send feedback or report a mistake</.test(appSrc) && /1FAIpQLScf3Tjl_imDAjzyN4wqziyCnQGW7e4EgbsVOiY2AWA9qiSMqg/.test(appSrc), 'About states the privacy facts and links to the feedback form');
ok(/Missale Romanum/.test(credits) && /pack === 'church'/.test(credits) && !/Muccigrosso/.test(appSrc) && !/DWF\.csv/.test(appSrc) && !/PACK\.about\.sources/.test(appSrc), 'church credits are pack-only, and the old blurbs are gone');
const how = appSrc.slice(appSrc.indexOf('How it works'), appSrc.indexOf('Sources &amp; credits'));
ok(/<b>Cards:<\/b> learn a few new words a day/.test(how) && /<b>Learn:<\/b> short grammar lessons/.test(how) && /<b>Drills:<\/b> practice word forms anytime/.test(how) && /<b>Cheat sheet:<\/b> all the endings tables/.test(how) && /Your progress stays on this device/.test(how), 'How it works is the short pack-neutral copy');
ok(/<b>Church Latin<\/b> adds words and lessons from the Mass, prayers, and readings/.test(how) && /<b>Words:<\/b> search the list/.test(how) && !/Leitner boxes/.test(how) && !/Sentences in drills/.test(how), 'How it works adds a Words line and stays pack-neutral aside from Church Latin');
ok(/<select id="pack">/.test(appSrc) && /New words per day/.test(appSrc) && /Word packs/.test(appSrc) && /Your progress/.test(appSrc) && !/<div class="seg" id="pack">/.test(appSrc), 'Pack is a dropdown, and About lists the packs');
ok(/SESSION_MAX = 30/.test(appSrc) && /Start \(\$\{SESSION_MAX\} cards\)/.test(appSrc) && /REVIEW_CAP = 60/.test(appSrc), 'a flashcard run is 30 cards; the day’s review pile stays 60');
ok(/Ask “And…\?”/.test(appSrc) && /id="andpos"/.test(appSrc) && /How to answer/.test(appSrc), 'And…? sits on the Drills How to answer card');
ok(/All types/.test(appSrc) && /Show more \(\$\{rows\.length - listN\} left\)/.test(appSrc) && /listN = 200/.test(appSrc), 'the word list filters by part of speech and starts with 200 rows');
ok(/history\.replaceState\(null, '', '#' \+ t\)/.test(appSrc) && /A new version is ready/.test(appSrc), 'tabs update the URL hash, and an update can reload');
ok(/Doesn’t change your flashcards or drill stats/.test(appSrc) && />Tables</.test(appSrc) === false && /: 'Tables'/.test(appSrc), 'lesson tables are titled Tables unless the lesson is endings only');
const bare = [
  { id: 0, la: 'deus', sec: '1.1', r: 33 },
  { id: 24, la: 'hiems', sec: '1.2' },
  { id: 10001, la: 'amen', church: true },
  { id: 10076, la: 'ave', church: true },
  { id: 10100, la: 'magnus', church: true },
];
let splitThrew = false;
try {
  bare.forEach(w => {
    const g = Church.listGroup(w, 'diederich', 'church');
    const lab = Church.listLabel(g);
    if (lab && lab.sec) lab.sec.split('.');
  });
} catch (e) { splitThrew = true; }
ok(!splitThrew && Church.listGroup(bare[2], 'diederich', 'church') === 'pack:Church Latin:Ordinary of the Mass', 'Diederich sort no longer splits a missing section on a pack-only lemma');
ok(Church.listGroup(bare[3], 'topic', 'church') === 'pack:Church Latin:Prayers' && Church.listGroup(bare[4], 'topic', 'church') === 'pack:Church Latin:Readings', 'Church topic sort uses Mass, Prayers, and Readings');
ok(Church.listGroup(bare[2], 'rank', 'church') === 'pack:Church Latin' && Church.listGroup(bare[0], 'rank', 'church') === '' && Church.listGroup(bare[0], 'az', 'church') === '', 'frequency groups pack-only words once; A–Z adds no heading');
const freq = bare.slice().sort((a, b) => Church.compareList(a, b, 'rank')).map(w => w.id).join(',');
ok(freq === '0,24,10001,10076,10100', 'unranked core words stay ahead of the Church Latin frequency group');
ok(Church.listGroup(bare[0], 'diederich', 'classical') === 'sec:1.1' && /By topic \/ lesson/.test(appSrc) && !/w\.sec\.split/.test(appSrc), 'classical keeps Diederich sections, and the list no longer splits a raw section');
const page = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
ok(/<span>☀︎<\/span>Cards/.test(page) && /<span>❦<\/span>Learn/.test(page) && /<span>✎<\/span>Drills/.test(page) && /<span>▤<\/span>Cheat sheet/.test(page) && /<span>≡<\/span>Words/.test(page) && /<span>i<\/span>About/.test(page), 'classical tabs keep their original icons');
const chrome = appSrc.slice(appSrc.indexOf('function applyChrome'));
ok(/function applyTabIcons\(/.test(appSrc) && /applyTabIcons\(\)/.test(chrome) && /M12 3h1\.4a2\.5 2\.5 0 0 1 0 5H12/.test(appSrc) && /M6\.8 12\.4 17\.2 21\.6/.test(appSrc) && /M11\.05 8\.4h1\.9v11\.6/.test(appSrc) && /M12 1\.3c-1\.15/.test(appSrc) && /M5\.3 2\.7h13\.4/.test(appSrc) && /M5\.6 17\.4q3\.2 3\.6 6\.4 0/.test(appSrc), 'the Church pack swaps in the tab drawings, including the new Chi-Rho');
ok(/M12 3h1\.4a2\.5 2\.5 0 0 1 0 5H12/.test(page) && !/h9 a8 8 0 0 1 0 16/.test(page), 'the header Chi-Rho is the new drawing');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
ok(/\.tab-ico\{[^}]*stroke:currentColor/.test(css) && /stroke-width:1\.65/.test(css) && /stroke-width:2\.2/.test(css), 'church tab icons use currentColor and the mockup stroke');
ok(/body\.church\{[^}]*env\(safe-area-inset-top/.test(css) && /body\.church\{[^}]*border-radius:24px/.test(css) && /body\.church\{[^}]*overflow:hidden/.test(css) && /body\.church main#view\{[^}]*overflow-y:auto/.test(css) && /min-width:720px\) and \(max-width:1179px\)/.test(css) && /min-width:1180px\)/.test(css), 'the phone frame is the scrolling window; tablet breakpoints stay 720 and 1180');
ok(/body\.church \.jump\{top:0;background:var\(--card\)\}/.test(css) && /body\.church \.listbar\{top:0;background:var\(--bg\)/.test(css) && !/body\.church \.jump\{[^}]*margin-left:-/.test(css) && !/body\.church \.listbar\{[^}]*margin-left:-/.test(css), 'church sticky bars sit flush and do not spill past their container');

console.log('OK', n);
console.log('tier1 words', pack.words.length, 'overlays', pack.overlays.length, 'tokens', tokens, 'lessons', pack.lessons.length);
console.log('tier2 words', tier2.words.length, 'overlays', tier2.overlays.length, 'tokens', t2tokens, 'lessons', tier2.lessons.length);
console.log('tier3 words', tier3.words.length, 'overlays', tier3.overlays.length, 'tokens', t3tokens, 'lessons', tier3.lessons.length);
