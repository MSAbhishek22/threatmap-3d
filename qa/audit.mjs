// ThreatMap 3D — answer-key audit.
// Scores the bundled board against the board's own published rules:
// the honesty rules in DATA_SOURCE.md, the dataset's structure, and
// the hashes DATA_SOURCE.md prints as published. Cases the board
// cannot settle itself are reported as UNCERTAIN and listed, never
// dropped. Usage: node qa/audit.mjs (exit 0 = no FAIL verdicts).

import { readFileSync } from 'node:fs';
import { NODES, EDGES } from '../data/threat-data.js';
import { buildIndex, computeFindings } from '../js/findings.js';

const doc = readFileSync(new URL('../DATA_SOURCE.md', import.meta.url), 'utf8');
const { byId } = buildIndex();

let match = 0, fail = 0;
const failures = [];
function verdict(ok, label) {
  if (ok) { match++; } else { fail++; failures.push(label); }
  console.log(`${ok ? 'MATCH' : 'FAIL '}  ${label}`);
}

// A. Every string's two endpoints exist.
for (const e of EDGES) {
  verdict(byId.has(e.source) && byId.has(e.target),
    `string "${e.source} ${e.rel} ${e.target}" — both pins exist`);
}

// B. Every non-campaign pin has exactly one "part of" string, and it
//    lands on the campaign pin matching the pin's own campaign field.
const pins = NODES.filter((n) => n.type !== 'campaign');
for (const n of pins) {
  const parts = EDGES.filter((e) => e.rel === 'part of' && e.source === n.id);
  const target = parts.length === 1 ? byId.get(parts[0].target) : null;
  verdict(parts.length === 1 && target && target.type === 'campaign' &&
    target.campaign === n.campaign,
    `${n.label} — exactly one "part of" string, to its own campaign`);
}

// C. Every campaign pin has at least one member pin filed under it.
for (const c of NODES.filter((n) => n.type === 'campaign')) {
  const members = pins.filter((n) => n.campaign === c.campaign).length;
  verdict(members >= 1, `${c.label} — ${members} member pin(s) filed under it`);
}

// D. No duplicate strings (same source, target and wording).
{
  const seen = new Set();
  let dup = 0;
  for (const e of EDGES) {
    const k = `${e.source}|${e.target}|${e.rel}`;
    if (seen.has(k)) dup++;
    seen.add(k);
  }
  verdict(dup === 0, `no duplicate strings (${EDGES.length} strings checked)`);
}

// E. Every pin's year sits inside the timeline slider's range.
for (const n of NODES) {
  verdict(n.year >= 2007 && n.year <= 2020,
    `${n.label} — first-seen year ${n.year} inside the timeline's 2007–2020`);
}

// F. Hash pins: the full value matches the hash DATA_SOURCE.md prints
//    as published, and the short label is that value's true head/tail.
for (const n of NODES.filter((x) => x.type === 'hash')) {
  const full = n.value.replace(/ \((MD5|SHA-256)\)$/, '');
  verdict(doc.includes(full),
    `${n.label} — full value matches the hash printed in DATA_SOURCE.md`);
  const head = full.slice(0, 8), tail = full.slice(-6);
  verdict(n.label === `${head}…${tail}`,
    `${n.label} — short label is the value's true head and tail`);
}

// G. The case notes reproduce from the data (the page computes them
//    live; recompute here and record what they say).
{
  const f = computeFindings();
  console.log(`INFO   case notes recompute — most connected: ${f.mostConnected.node.label} (${f.mostConnected.count} strings) · biggest campaign: ${f.biggestCampaign.campaign.label} (${f.biggestCampaign.count} pins) · bridge: ${f.bridge.node.label} (joins ${f.bridge.joinedLabels.join(' / ')})`);
  verdict(f.mostConnected.count > 0 && f.biggestCampaign.count > 0 && !!f.bridge.node,
    'case notes recompute from the data with non-empty results');
}

// H. Measurement, not a verdict: how many separate webs the board
//    falls into, and whether any pin is a true orphan (no strings).
{
  const { neighbours } = buildIndex();
  const seen = new Set();
  const components = [];
  for (const n of NODES) {
    if (seen.has(n.id)) continue;
    const comp = [];
    const queue = [n.id];
    seen.add(n.id);
    while (queue.length) {
      const v = queue.shift();
      comp.push(v);
      for (const nb of neighbours.get(v)) {
        if (!seen.has(nb)) { seen.add(nb); queue.push(nb); }
      }
    }
    components.push(comp);
  }
  components.sort((a, b) => b.length - a.length);
  const orphans = NODES.filter((n) => neighbours.get(n.id).size === 0);
  console.log(`INFO   the board is ${components.length} separate webs (sizes ${components.map((c) => c.length).join(', ')}); largest web holds ${components[0].length} of ${NODES.length} pins; orphan pins with no strings: ${orphans.length}`);
  verdict(orphans.length === 0, 'no orphan pins — every pin carries at least one string');
}

// ---- UNCERTAIN register: counted and listed, never dropped ----
console.log('\nUNCERTAIN — cases the board itself cannot settle:');
const cross = EDGES.filter((e) => e.rel !== 'part of' &&
  byId.get(e.source).campaign !== byId.get(e.target).campaign);
console.log(`U1  ${cross.length} strings cross between campaigns (attribution follows the string, not the filing):`);
for (const e of cross) {
  console.log(`      ${byId.get(e.source).label} —${e.rel}→ ${byId.get(e.target).label}`);
}
const patterns = EDGES.filter((e) => /often|also/.test(e.rel));
console.log(`U2  ${patterns.length} strings state a general pattern, not one documented event:`);
for (const e of patterns) {
  console.log(`      ${byId.get(e.source).label} —${e.rel}→ ${byId.get(e.target).label}`);
}
const multi = [];
for (const n of NODES) {
  const camps = new Set([n.campaign]);
  for (const e of EDGES) {
    if (e.rel === 'part of') continue;
    if (e.source === n.id) camps.add(byId.get(e.target).campaign);
    if (e.target === n.id) camps.add(byId.get(e.source).campaign);
  }
  if (camps.size >= 2) multi.push(`${n.label} (${[...camps].join(' + ')})`);
}
console.log(`U3  ${multi.length} pins are used by, or reach into, more than one campaign — one pin cannot name one attacker:`);
for (const m of multi) console.log(`      ${m}`);

console.log(`\nAUDIT SUMMARY: ${match} MATCH · ${fail} FAIL · UNCERTAIN register U1=${cross.length} strings, U2=${patterns.length} strings, U3=${multi.length} pins — over ${NODES.length} pins and ${EDGES.length} strings`);
if (failures.length) { console.log('FAILURES:'); failures.forEach((f) => console.log(`  - ${f}`)); }
process.exit(fail ? 1 : 0);
