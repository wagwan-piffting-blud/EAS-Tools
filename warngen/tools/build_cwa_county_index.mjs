#!/usr/bin/env node
/**
 * Build warngen/data/cwa_county_index.json, the counties each office can pick, from the NWS
 * county shapefile (https://www.weather.gov/gis/Counties, c_<ddmmmyy>.zip):
 *
 *   node warngen/tools/build_cwa_county_index.mjs /path/to/c_16ap26
 *
 * A county split between offices is a single row whose CWA field runs their codes together
 * ("VEFSGXPSR"), and it is listed under every one of them, the way AWIPS WarnGen offers it.
 * Counties with no outline in us_counties.geojson are left out, and so is an office left with
 * none, because the office menu is built from this file.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDbf } from './shapefile.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'cwa_county_index.json');

const base = process.argv[2];
if (!base) {
    console.error('usage: build_cwa_county_index.mjs <shapefile-basename>');
    process.exit(2);
}

const rows = readDbf(base + '.dbf');
const counties = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'us_counties.geojson'), 'utf8'));
const shaped = new Set(counties.features.map((f) => f.properties.fips));

const byCwa = {};
const listed = new Set();
const unshaped = [];
const split = [];
for (const row of rows) {
    const fips = row.FIPS.padStart(5, '0');
    const code = row.CWA.trim();
    if (!code || code.length % 3) {
        console.error(`${fips} ${row.COUNTYNAME}: unreadable CWA field "${row.CWA}"`);
        process.exit(1);
    }
    if (!shaped.has(fips)) {
        unshaped.push(`${fips} ${row.STATE} ${row.COUNTYNAME} (${code})`);
        continue;
    }
    const cwas = code.match(/.{3}/g);
    if (cwas.length > 1) split.push(`${fips} ${row.STATE} ${row.COUNTYNAME}: ${cwas.join(' ')}`);
    for (const cwa of cwas) (byCwa[cwa] = byCwa[cwa] || new Set()).add(fips);
    listed.add(fips);
}

const index = Object.fromEntries(Object.keys(byCwa).sort().map((cwa) => [cwa, [...byCwa[cwa]].sort()]));
fs.writeFileSync(OUT, JSON.stringify(index, null, 2) + '\n');

const unlisted = counties.features
    .filter((f) => !listed.has(f.properties.fips))
    .map((f) => `${f.properties.fips} ${f.properties.state} ${f.properties.name}`);
console.log(`wrote ${path.relative(process.cwd(), OUT)}: ${Object.keys(index).length} offices, ${listed.size} counties`);
console.log(`  split between offices (${split.length}):\n    ${split.join('\n    ')}`);
console.log(`  in the NWS file but not on the map (${unshaped.length}): ${unshaped.join('; ')}`);
console.log(`  on the map but in no office (${unlisted.length}): ${unlisted.join('; ')}`);
