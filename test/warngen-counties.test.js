import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));

const counties = read('warngen/data/us_counties.geojson').features.map((f) => f.properties);
const index = read('warngen/data/cwa_county_index.json');
const cities = read('warngen/data/us_cities.json');
const cityRows = Array.isArray(cities) ? cities : cities.cities;

const shaped = new Set(counties.map((c) => c.fips));
const officesOf = (fips) => Object.keys(index).filter((cwa) => index[cwa].includes(fips));

describe('WarnGen office county lists', () => {
    it('lists only counties that are on the map, and every county on the map has an office', () => {
        for (const [cwa, list] of Object.entries(index)) {
            expect(list.length, cwa).toBeGreaterThan(0);
            expect(list.filter((fips) => !shaped.has(fips)), cwa).toEqual([]);
        }
        const unlisted = counties.filter((c) => officesOf(c.fips).length === 0).map((c) => `${c.fips} ${c.name}`);
        expect(unlisted).toEqual(['15005 Kalawao']);
    });

    it('offers a split county to every office that warns for part of it', () => {
        expect(officesOf('06071').sort()).toEqual(['PSR', 'SGX', 'VEF']);
        expect(officesOf('06065').sort()).toEqual(['PSR', 'SGX']);
        expect(officesOf('04007').sort()).toEqual(['FGZ', 'PSR']);
        expect(officesOf('04021').sort()).toEqual(['PSR', 'TWC']);
    });

    it('replaces Valdez-Cordova with Chugach and Copper River under Anchorage', () => {
        expect(shaped.has('02261')).toBe(false);
        for (const [fips, name] of [['02063', 'Chugach'], ['02066', 'Copper River']]) {
            const county = counties.find((c) => c.fips === fips);
            expect(county).toMatchObject({ name, state: 'AK', cwa: 'AFC' });
            expect(officesOf(fips)).toEqual(['AFC']);
        }
        const fipsOf = (name) => cityRows.find((c) => c.name === name && c.state === 'AK').fips;
        expect(fipsOf('Cordova')).toBe('02063');
        expect(fipsOf('Valdez')).toBe('02063');
        expect(fipsOf('Glennallen')).toBe('02066');
    });

    it('gives every city a county that is on the map', () => {
        const orphans = cityRows.filter((c) => !shaped.has(c.fips)).map((c) => `${c.name}, ${c.state} ${c.fips}`);
        expect(orphans).toEqual([]);
    });
});
