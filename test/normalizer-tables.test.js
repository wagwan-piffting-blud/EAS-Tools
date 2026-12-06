import { describe, expect, it } from 'vitest';
import {
    clockTime,
    readClimateReport,
    readRegionalTemperatures,
    readRiverLevels,
    readTableProduct,
    readWeatherRoundup,
    windPhrase,
} from '../assets/js/normalizer-tables.js';

const HEADER = (wmo, pil, title, office, time) => ['000 ', wmo, pil, '', title, office, time, ''];

const dailyCli = (dayWord, extra = {}) => [
    ...HEADER('CDUS44 KAMA 312126', 'CLIAMA', 'CLIMATE REPORT', 'NATIONAL WEATHER SERVICE AMARILLO TX', '426 PM CDT SAT JUL 31 2010'),
    '...................................',
    '',
    `...THE ${extra.place || 'AMARILLO'} CLIMATE SUMMARY FOR JULY 31 2010...`,
    ...(dayWord === 'TODAY' ? ['VALID TODAY AS OF 0400 PM LOCAL TIME.'] : []),
    '',
    'WEATHER ITEM   OBSERVED TIME   RECORD YEAR NORMAL DEPARTURE LAST',
    '                VALUE   (LST)  VALUE       VALUE  FROM      YEAR',
    '..................................................................',
    'TEMPERATURE (F)',
    ` ${dayWord}`,
    `  MAXIMUM        ${extra.max || '94 '}   342 PM 105    1934  91      3       84`,
    '  MINIMUM         67     MM   54    1971  65      2       60',
    '  AVERAGE         81                        78      3       72',
    '',
    'PRECIPITATION (IN)',
    `  ${dayWord.padEnd(14)} ${extra.precip || '0.00'}          1.35 1908   0.09  -0.09     0.12`,
    `  MONTH TO DATE    ${extra.month || '8.02'}                      2.68   ${extra.monthDep || '5.34'}     3.78`,
    '  SINCE JAN 1     18.32                     12.10   6.22    10.33',
    '',
    'SNOWFALL (IN)',
    `  ${dayWord.padEnd(14)} ${extra.snow || '0.0'}           T    1999   0.0    0.0      0.0`,
    `  MONTH TO DATE    ${extra.snowMonth || '0.0'}                       T      0.0       T`,
    `  SNOW DEPTH       ${extra.depth || '0'}`,
    '',
    'DEGREE DAYS',
    ' HEATING',
    `  ${dayWord.padEnd(14)} ${extra.heat || '0'}                         0      0        0`,
    `  MONTH TO DATE    ${extra.heatMonth || '0'}                         1     -1        0`,
    ' COOLING',
    `  ${dayWord.padEnd(14)} 16                        13      3        7`,
    '  MONTH TO DATE  373                       405    -32      416',
    '',
    'WIND (MPH)',
    '  HIGHEST WIND SPEED    15   HIGHEST WIND DIRECTION     S (170)',
    '',
    `THE AMARILLO CLIMATE NORMALS FOR ${dayWord === 'TODAY' ? 'TOMORROW' : 'TODAY'}`,
    '                         NORMAL    RECORD    YEAR',
    ' MAXIMUM TEMPERATURE (F)   91       105      1944',
    ' MINIMUM TEMPERATURE (F)   66        55      1925',
    '',
    'SUNRISE AND SUNSET',
    'JULY 31 2010..........SUNRISE   655 AM CDT   SUNSET   851 PM CDT',
    'AUGUST  1 2010........SUNRISE   656 AM CDT   SUNSET   850 PM CDT',
    '',
    '$$',
].join('\n');

