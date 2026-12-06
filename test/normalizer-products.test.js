import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const context = { window: {}, document: { getElementById: () => null } };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root, 'assets/js/normalizer-core.js'), 'utf8'), context);
const normalize = (lines, options = {}) => context.window.normalizeNwsBulletin(lines.join('\n'), options);

const HEADER = (wmo, pil, title, office = 'National Weather Service Des Moines IA', time = '848 PM CDT Sat Oct 3 2026') => [
    '\u0001', '930 ', wmo, pil, '', title, office, time, '',
];

describe('product conversion across the CRS and BMH eras', () => {
    it('reads a special marine warning whose area follows a blank line', () => {
        const out = normalize([
            ...HEADER('WHUS53 KLOT 050412', 'SMWLOT', 'Special Marine Warning', 'National Weather Service Chicago/Romeoville'),
            'The National Weather Service in Chicago has issued a', '',
            '* Special Marine Warning for...', '',
            '  Open Waters from Winthrop Harbor to Wilmette Harbor out to Mid', 'Lake...', '',
            '* Until 1230 AM CDT.', '',
            '* At 1112 PM CDT, strong thunderstorms were located 26 nm east of Waukegan Harbor.', '',
            '  HAZARD...Wind gusts to 40 knots.', '', '$$',
        ]);
        expect(out).toMatch(/^The National Weather Service in Chicago has issued a Special Marine Warning for Open Waters from Winthrop Harbor to Wilmette Harbor out to Mid Lake until 12:30 AM\./);
        expect(out).toContain('26 nautical miles east of Waukegan Harbor');
        expect(out).toContain('Hazard, wind gusts to 40 knots.');
    });

    it('reads the segment after a flood warning overview that ends with &&', () => {
        const out = normalize([
            ...HEADER('WGUS43 KDMX 040148', 'FLWDMX', 'Flood Warning'),
            '...The National Weather Service in Des Moines has issued a Flood',
            'Warning for the following rivers in Iowa...', '',
            '  Iowa River near Tama Hwy E49 affecting Poweshiek and Tama Counties.', '', '&&', '',
            'IAC157-171-051200-', '/O.NEW.KDMX.FL.W.0050.261004T1200Z-261007T0000Z/', '/TMAI4.1.ER.261004T1200Z.261005T0600Z.261006T0000Z.NO/',
            '848 PM CDT Sat Oct 3 2026', '',
            '* WHAT...Minor flooding is forecast.', '', '$$',
        ]);
        expect(out).toContain('The National Weather Service in Des Moines has issued a Flood Warning for the following rivers in Iowa.');
        expect(out).toContain('Iowa River near Tama Hwy E49 affecting Poweshiek and Tama Counties.');
        expect(out).toMatch(/minor flooding is forecast/i);
    });

    it('drops a relayed civil message header and keeps acronyms and casing', () => {
        const out = normalize([
            '\u0001', '965 ', 'WOUS41 KBOX 222241', 'CEMBOX', 'RIC001-003-230041-', '',
            'BULLETIN - EAS ACTIVATION REQUESTED', 'Civil Emergency Message', 'RI Rhode Island Emergency Management Agency',
            'Relayed by National Weather Service Boston/Norton MA', '541 PM EST Sun Feb 22 2026', '',
            'The following message is transmitted at the request of RIEMA.', '',
            'RIEMA: Whiteout conditions will make TRAVEL treacherous and potentially LIFE THREATENING near Marion.', '',
            'RIEMA: Whiteout conditions will make TRAVEL treacherous and potentially LIFE THREATENING near Marion.', '',
            '&&', '', '$$',
        ]);
        expect(out).toBe('The following message is transmitted at the request of RIEMA. RIEMA: Whiteout conditions will make travel treacherous and potentially life threatening near Marion.');
    });

    it('reads what expired or was cancelled from the headline', () => {
        const out = normalize([
            ...HEADER('WWUS73 KDMX 042200', 'NPWDMX', 'URGENT - WEATHER MESSAGE'),
            'IAZ004-005-042300-', '/O.EXP.KDMX.WI.Y.0012.000000T0000Z-261004T2200Z/', 'Emmet-Kossuth-',
            '500 PM CDT Sun Oct 4 2026', '',
            '...WIND ADVISORY WILL EXPIRE AT 5 PM CDT THIS AFTERNOON...', '',
            'Wind speeds have diminished.', '', '$$',
        ]);
        expect(out).toBe('Wind advisory will expire at 5 PM this afternoon. Wind speeds have diminished.');
    });

    it('drops SHEF data blocks, table rows, rulers and memo lines', () => {
        const out = normalize([
            ...HEADER('NOUS43 KDMX 051200', 'PNSDMX', 'PUBLIC INFORMATION STATEMENT'),
            'DAILY 4 INCH SOIL TEMPERATURES.', '',
            '.BR DSM 0530 C DH1730/TSRIZX', ':ID     LOCATION    4 INCH TEMP', 'ATLI4 : ATLANTIC : 65', '.END', '',
            'NEW INFORMATION', '---------------', 'TO - ALL PARTICIPANTS', '',
            'JANESVILLE  13.0  15.0  18.0  :  5  9', '',
            '.BR WITHOUT AN END STAYS QUIET', 'THE REST IS READ.', '', '$$',
        ]);
        expect(out).toBe('Daily 4 inch soil temperatures. New information. The rest is read.');
    });

    it('reads clock times, articles, midnight and noon the way the rest of a product reads them', () => {
        expect(normalize(['At 10:00 PM CDT Monday the stage was 12.4 feet.'])).toBe('At 10 PM Monday the stage was 12.4 feet.');
        expect(normalize(['The statement will expire at noon CDT today.'])).toBe('The statement will expire at noon today.');
        expect(normalize(['THE WATCH WILL EXPIRE AT MIDNIGHT CDT TONIGHT.'], { timeZone: true })).toMatch(/midnight Central Daylight Time tonight/i);
        expect(normalize(['At 1303 a wildfire was burning near Scott.'])).toBe('At 1:03 PM a wildfire was burning near Scott.');
        const eww = normalize([
            'The National Weather Service in Mobile has issued a', '',
            '* Extreme Wind Warning for...', '  Southern Okaloosa County in northwestern Florida...', '',
            '* Until 300 AM CDT.', '', '$$',
        ]);
        expect(eww).toMatch(/^The National Weather Service in Mobile has issued an Extreme Wind Warning for southern Okaloosa County/);
    });

    it('joins a two-column county list with "and"', () => {
        const out = normalize([
            'SEVERE THUNDERSTORM WATCH 304 REMAINS VALID UNTIL 1100 PM CDT FOR THE FOLLOWING AREAS', '',
            'IN NORTHWEST IOWA', '', 'EMMET                 PALO ALTO             ', '', '$$',
        ]);
        expect(out).toContain('Emmet and Palo Alto.');
    });

    it('starts a hydrologic outlook at its title, not at a later "national weather services" sentence', () => {
        const out = normalize([
            ...HEADER('FGUS73 KDMX 051200', 'ESFDMX', 'HYDROLOGIC OUTLOOK...CORRECTED DATE', 'NATIONAL WEATHER SERVICE DES MOINES IA', '1200 PM CST THU FEB 5 2004'),
            'THIS OUTLOOK COVERS THE CEDAR RIVER.', '',
            'THE NATIONAL WEATHER SERVICES ADVANCED HYDROLOGIC PREDICTION SERVICE IS USED.', '', '$$',
        ]);
        expect(out).toMatch(/^This outlook covers the cedar river\./i);
    });

    it('drops an updated or corrected title, a short AWIPS id and a one-digit issue time', () => {
        const zfp = normalize([
            ...HEADER('FPUS56 KSGX 071700', 'ZFPSGX', 'ZONE FORECAST PRODUCT FOR EXTREME SOUTHWESTERN CALIFORNIA...UPDATED',
                'NATIONAL WEATHER SERVICE SAN DIEGO CA', '9 AM PST SUN NOV 7 2004'),
            'CAZ043-080000-', 'SAN DIEGO COUNTY COASTAL AREAS-', '9 AM PST SUN NOV 7 2004', '',
            '.TODAY...SHOWERS. HIGHS 67 TO 72.', '', '$$',
        ]);
        expect(zfp).toBe('Today, showers. Highs 67 to 72.');
        const glf = normalize([
            '296 ', 'FZUS61 KCLE 271948', 'GLFLE ', '', 'OPEN LAKE FORECAST FOR LAKE ERIE...CORRECTED',
            'NATIONAL WEATHER SERVICE CLEVELAND OH', '348 PM EDT THU MAY 27 2010', '',
            '.SYNOPSIS...HIGH PRESSURE WILL BUILD ACROSS THE GREAT LAKES.', '', '$$',
        ]);
        expect(glf).toBe('Synopsis, high pressure will build across the great lakes.');
        const tcp = normalize([
            '000 ', 'WTNT32 KNHC 181448', 'TCPAT2', 'BULLETIN', 'TROPICAL STORM PHILIPPE ADVISORY NUMBER   5',
            'NWS TPC/NATIONAL HURRICANE CENTER MIAMI FL', '11 AM EDT SUN SEP 18 2005', ' ',
            'INTERESTS IN THE LESSER ANTILLES SHOULD MONITOR THE PROGRESS OF PHILIPPE.', '', '$$',
        ]);
        expect(tcp).toMatch(/^Interests in the lesser antilles should monitor the progress of philippe\.$/i);
    });

    it('reads marine shorthand the way CRS did', () => {
        const out = normalize([
            ...HEADER('FZUS51 KOKX 272130', 'CWFOKX', 'COASTAL WATERS FORECAST', 'NATIONAL WEATHER SERVICE NEW YORK NY', '530 PM EDT SUN JUN 27 2010'),
            'ANZ335-280930-', 'LONG ISLAND SOUND WEST OF NEW HAVEN CT/PORT JEFFERSON NY-', '530 PM EDT SUN JUN 27 2010', '',
            '.TONIGHT...SW WINDS 5 TO 10 KT. SEAS 1 FT OR LESS...THEN AROUND 2 FT AFTER MIDNIGHT. A SLIGHT CHANCE OF',
            'SHOWERS AND TSTMS. VSBY 1 NM OR LESS.',
            '.MON...SW WINDS 10 TO 15 KT WITH GUSTS UP TO 1 KT. HIGH PRES WILL BUILD IN FROM THE W TONIGHT AND SAT.',
            '.TUE NIGHT...LOW MOVING E AT 11 KT NEAR 39N 145W. A MIX OF SUN AND CLOUDS. SUN NIGHT...CLEAR.',
            '.WED...NORTH OF 25N WEST OF 90W. HIGHS IN THE 60S TO 70S.', '', '$$',
        ]);
        expect(out).toContain('Tonight, southwest winds 5 to 10 knots. Seas 1 foot or less, then around 2 feet after midnight.');
        expect(out).toContain('A slight chance of showers and thunderstorms. Visibility 1 nautical mile or less.');
        expect(out).toContain('Monday, southwest winds 10 to 15 knots with gusts up to 1 knot.');
        expect(out).toContain('High pressure will build in from the west tonight and Saturday.');
        expect(out).toContain('Tuesday night, low moving east at 11 knots near 39 north 145 west. A mix of sun and clouds. Sunday night, clear.');
        expect(out).toContain('Wednesday, north of 25 north west of 90 west. Highs in the 60s to 70s.');
    });

    it('skips a fire weather period table and an empty remarks line', () => {
        const out = normalize([
            ...HEADER('FNUS52 KRAH 260858', 'FWFRAH', 'FIRE WEATHER PLANNING FORECAST FOR CENTRAL NORTH CAROLINA', 'NATIONAL WEATHER SERVICE RALEIGH NC', '458 AM EDT WED OCT 26 2011'),
            '.SYNOPSIS...HIGH PRESSURE WILL PERSIST OVER THE SOUTHEAST STATES.', '',
            'NCZ021-262115-', 'FORSYTH-', '458 AM EDT WED OCT 26 2011', '',
            '                      TODAY        TONIGHT      THU', '',
            'CLOUD COVER           CLEAR        MCLEAR       PCLDY',
            'MIXING HGT(FT-AGL)    3100                      3500',
            'DISPERSION                         POOR', '',
            'REMARKS...NONE.', '', '$$',
        ]);
        expect(out).toBe('Synopsis, high pressure will persist over the southeast states.');
    });

    it('turns list dashes into sentences and keeps the voice off section underlines', () => {
        const out = normalize([
            ...HEADER('WTUS82 KMFL 101500', 'HLSMFL', 'Hurricane Milton Local Statement Advisory Number 21', 'National Weather Service Miami FL', '1100 AM EDT Thu Oct 10 2024'),
            '**Hurricane Milton remains a hurricane**', '',
            'NEW INFORMATION', '---------------', '',
            '* CHANGES TO WATCHES AND WARNINGS:', '    - The Tropical Storm Warning has been cancelled', '    - A Storm Surge Warning remains in effect', '', '$$',
        ]);
        expect(out).not.toMatch(/\*|---/);
        expect(out).toContain('Hurricane Milton remains a hurricane.');
        expect(out).toContain('The Tropical Storm Warning has been cancelled.');
    });
});
