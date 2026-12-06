import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');

function loadNormalizer(file) {
    const context = { window: {}, document: { getElementById: () => null } };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
    return context.window.normalizeNwsBulletin;
}

const normalize = loadNormalizer('assets/js/normalizer-core.js');

// GH #180: KGRR_TOR-E.txt, an IBW SVS from WarnGen.
const IBW_SVS = [
    'WWUS53 KGRR 071730',
    'SVSGRR',
    '',
    'SEVERE WEATHER STATEMENT',
    'NATIONAL WEATHER SERVICE GRAND RAPIDS MI',
    '130 PM EDT MON APR 7 2025',
    '',
    'MIC037-045-065-071800-',
    '/O.CON.KGRR.TO.W.0082.000000T0000Z-250407T1800Z/',
    'CLINTON MI-INGHAM MI-EATON MI-',
    '130 PM EDT MON APR 7 2025',
    '',
    '...TORNADO EMERGENCY FOR LANSING MICHIGAN...',
    '',
    '...A TORNADO WARNING REMAINS IN EFFECT UNTIL 200 PM EDT FOR',
    'SOUTHEASTERN CLINTON...NORTHERN INGHAM AND NORTHEASTERN EATON',
    'COUNTIES...',
    '',
    'AT 130 PM EDT, A CONFIRMED LARGE AND DESTRUCTIVE TORNADO WAS LOCATED',
    'OVER POTTERVILLE, OR 8 MILES NORTHEAST OF CHARLOTTE, MOVING',
    'NORTHEAST AT 65 MPH.',
    '',
    '&&',
    '',
    'LAT...LON 4282 8474 4267 8476 4259 8426 4286 8420',
    '',
    '$$',
].join('\r\n');

// GH #180: KLMK_TOR-E.txt, a legacy SVS whose area list wraps inside "MERCER KY-".
const LEGACY_SVS = [
    'WWUS52 KLMK 071733',
    'SVSLMK',
    '',
    'SEVERE WEATHER STATEMENT',
    'NATIONAL WEATHER SERVICE LOUISVILLE KY',
    '133 PM EDT MON APR 7 2011',
    '',
    'KYC021-079-113-167-229-239-291800-',
    '/O.CON.KLMK.TO.W.0082.000000T0000Z-250729T1800Z/',
    'JESSAMINE KY-BOYLE KY-GARRARD KY-WASHINGTON KY-WOODFORD KY-MERCER',
    'KY-',
    '133 PM EDT MON APR 7 2011',
    '',
    '...A TORNADO WARNING REMAINS IN EFFECT UNTIL 210 PM EDT FOR',
    'SOUTHWESTERN JESSAMINE...NORTHERN BOYLE...NORTHWESTERN',
    'GARRARD...SOUTHEASTERN WASHINGTON...SOUTH CENTRAL WOODFORD AND',
    'MERCER COUNTIES...',
    '',
    'AT 133 PM EDT, A LARGE TORNADO WAS LOCATED 7 MILES NORTHEAST OF SPRINGFIELD, MOVING EAST AT 65 MPH.',
    '',
    '$$',
].join('\r\n');

const NEW_WARNING_HEADLINE = [
    'WFUS53 KGRR 071710',
    'TORGRR',
    '',
    'BULLETIN - EAS ACTIVATION REQUESTED',
    'TORNADO WARNING',
    'NATIONAL WEATHER SERVICE GRAND RAPIDS MI',
    '110 PM EDT MON APR 7 2025',
    '',
    '...TORNADO EMERGENCY FOR LANSING MICHIGAN...',
    '',
    'THE NATIONAL WEATHER SERVICE IN GRAND RAPIDS HAS ISSUED A',
    '',
    '* TORNADO WARNING FOR...',
    '  INGHAM COUNTY IN SOUTH CENTRAL MICHIGAN...',
    '',
    '* UNTIL 200 PM EDT.',
    '',
    '$$',
].join('\n');