const monthlyClm = [
    ...HEADER('CXUS51 KILN 011220', 'CLMCMH', 'CLIMATE REPORT', 'NATIONAL WEATHER SERVICE WILMINGTON OH', '817 AM EDT WED APR 1 2015'),
    '...THE COLUMBUS CLIMATE SUMMARY FOR THE MONTH OF MARCH 2015...',
    '',
    "WEATHER         OBSERVED          NORMAL  DEPART  LAST YEAR'S",
    '                 VALUE   DATE(S)  VALUE   FROM    VALUE  DATE(S)',
    'TEMPERATURE (F)',
    'RECORD',
    ' HIGH              85   03/22/2012',
    'HIGHEST            69   03/16        50      19       69  03/11',
    'LOWEST              4   03/06        31     -27        7  03/04',
    'AVG. MAXIMUM     47.6              51.1    -3.5     48.4',
    'AVG. MINIMUM     28.1              32.7    -4.6     27.1',
    'MEAN             37.9              41.9    -4.0     37.7',
    '',
    'PRECIPITATION (INCHES)',
    'TOTALS           3.92              3.02    0.90     2.59',
    'GREATEST',
    ' 24 HR. TOTAL    0.63   03/13 TO 03/14',
    '',
    'SNOWFALL (INCHES)',
    'TOTALS            5.4               4.2     1.2      4.5',
    'GREATEST',
    ' 24 HR TOTAL      3.6   03/01 TO 03/01',
    '',
    'DEGREE_DAYS',
    'HEATING TOTAL     834               716     118      837',
    'COOLING TOTAL       0                 0       0        0',
    '',
    'WIND (MPH)',
    'AVERAGE WIND SPEED              7.9',
    '$$',
].join('\n');

describe('climate reports', () => {
    it('reads an evening daily climate report the way CRS formatters did', () => {
        const text = readClimateReport(dailyCli('TODAY'));
        expect(text).toBe([
            'The Amarillo climate summary for July 31, 2010, as of 4 PM.',
            "Today's high temperature was 94 degrees at 3:42 PM.",
            'The normal high is 91, and the record high is 105 degrees, set in 1934.',
            "Today's low temperature was 67 degrees.",
            'The normal low is 65, and the record low is 54 degrees, set in 1971.',
            'The mean temperature was 81 degrees, 3 degrees above the normal of 78.',
            'No precipitation fell today, which leaves the monthly total at 8.02 inches.',
            'This is 5.34 inches above the normal amount of 2.68 inches for July.',
            'The total precipitation for the year stands at 18.32 inches, which is 6.22 inches above normal.',
            'There were no heating degree days today.',
            'There were 16 cooling degree days today, which brings the monthly total to 373.',
            'The normal high temperature for tomorrow is 91 degrees, and the normal low is 66.',
            'For tomorrow, the record high is 105, set in 1944, and the record low is 55, set in 1925.',
            'Sunrise tomorrow is at 6:56 AM, and sunset is at 8:50 PM.',
        ].join(' '));
    });

    it('reads a morning report for yesterday with rain, snow and records', () => {
        const text = readClimateReport(dailyCli('YESTERDAY', {
            place: 'YOUNGSTOWN OH', max: '99R', precip: '1.00', month: '1.25', monthDep: '0.00', snow: 'T',
            snowMonth: '2.5', depth: '3', heat: '1', heatMonth: '12',
        }));
        expect(text).toMatch(/^The Youngstown, Ohio climate summary for July 31, 2010\. Yesterday's high temperature was 99 degrees at 3:42 PM\. This high set a new record\./);
        expect(text).toContain('1.00 inch of precipitation fell yesterday, which brings the monthly total to 1.25 inches. This is the normal amount for July.');
        expect(text).toContain('A trace of snow fell yesterday. The total snowfall for the month stands at 2.5 inches. The snow depth is 3 inches.');
        expect(text).toContain('There was 1 heating degree day yesterday, which brings the monthly total to 12.');
        expect(text).toContain('The normal high temperature for today is 91 degrees');
        expect(text).toMatch(/Sunrise today is at 6:55 AM, and sunset is at 8:51 PM\.$/);
    });

    it('reads a trace day and a missing month without inventing numbers', () => {
        const text = readClimateReport(dailyCli('TODAY', { precip: 'T', month: 'T', snow: '1.5', snowMonth: 'T' }));
        expect(text).toContain('A trace of precipitation fell today, which leaves the monthly total at a trace.');
        expect(text).toContain('1.5 inches of snow fell today. The total snowfall for the month stands at a trace.');
        expect(readClimateReport(dailyCli('TODAY', { precip: 'MM' }))).not.toMatch(/precipitation fell/);
    });

    it('reads a monthly climate summary', () => {
        expect(readClimateReport(monthlyClm)).toBe([
            'The Columbus climate summary for the month of March 2015.',
            'The average temperature was 37.9 degrees, which is 4.0 degrees below normal.',
            'The average high temperature was 47.6, and the average low temperature was 28.1.',
            'The highest temperature was 69 on the 16th.',
            'The lowest temperature was 4 on the 6th.',
            'The total precipitation for the month was 3.92 inches, which is 0.90 inches above normal.',
            'The greatest 24 hour precipitation was 0.63 inches from the 13th to the 14th.',
            'The total snowfall for the month was 5.4 inches, which is 1.2 inches above normal.',
            'The greatest 24 hour snowfall was 3.6 inches on the 1st.',
            'There were 834 heating degree days, which is 118 above normal.',
            'There were no cooling degree days, which is normal.',
        ].join(' '));
    });

    it('leaves products that are not climate tables alone', () => {
        expect(readClimateReport('...THE AMARILLO CLIMATE SUMMARY FOR JULY 31 2010...\nNO TABLE HERE')).toBeNull();
        expect(readClimateReport('ZONE FORECAST\nTONIGHT...CLEAR.')).toBeNull();
    });
});

describe('regional temperature tables', () => {
    const rtp = [
        ...HEADER('ASUS65 KFGZ 050035', 'RTPFGZ', 'REGIONAL TEMPERATURE AND PRECIPITATION SUMMARY', 'NATIONAL WEATHER SERVICE FLAGSTAFF AZ', '535 PM MST SAT OCT 4 2008'),
        '.B PHX  1004  MS DH17/TN/TX/PP/SF/SD',
        ':ID     STATION               ELEV  LOW  HIGH  PRECIP  SNOW  DEPTH',
        ':   ARIZONA',
        'ALPA3 :ALPINE                 8050:   M /   M /    M /      /     /',
        'FGZ   :BELLEMONT              7152:  47 /  55 / 0.23 /      /     /',
        'PHRA3 :GRAND CANYON PHANTOM   2530:  61 /  79 /    T /      /     /',
        'GCNA3 :GRAND CANYON SOUTH RIM 6785:  40 /   M /    M /  2.0 /   3 /',
        'SELA3 :SELIGMAN               5250:   M /  65 / 0.00 /    T /     /',
        'BETA3 :NAVAJO NM              7286:  41 /  69 /    M /      /     /',
        '.END',
    ].join('\n');

    it('reads each station with its high, low and precipitation', () => {
        expect(readRegionalTemperatures(rtp)).toBe([
            'Here are the high and low temperatures and precipitation from around the region.',
            'At Bellemont, the high was 55 and the low was 47, with 0.23 inches of precipitation.',
            'At Grand Canyon Phantom, the high was 79 and the low was 61, with a trace of precipitation.',
            'At Grand Canyon South Rim, the low was 40, with 2.0 inches of new snow.',
            'At Seligman, the high was 65, with no precipitation and a trace of snow.',
            'At Navajo National Monument, the high was 69 and the low was 41.',
        ].join(' '));
    });

    it('needs a temperature column', () => {
        expect(readRegionalTemperatures(rtp.replace('DH17/TN/TX/PP/SF/SD', 'DH17/PP'))).toBeNull();
        expect(readRegionalTemperatures('NOTHING')).toBeNull();
    });
});

describe('weather roundups', () => {
    const hwr = [
        ...HEADER('NZUS43 KILX 020510', 'HWRILX', 'AREA WEATHER ROUNDUP', 'NATIONAL WEATHER SERVICE, LINCOLN IL', '1200 AM CDT WED JUN 02 2010'),
        '  ',
        'CITY           SKY/WX    TMP DP  RH WIND       PRES   REMARKS',
        'BLOOMINGTON    CLOUDY    75  68  79 S13       29.78F',
        'CHAMPAIGN      MOCLDY    74  64  71 S9        29.79F',
        'EFFINGHAM      NOT AVBL',
        'GALESBURG      CLOUDY    66  64  94 NE6       29.68F THUNDER',
        'MACOMB         TSTM      66  63  88 E14       29.67F',
        'OLNEY-NOBLE AP CLEAR     75  70  83 CALM      29.81S',
        '$$',
        '...REGIONAL REPORTS...',
        'CITY           SKY/WX    TMP DP  RH WIND       PRES   REMARKS',
        "CHICAGO O'HARE CLOUDY    75  66  73 S8        29.75F",
        'DES MOINES     LGT RAIN  67  62  84 SE13      29.69S',
        'KIRKSVILLE     LGT RAIN  64  61  88 N15G25    29.82S',
        'ST LOUIS       FAIR       M  69  MM S9        29.77F',
        'MT VERNON      N/A',
        '$$',
    ].join('\n');

    it('groups the cities by sky and weather', () => {
        expect(readWeatherRoundup(hwr)).toBe([
            'At midnight, here are the latest weather reports from around the region.',
            "It was cloudy, with a temperature of 75 at Bloomington, 66 at Galesburg, and 75 at Chicago O'Hare.",
            'At Champaign, it was mostly cloudy, with a temperature of 74.',
            'At Macomb, a thunderstorm was reported, with a temperature of 66.',
            'At Olney-Noble Airport, it was clear, with a temperature of 75.',
            'Light rain was reported, with a temperature of 67 at Des Moines and 64 at Kirksville.',
            'It was fair at Saint Louis.',
            'The reports from Effingham and Mount Vernon were not available.',
        ].join(' '));
    });

    it('reads a single missing city and needs a header row', () => {
        expect(readWeatherRoundup(hwr.replace('MT VERNON      N/A\n', ''))).toMatch(/The report from Effingham was not available\.$/);
        expect(readWeatherRoundup('BLOOMINGTON    CLOUDY    75  68  79 S13       29.78F')).toBeNull();
    });

    it('reads wind groups', () => {
        expect(windPhrase('S12G20')).toBe('south at 12 miles an hour, gusting to 20');
        expect(windPhrase('CALM')).toBe('calm');
        expect(windPhrase('VRB5')).toBe('variable at 5 miles an hour');
        expect(windPhrase('MISG')).toBeNull();
    });
});

describe('river and lake levels', () => {
    const rva = [
        ...HEADER('SRUS42 KCAE 041349', 'RVACAE', 'DAILY RIVER AND LAKE LEVELS', 'NATIONAL WEATHER SERVICE COLUMBIA SC', '846 AM EST THU NOV 04 2004'),
        '                      FLOOD    CURRENT',
        'RIVER BASIN           STAGE    STAGE    DAY/TIME  24 HOUR CHANGE',
        'SAVANNAH AT ',
        'AUGUSTA-BUTLER CREEK   21.0      1.6    THU 07 AM     -0.9',
        'TREZESVANTS LDG        80.0     77.0    THU 06 AM     -0.2',
        'SANDY RUN              23.0        M    THU 06 AM        M',
        '                       FULL',
        'RESERVOIR              POOL  ELEVATION  DAY TIME  24 HOUR CHANGE',
        'SAVANNAH BASIN',
        'THURMOND(CLARKS HILL) 330.0    330.2    THU 01 AM         M',
        'LAKE MURRAY           360.0    353.9    THU 12 AM         M',
        '$$',
        'IGNORED               10.0      1.0',
    ].join('\n');

    it('reads river stages and lake levels', () => {
        expect(readRiverLevels(rva)).toBe([
            'Here are the river and lake levels for today.',
            'The Savannah River at Augusta-Butler Creek was 1.6 feet, flood stage is 21.0.',
            'The Savannah River at Trezesvants Landing was 77.0 feet, flood stage is 80.0.',
            'The level of Thurmond (Clarks Hill) Lake was 330.2 feet, full pool is 330.0.',
            'The level of Lake Murray was 353.9 feet, full pool is 360.0.',
        ].join(' '));
    });

    it('reads a stage without a river heading and skips products without stages', () => {
        expect(readRiverLevels('LOCATION     FLOOD STAGE   CURRENT STAGE\nCAMDEN    24.0   5.2')).toBe(
            'Here are the river and lake levels for today. The river at Camden was 5.2 feet, flood stage is 24.0.');
        expect(readRiverLevels('LOCATION     FLOOD STAGE   CURRENT STAGE\nNO ROWS')).toBeNull();
        expect(readRiverLevels('TONIGHT...CLEAR.')).toBeNull();
    });
});

describe('table edge cases', () => {
    it('reads a daily report with an unknown date, flat departures and no normals', () => {
        const text = readClimateReport([
            '...THE MCALLEN CLIMATE SUMMARY FOR SPRING BREAK...',
            'WEATHER ITEM   OBSERVED TIME   RECORD YEAR NORMAL DEPARTURE LAST',
            'TEMPERATURE (F)',
            ' TODAY',
            '  MAXIMUM         80     MM    95    1950   80      0       79',
            '  MINIMUM         MM',
            '  AVERAGE         70                        70      0       71',
            'PRECIPITATION (IN)',
            '  TODAY           0.10        2.00  1910   0.05   0.05    0.00',
            '  MONTH TO DATE   0.50                      0.80  -0.30    0.20',
            '  SINCE JAN 1     MM',
            'DEGREE DAYS',
            ' HEATING',
            '  TODAY           MM',
            'THE MCALLEN CLIMATE NORMALS FOR TOMORROW',
            ' MAXIMUM TEMPERATURE (F)   81        MM      MM',
        ].join('\n'));
        expect(text).toBe([
            'The Mcallen climate summary for Spring Break.',
            "Today's high temperature was 80 degrees.",
            'The normal high is 80, and the record high is 95 degrees, set in 1950.',
            'The mean temperature was 70 degrees, which is the normal of 70.',
            '0.10 inches of precipitation fell today, which brings the monthly total to 0.50 inches.',
            'This is 0.30 inches below the normal amount of 0.80 inches.',
            'The normal high temperature for tomorrow is 81 degrees.',
        ].join(' ').replace('Mcallen', 'McAllen'));
    });

    it('reads a record column with no year and a monthly report without a date', () => {
        const text = readClimateReport([
            '...THE ST JOHNSBURY VT CLIMATE SUMMARY FOR THE MONTH OF SMARCH 2015...',
            'WEATHER         OBSERVED          NORMAL  DEPART  LAST',
            'TEMPERATURE (F)',
            'HIGHEST            MM',
            'MEAN             30.0              30.0     0.0     31.0',
            'PRECIPITATION (INCHES)',
            'TOTALS              T              3.02   -3.02     2.59',
            'SNOWFALL (INCHES)',
            'TOTALS            0.0               4.2    -4.2      4.5',
            'DEGREE_DAYS',
            'HEATING TOTAL       1               716    -715      837',
            'COOLING TOTAL      MM',
        ].join('\n'));
        expect(text).toBe([
            'The Saint Johnsbury, Vermont climate summary for the month of Smarch 2015.',
            'The average temperature was 30.0 degrees, which is normal.',
            'The total precipitation for the month was a trace, which is 3.02 inches below normal.',
            'There was 1 heating degree day, which is 715 below normal.',
        ].join(' '));
        const recordNoYear = readClimateReport([
            '...THE AMARILLO CLIMATE SUMMARY FOR JULY 31 2010...',
            'WEATHER ITEM   OBSERVED TIME   RECORD YEAR NORMAL DEPARTURE LAST',
            'TEMPERATURE (F)',
            '  MAXIMUM         94    342 PM  MM    91      3       84',
            '  MINIMUM         60    500 AM   T    55      5       50',
        ].join('\n'));
        expect(recordNoYear).toContain("Today's high temperature was 94 degrees at 3:42 PM. The normal high is 91.");
        expect(recordNoYear).toContain("Today's low temperature was 60 degrees at 5 AM. The normal low is 55.");
    });

    it('maps SHEF codes and skips rows that are not stations', () => {
        const text = readRegionalTemperatures([
            'REGIONAL MAX/MIN TEMPERATURE AND PRECIPITATION TABLE',
            '.B DEN 1004 DH07/TAIRZX/TAIRZN/PPDRZZ/XX',
            'NOT A STATION ROW',
            'DEN   :DENVER AFB             : 70 / 40 / 0.01 / 9',
            'ASE   :ASPEN SP               : M / M / M / 9',
            'MCG   :MCGRATH NP             : 33 / M / M',
            '.END',
            '.B DEN 1004 DH07/PPDRZZ',
            'XYZ   :NOWHERE                : 0.50',
            '.END',
        ].join('\n'));
        expect(text).toBe([
            'Here are the high and low temperatures and precipitation from around the region.',
            'At Denver Air Force Base, the high was 70 and the low was 40, with 0.01 inches of precipitation.',
            'At McGrath National Park, the high was 33.',
        ].join(' '));
    });

    it('reads unknown weather words, cities without a temperature and a STATION header', () => {
        const text = readWeatherRoundup([
            'STATION        SKY/WX    TMP DP  RH WIND       PRES   REMARKS',
            'ALPHA          FRZ DRZL  31  30  96 N5        30.01R',
            'BETA           FRZ DRZL  30  29  96 N6        30.02R',
            'GAMMA          FRZ DRZL   M  29  MM N6        30.02R',
            'DELTA          SMOKE     80  40  25 W10       29.90F',
            '               CLOUDY    70  60  80 S5        29.90F',
            '...SECTION...',
            'IGNORED        CLOUDY    70  60  80 S5        29.90F',
        ].join('\n'));
        expect(text).toBe([
            'Here are the latest weather reports from around the region.',
            'Freezing drizzle was reported, with a temperature of 31 at Alpha and 30 at Beta.',
            'Freezing drizzle was reported at Gamma.',
            'At Delta, smoke was reported, with a temperature of 80.',
        ].join(' '));
    });

    it('reads a named lake and a missing flood stage', () => {
        expect(readRiverLevels([
            'LOCATION         FLOOD   CURRENT',
            'PEE DEE AT',
            'CHERAW              M      7.1',
            'RESERVOIR        POOL  ELEVATION',
            'LAKE MARION      76.8     75.4',
        ].join('\n'))).toBe('Here are the river and lake levels for today. The Pee Dee River at Cheraw was 7.1 feet. '
            + 'The level of Lake Marion was 75.4 feet, full pool is 76.8.');
    });
});

describe('table product dispatch and clock times', () => {
    it('tries each reader and falls through to null', () => {
        expect(readTableProduct(monthlyClm)).toMatch(/^The Columbus climate summary/);
        expect(readTableProduct('.TONIGHT...CLEAR. LOWS 35 TO 40.')).toBeNull();
        expect(readTableProduct(null)).toBeNull();
    });

    it('reads AWIPS clock times', () => {
        expect(clockTime('342 PM')).toBe('3:42 PM');
        expect(clockTime('1200 PM')).toBe('noon');
        expect(clockTime('1200 AM')).toBe('midnight');
        expect(clockTime('7 AM')).toBe('7 AM');
        expect(clockTime('1275 PM')).toBeNull();
        expect(clockTime('MM')).toBeNull();
    });
});