describe('normalizer: warning follow-up statements (GH #180)', () => {
    it('reads the headlines of an IBW severe weather statement', () => {
        const out = normalize(IBW_SVS, {});
        expect(out).toMatch(/^Tornado emergency for lansing Michigan\. /);
        expect(out).toContain('A tornado warning remains in effect until 2 PM for southeastern Clinton, northern Ingham and '
            + 'northeastern Eaton counties. At 1:30 PM, a confirmed large');
    });

    it('drops an area list that wraps inside a name and still reads the headline', () => {
        const out = normalize(LEGACY_SVS, { timeZone: false });
        expect(out).not.toMatch(/ky-/i);
        expect(out).toMatch(/^A tornado warning remains in effect until 2:10 PM for southwestern Jessamine, northern Boyle, /);
        expect(out).toContain('south central Woodford and Mercer counties. At 1:33 PM,');
    });

    it('reads an emergency headline in a new warning but no other headline', () => {
        const out = normalize(NEW_WARNING_HEADLINE, {});
        expect(out).toContain('Tornado emergency for lansing Michigan.');
        const plain = normalize(NEW_WARNING_HEADLINE.replace('TORNADO EMERGENCY FOR LANSING MICHIGAN', 'THIS IS A HEADLINE'), {});
        expect(plain).not.toMatch(/headline/i);
    });

    it('drops a zone forecast\'s header and the LDM sequence line in front of it', () => {
        const zfp = [
            '037 ',
            'FPUS53 KFSD 050857',
            'ZFPFSD',
            '',
            'ZONE FORECAST FOR SE SOUTH DAKOTA/NW IOWA/SW MINNESOTA',
            'NATIONAL WEATHER SERVICE SIOUX FALLS SD',
            '357 AM CDT THU AUG 5 2010',
            '',
            'SDZ050-063-052130-',
            'GREGORY-CHARLES MIX-',
            'INCLUDING THE CITIES OF...GREGORY...BURKE...WAGNER...PLATTE...',
            'LAKE ANDES...MARTY',
            '357 AM CDT THU AUG 5 2010',
            '',
            '.TODAY...PARTLY CLOUDY WITH A 20 PERCENT CHANCE OF THUNDERSTORMS.',
            'HIGHS IN THE MID 80S. NORTHEAST WINDS 5 TO 10 MPH. ',
            '.TONIGHT...PARTLY CLOUDY. LOWS IN THE LOWER 60S. ',
            '',
            '$$',
        ].join('\n');
        expect(normalize(zfp, {})).toBe('Today, partly cloudy with a 20 percent chance of thunderstorms. Highs in the mid 80s. '
            + 'Northeast winds 5 to 10 miles per hour. Tonight, partly cloudy. Lows in the lower 60s.');
        expect(normalize(zfp.replace('037 \n', ''), {})).toMatch(/^Today, partly cloudy/);
    });

    it('does the same for a mixed-case zone forecast with the SOH byte IEM keeps', () => {
        const zfp = [
            '\u0001',
            '498 ',
            'FPUS53 KDMX 052300',
            'ZFPDMX',
            '',
            'Zone Forecast Product for Iowa',
            'National Weather Service Des Moines IA',
            '458 PM CST Sat Dec 5 2026',
            '',
            'IAZ004-060600-',
            'Emmet-',
            'Including the city of Estherville',
            '458 PM CST Sat Dec 5 2026',
            '',
            '.TONIGHT...Cloudy. Patchy fog early.',
            '',
            '$$',
        ].join('\n');
        expect(normalize(zfp, {})).toBe('Tonight, cloudy. Patchy fog early.');
    });

    it('still reads an all-caps sentence that is not followed by the issuing office', () => {
        const out = normalize('THE NATIONAL WEATHER SERVICE HAS ISSUED A TORNADO WARNING FOR CENTRAL POLK COUNTY\nUNTIL 500 PM CDT.', {});
        expect(out).toMatch(/tornado warning for central polk county/i);
    });

    it('keeps the WarnGen fallback copy in step with the shared normalizer', () => {
        const shared = fs.readFileSync(path.join(root, 'assets/js/normalizer-core.js'), 'utf8');
        const vendored = fs.readFileSync(path.join(root, 'warngen/vendor/normalizer-core.js'), 'utf8');
        expect(vendored).toBe(shared);
    });
});
