import { STATE_NAMES } from './nws-text-style.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
    'November', 'December'];
const YEAR = /^(?:1[89]\d\d|20\d\d)$/;
const MISSING = /^(?:MM?|M+|N\/A)$/i;

function lineList(raw) {
    return String(raw || '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));
}

function titleWords(text) {
    return String(text || '').toLowerCase().split(/(\s+|-|\/)/)
        .map((w) => w.replace(/^(\(?)([a-z])/, (m, open, c) => open + c.toUpperCase())).join('')
        .replace(/\b(Mc|O')([a-z])/g, (m, p, c) => `${p}${c.toUpperCase()}`)
        .replace(/\b(Ap|Ft|Mt|St|Afb)\b(?!\.)/g, (m) => ({ Ap: 'Airport', Ft: 'Fort', Mt: 'Mount', St: 'Saint', Afb: 'Air Force Base' })[m])
        .replace(/\bS\.p\.$|\bSp$/, 'State Park').replace(/\bNm$/, 'National Monument').replace(/\bNp$/, 'National Park')
        .replace(/\bNat Bridge\b/, 'Natural Bridge');
}

function placeName(text) {
    const m = String(text || '').trim().match(/^(.*?)\s+([A-Z]{2})$/);
    if (m && STATE_NAMES[m[2]]) return `${titleWords(m[1])}, ${STATE_NAMES[m[2]]}`;
    return titleWords(text);
}

export function clockTime(token) {
    const m = /^(\d{1,4})\s*([AP])\.?M\.?$/i.exec(String(token || '').trim());
    if (!m) return null;
    const n = Number(m[1]);
    let hour = n >= 100 ? Math.floor(n / 100) : n;
    const minute = n >= 100 ? n % 100 : 0;
    if (hour > 12 || minute > 59 || hour === 0 && n < 100) return null;
    const half = m[2].toUpperCase();
    if (hour === 12 && minute === 0) return half === 'P' ? 'noon' : 'midnight';
    if (hour === 0) hour = 12;
    return `${hour}${minute ? `:${String(minute).padStart(2, '0')}` : ''} ${half}M`;
}

function ordinal(n) {
    const v = Number(n);
    const tens = v % 100;
    const suffix = tens >= 11 && tens <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][v % 10] || 'th';
    return `${v}${suffix}`;
}

function dayOfMonth(mmdd) {
    const m = /^(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?$/.exec(mmdd || '');
    return m ? `the ${ordinal(Number(m[2]))}` : null;
}

function plainValue(v) {
    if (v == null || MISSING.test(v)) return null;
    return String(v).replace(/R$/, '').replace(/^\+/, '');
}

function isNumber(v) {
    return v != null && /^-?\d+(?:\.\d+)?R?$/.test(v);
}

function absValue(v) {
    return plainValue(v).replace(/^-/, '');
}

function unitWord(value, one, many) {
    return Number(value) === 1 ? one : many;
}

function amount(v, one, many) {
    const value = plainValue(v);
    return value == null ? null : `${value} ${unitWord(value, one, many)}`;
}

function departurePhrase(dep, one, many) {
    if (!isNumber(dep)) return null;
    const v = Number(plainValue(dep));
    if (v === 0) return 'which is normal';
    const unit = one ? ` ${unitWord(absValue(dep), one, many)}` : '';
    return `which is ${absValue(dep)}${unit} ${v > 0 ? 'above' : 'below'} normal`;
}

function cells(rest) {
    const raw = String(rest || '').trim().split(/\s+/).filter(Boolean);
    const out = [];
    for (let i = 0; i < raw.length; i++) {
        if (/^\d{1,4}$/.test(raw[i]) && /^[AP]M$/i.test(raw[i + 1] || '')) {
            out.push(`${raw[i]} ${raw[i + 1].toUpperCase()}`);
            i++;
        } else {
            out.push(raw[i]);
        }
    }
    return out;
}

function splitRow(line) {
    const m = /^\s*([A-Z][A-Z.'/]*(?: [A-Z][A-Z.'/]*)*(?: \d{1,2}(?:\/\d{1,2})?)?)\s{2,}(\S.*)$/.exec(line);
    return m ? { label: m[1].replace(/\.$/, ''), values: cells(m[2]) } : null;
}

function recordRow(values, withTime) {
    const out = { observed: values[0], time: null, record: null, year: null, normal: null, departure: null, last: null };
    let at = 1;
    if (withTime && values[at] && (/[AP]M$/.test(values[at]) || MISSING.test(values[at]) && YEAR.test(values[at + 2] || ''))) {
        out.time = values[at];
        at++;
    }
    let tail = values.slice(at);
    const yearAt = tail.findIndex((v, i) => i >= 1 && YEAR.test(v));
    if (yearAt >= 1) {
        out.record = tail[yearAt - 1];
        out.year = tail[yearAt];
        tail = tail.slice(yearAt + 1);
    } else if (tail.length >= 4) {
        out.record = tail[0];
        tail = tail.slice(1);
    }
    [out.normal, out.departure, out.last] = tail;
    return out;
}

function plainRow(values) {
    const [observed, normal, departure, last] = values;
    return { observed, normal, departure, last };
}

function sentence(text) {
    const s = String(text || '').trim();
    if (!s) return '';
    const capped = s.charAt(0).toUpperCase() + s.slice(1);
    return /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

function summaryLine(lines) {
    for (const line of lines) {
        const m = /^\s*\.{2,}\s*THE (.+?) CLIMATE SUMMARY FOR (.+?)\s*\.{2,}\s*$/i.exec(line);
        if (m) return { place: m[1].trim(), period: m[2].trim() };
    }
    return null;
}

function periodDate(text) {
    const m = /^(?:THE MONTH OF\s+)?([A-Z]+)\s+(?:(\d{1,2})\s+)?(\d{4})$/i.exec(String(text || '').trim());
    if (!m) return null;
    const month = MONTHS.find((name) => name.toUpperCase() === m[1].toUpperCase());
    if (!month) return null;
    return { month, day: m[2] ? Number(m[2]) : null, year: m[3], text: m[2] ? `${month} ${Number(m[2])}, ${m[3]}` : `${month} ${m[3]}` };
}

function parseDailyClimate(lines) {
    const data = { temp: {}, precip: {}, snow: {}, heat: {}, cool: {}, normals: {}, sun: [], dayWord: null, normalsDay: null, asOf: null };
    let section = null;
    for (const line of lines) {
        const t = line.trim();
        if (!t) continue;
        const asOf = /^VALID (?:TODAY )?AS OF (\d{3,4} [AP]M) LOCAL TIME/i.exec(t);
        if (asOf) {
            data.asOf = clockTime(asOf[1]);
            continue;
        }
        if (/^TEMPERATURE \(F\)/i.test(t)) section = 'temp';
        else if (/^PRECIPITATION \(IN/i.test(t)) section = 'precip';
        else if (/^SNOWFALL \(IN/i.test(t)) section = 'snow';
        else if (/^DEGREE[ _]DAYS/i.test(t)) section = 'dd';
        else if (section && /^(?:dd|heat|cool)$/.test(section) && /^HEATING$/i.test(t)) section = 'heat';
        else if (section && /^(?:dd|heat|cool)$/.test(section) && /^COOLING$/i.test(t)) section = 'cool';
        else if (/^(?:WIND \(MPH\)|SKY COVER|WEATHER CONDITIONS|RELATIVE HUMIDITY)/i.test(t)) section = 'other';
        else if (/CLIMATE NORMALS FOR (TODAY|TOMORROW)/i.test(t)) {
            section = 'normals';
            data.normalsDay = /TOMORROW/i.test(t) ? 'tomorrow' : 'today';
        } else if (/^SUNRISE AND SUNSET/i.test(t)) section = 'sun';
        else if (section === 'temp' && /^(TODAY|YESTERDAY)$/i.test(t)) data.dayWord = t.toLowerCase();
        else if (section === 'normals') {
            const m = /^(MAXIMUM|MINIMUM) TEMPERATURE \(F\)\s+(.*)$/i.exec(t);
            if (m) {
                const [normal, record, year] = cells(m[2]);
                data.normals[m[1].toUpperCase() === 'MAXIMUM' ? 'high' : 'low'] = { normal, record, year };
            }
        } else if (section === 'sun') {
            const m = /SUNRISE\s+(\d{1,4}\s*[AP]M)(?:\s+[A-Z]{3})?\s+SUNSET\s+(\d{1,4}\s*[AP]M)/i.exec(t);
            if (m) data.sun.push({ rise: clockTime(m[1]), set: clockTime(m[2]) });
        } else if (section && section !== 'other') {
            const row = splitRow(line);
            if (!row) continue;
            const label = row.label.toUpperCase();
            if (section === 'temp' && /^(MAXIMUM|MINIMUM|AVERAGE)$/.test(label)) {
                data.temp[label] = label === 'AVERAGE' ? plainRow(row.values) : recordRow(row.values, true);
            } else if (section === 'precip' || section === 'snow') {
                const key = /^(TODAY|YESTERDAY)$/.test(label) ? 'day' : label;
                if (key === 'day' && !data.dayWord) data.dayWord = label.toLowerCase();
                data[section][key] = key === 'day' ? recordRow(row.values, false) : plainRow(row.values);
            } else if (section === 'heat' || section === 'cool') {
                const key = /^(TODAY|YESTERDAY)$/.test(label) ? 'day' : label;
                data[section][key] = plainRow(row.values);
            }
        }
    }
    return data;
}

function dailyClimateText(summary, data) {
    const date = periodDate(summary.period);
    const day = data.dayWord || 'today';
    const Day = day === 'yesterday' ? "Yesterday's" : "Today's";
    const out = [];
    let lead = `The ${placeName(summary.place)} climate summary for ${date ? date.text : titleWords(summary.period)}`;
    if (data.asOf && day === 'today') lead += `, as of ${data.asOf}`;
    out.push(sentence(lead));

    for (const [key, word] of [['MAXIMUM', 'high'], ['MINIMUM', 'low']]) {
        const row = data.temp[key];
        const observed = row && plainValue(row.observed);
        if (observed == null) continue;
        const time = row.time && clockTime(row.time);
        out.push(sentence(`${Day} ${word} temperature was ${amount(observed, 'degree', 'degrees')}${time ? ` at ${time}` : ''}`));
        if (/R$/.test(row.observed)) out.push(sentence(`This ${word} set a new record`));
        const normal = plainValue(row.normal);
        const record = plainValue(row.record);
        const parts = [];
        if (normal != null) parts.push(`the normal ${word} is ${normal}`);
        if (record != null && record !== 'T') {
            parts.push(`the record ${word} is ${amount(record, 'degree', 'degrees')}${row.year ? `, set in ${row.year}` : ''}`);
        }
        if (parts.length) out.push(sentence(parts.join(', and ')));
    }
    const avg = data.temp.AVERAGE;
    if (avg && plainValue(avg.observed) != null) {
        let s = `The mean temperature was ${amount(avg.observed, 'degree', 'degrees')}`;
        if (isNumber(avg.departure) && plainValue(avg.normal) != null) {
            const dv = Number(plainValue(avg.departure));
            s += dv === 0
                ? `, which is the normal of ${plainValue(avg.normal)}`
                : `, ${absValue(avg.departure)} ${unitWord(absValue(avg.departure), 'degree', 'degrees')} ${dv > 0 ? 'above' : 'below'} the normal of ${plainValue(avg.normal)}`;
        }
        out.push(sentence(s));
    }

    const pday = data.precip.day;
    const month = data.precip['MONTH TO DATE'];
    const year = data.precip['SINCE JAN 1'];
    if (pday && plainValue(pday.observed) != null) {
        const v = plainValue(pday.observed);
        let s = Number(v) === 0 ? `No precipitation fell ${day}`
            : v === 'T' ? `A trace of precipitation fell ${day}`
                : `${amount(v, 'inch', 'inches')} of precipitation fell ${day}`;
        if (month && plainValue(month.observed) != null) {
            const mv = plainValue(month.observed);
            s += Number(v) === 0 || v === 'T'
                ? `, which leaves the monthly total at ${mv === 'T' ? 'a trace' : amount(mv, 'inch', 'inches')}`
                : `, which brings the monthly total to ${amount(mv, 'inch', 'inches')}`;
        }
        out.push(sentence(s));
        if (month && isNumber(month.departure) && plainValue(month.normal) != null && plainValue(month.normal) !== 'T') {
            const dv = Number(plainValue(month.departure));
            const forMonth = date ? ` for ${date.month}` : '';
            out.push(sentence(dv === 0
                ? `This is the normal amount${forMonth}`
                : `This is ${amount(absValue(month.departure), 'inch', 'inches')} ${dv > 0 ? 'above' : 'below'} the normal amount of ${amount(month.normal, 'inch', 'inches')}${forMonth}`));
        }
    }
    if (year && plainValue(year.observed) != null) {
        const dep = departurePhrase(year.departure, 'inch', 'inches');
        out.push(sentence(`The total precipitation for the year stands at ${amount(year.observed, 'inch', 'inches')}${dep ? `, ${dep}` : ''}`));
    }

    const sday = data.snow.day;
    const smonth = data.snow['MONTH TO DATE'];
    const snowy = (row) => row && plainValue(row.observed) != null && (plainValue(row.observed) === 'T' || Number(plainValue(row.observed)) > 0);
    if (snowy(sday)) {
        const v = plainValue(sday.observed);
        out.push(sentence(v === 'T' ? `A trace of snow fell ${day}` : `${amount(v, 'inch', 'inches')} of snow fell ${day}`));
    }
    if (snowy(smonth)) {
        const mv = plainValue(smonth.observed);
        out.push(sentence(`The total snowfall for the month stands at ${mv === 'T' ? 'a trace' : amount(mv, 'inch', 'inches')}`));
    }
    const depth = data.snow['SNOW DEPTH'];
    if (depth && isNumber(depth.observed) && Number(plainValue(depth.observed)) > 0) {
        out.push(sentence(`The snow depth is ${amount(depth.observed, 'inch', 'inches')}`));
    }

    for (const [key, word] of [['heat', 'heating'], ['cool', 'cooling']]) {
        const dd = data[key].day;
        if (!dd || !isNumber(dd.observed)) continue;
        const v = Number(plainValue(dd.observed));
        let s = v === 0 ? `There were no ${word} degree days ${day}`
            : `There ${v === 1 ? 'was 1' : `were ${v}`} ${word} degree ${v === 1 ? 'day' : 'days'} ${day}`;
        const total = data[key]['MONTH TO DATE'];
        if (total && isNumber(total.observed) && Number(plainValue(total.observed)) > 0) {
            s += `, ${v === 0 ? 'which leaves the monthly total at' : 'which brings the monthly total to'} ${plainValue(total.observed)}`;
        }
        out.push(sentence(s));
    }

    const when = data.normalsDay || (day === 'yesterday' ? 'today' : 'tomorrow');
    const nh = data.normals.high;
    const nl = data.normals.low;
    if (nh && plainValue(nh.normal) != null) {
        out.push(sentence(`The normal high temperature for ${when} is ${amount(nh.normal, 'degree', 'degrees')}${nl && plainValue(nl.normal) != null ? `, and the normal low is ${plainValue(nl.normal)}` : ''}`));
    }
    const recordPart = (row, word) => (row && plainValue(row.record) != null
        ? `the record ${word} is ${plainValue(row.record)}${row.year && YEAR.test(row.year) ? `, set in ${row.year}` : ''}` : null);
    const records = [recordPart(nh, 'high'), recordPart(nl, 'low')].filter(Boolean);
    if (records.length) out.push(sentence(`For ${when}, ${records.join(', and ')}`));

    const sun = data.sun[when === 'today' ? 0 : 1] || null;
    if (sun && sun.rise && sun.set) out.push(sentence(`Sunrise ${when} is at ${sun.rise}, and sunset is at ${sun.set}`));
    return out.join(' ');
}

function parseMonthlyClimate(lines) {
    const data = {};
    let section = null;
    let pendingGreatest = false;
    for (const line of lines) {
        const t = line.trim();
        if (!t) continue;
        if (/^TEMPERATURE \(F\)/i.test(t)) section = 'temp';
        else if (/^PRECIPITATION \(IN/i.test(t)) section = 'precip';
        else if (/^SNOWFALL \(IN/i.test(t)) section = 'snow';
        else if (/^DEGREE[ _]DAYS/i.test(t)) section = 'dd';
        else if (/^(?:WIND \(MPH\)|SKY COVER|WEATHER CONDITIONS|AVERAGE RH)/i.test(t)) section = 'other';
        else if (/^GREATEST$/i.test(t)) pendingGreatest = true;
        else if ((section === 'precip' || section === 'snow') && pendingGreatest && /^24 HR\.? TOTAL\s/i.test(t)) {
            const v = cells(t.replace(/^24 HR\.? TOTAL\s+/i, ''));
            data[`${section}Greatest`] = { observed: v[0], dates: v.slice(1).filter((x) => /^\d{1,2}\/\d{1,2}$/.test(x)) };
            pendingGreatest = false;
        } else if (section && section !== 'other') {
            const row = splitRow(line);
            if (!row) continue;
            const label = row.label.toUpperCase();
            const v = row.values;
            if (section === 'temp') {
                if (/^(HIGHEST|LOWEST)$/.test(label)) {
                    data[label] = { observed: v[0], dates: v.slice(1).filter((x) => /^\d{1,2}\/\d{1,2}$/.test(x)).slice(0, 1), normal: v.find((x, i) => i > 1 && isNumber(x)) };
                } else if (/^(AVG\. MAXIMUM|AVG MAXIMUM|AVG\. MINIMUM|AVG MINIMUM|MEAN)$/.test(label)) {
                    data[label.replace('.', '')] = plainRow(v);
                }
            } else if ((section === 'precip' || section === 'snow') && /^TOTALS?$/.test(label)) {
                data[`${section}Total`] = plainRow(v);
            } else if (section === 'dd' && /^(HEATING|COOLING) TOTAL$/.test(label)) {
                data[label] = plainRow(v);
            }
        }
    }
    return data;
}

function monthlyClimateText(summary, data) {
    const date = periodDate(summary.period);
    const out = [sentence(`The ${placeName(summary.place)} climate summary for the month of ${date ? date.text : titleWords(summary.period.replace(/^THE MONTH OF\s+/i, ''))}`)];
    const mean = data.MEAN;
    if (mean && plainValue(mean.observed) != null) {
        const dep = departurePhrase(mean.departure, 'degree', 'degrees');
        out.push(sentence(`The average temperature was ${amount(mean.observed, 'degree', 'degrees')}${dep ? `, ${dep}` : ''}`));
    }
    const hi = data['AVG MAXIMUM'];
    const lo = data['AVG MINIMUM'];
    if (hi && lo && plainValue(hi.observed) != null && plainValue(lo.observed) != null) {
        out.push(sentence(`The average high temperature was ${plainValue(hi.observed)}, and the average low temperature was ${plainValue(lo.observed)}`));
    }
    for (const [key, word] of [['HIGHEST', 'highest'], ['LOWEST', 'lowest']]) {
        const row = data[key];
        if (!row || plainValue(row.observed) == null) continue;
        const on = dayOfMonth(row.dates[0]);
        out.push(sentence(`The ${word} temperature was ${plainValue(row.observed)}${on ? ` on ${on}` : ''}`));
    }
    const span = (dates) => {
        const days = [...new Set(dates.map(dayOfMonth).filter(Boolean))];
        if (!days.length) return '';
        return days.length === 1 ? ` on ${days[0]}` : ` from ${days[0]} to ${days[days.length - 1]}`;
    };
    for (const [key, word] of [['precip', 'precipitation'], ['snow', 'snowfall']]) {
        const total = data[`${key}Total`];
        if (total && plainValue(total.observed) != null) {
            const v = plainValue(total.observed);
            if (key === 'snow' && Number(v) === 0) continue;
            const dep = departurePhrase(total.departure, 'inch', 'inches');
            out.push(sentence(`The total ${word} for the month was ${v === 'T' ? 'a trace' : amount(v, 'inch', 'inches')}${dep ? `, ${dep}` : ''}`));
        }
        const greatest = data[`${key}Greatest`];
        if (greatest && isNumber(greatest.observed) && Number(plainValue(greatest.observed)) > 0) {
            out.push(sentence(`The greatest 24 hour ${word} was ${amount(greatest.observed, 'inch', 'inches')}${span(greatest.dates)}`));
        }
    }
    for (const [key, word] of [['HEATING TOTAL', 'heating'], ['COOLING TOTAL', 'cooling']]) {
        const row = data[key];
        if (!row || !isNumber(row.observed)) continue;
        const v = Number(plainValue(row.observed));
        const dep = departurePhrase(row.departure, '', '');
        out.push(sentence(`There ${v === 0 ? 'were no' : v === 1 ? 'was 1' : `were ${v}`} ${word} degree ${v === 1 ? 'day' : 'days'}${dep ? `, ${dep}` : ''}`));
    }
    return out.join(' ');
}

export function readClimateReport(raw) {
    const lines = lineList(raw);
    const summary = summaryLine(lines);
    if (!summary || !lines.some((l) => /^\s*(?:WEATHER ITEM|WEATHER\s+OBSERVED)\b/i.test(l))) return null;
    if (/^THE MONTH OF\b/i.test(summary.period)) {
        const text = monthlyClimateText(summary, parseMonthlyClimate(lines));
        return text.split('. ').length > 1 ? text : null;
    }
    const text = dailyClimateText(summary, parseDailyClimate(lines));
    return text.split('. ').length > 1 ? text : null;
}

function shefColumns(bLine) {
    const tokens = String(bLine || '').trim().split(/\s+/);
    const from = tokens.findIndex((t, i) => i >= 2 && (/\//.test(t) || /^D[HTYJN]\d/i.test(t)));
    const codes = from < 0 ? [] : tokens.slice(from).join('/').split('/').filter(Boolean);
    return codes.filter((c) => !/^D[A-Z]/.test(c)).map((c) => {
        const code = c.toUpperCase();
        if (/^TX/.test(code) || /^TA.{3}X/.test(code)) return 'high';
        if (/^TN/.test(code) || /^TA.{3}N/.test(code)) return 'low';
        if (/^PP/.test(code)) return 'precip';
        if (/^SF/.test(code)) return 'snow';
        if (/^SD/.test(code)) return 'depth';
        return code;
    });
}

export function readRegionalTemperatures(raw) {
    const lines = lineList(raw);
    if (!lines.some((l) => /^\s*REGIONAL (?:MAX(?:IMUM)?\/MIN(?:IMUM)? )?TEMPERATURE/i.test(l))) return null;
    const stations = [];
    for (let i = 0; i < lines.length; i++) {
        if (!/^\.B\s/i.test(lines[i].trim())) continue;
        const columns = shefColumns(lines[i]);
        if (!columns.includes('high') && !columns.includes('low')) continue;
        for (i++; i < lines.length && !/^\.END\b/i.test(lines[i].trim()); i++) {
            const m = /^\s*([A-Z0-9]{3,8})\s*:(.*?):(.*)$/.exec(lines[i]);
            if (!m) continue;
            const name = m[2].trim().replace(/\s+-?\d+$/, '').trim();
            const values = m[3].split('/').map((v) => v.trim());
            const row = {};
            columns.forEach((col, at) => {
                row[col] = values[at];
            });
            stations.push({ name, ...row });
        }
    }
    const said = [];
    for (const s of stations) {
        const high = plainValue(s.high);
        const low = plainValue(s.low);
        const precip = s.precip ? plainValue(s.precip) : null;
        const snow = s.snow ? plainValue(s.snow) : null;
        if (high == null && low == null) continue;
        const temps = [high != null ? `the high was ${high}` : null, low != null ? `the low was ${low}` : null].filter(Boolean);
        const extras = [];
        if (precip != null && precip !== '') {
            extras.push(precip === 'T' ? 'a trace of precipitation' : Number(precip) === 0 ? 'no precipitation' : `${amount(precip, 'inch', 'inches')} of precipitation`);
        }
        if (snow != null && snow !== '' && (snow === 'T' || Number(snow) > 0)) {
            extras.push(snow === 'T' ? 'a trace of snow' : `${amount(snow, 'inch', 'inches')} of new snow`);
        }
        said.push(sentence(`At ${titleWords(s.name)}, ${temps.join(' and ')}${extras.length ? `, with ${joinList(extras)}` : ''}`));
    }
    if (!said.length) return null;
    return [sentence('Here are the high and low temperatures and precipitation from around the region'), ...said].join(' ');
}

const SKY_WORDS = {
    CLEAR: 'clear', SUNNY: 'sunny', MOSUNNY: 'mostly sunny', PTSUNNY: 'partly sunny', FAIR: 'fair', MOCLEAR: 'mostly clear',
    PTCLDY: 'partly cloudy', MOCLDY: 'mostly cloudy', CLOUDY: 'cloudy', OVCST: 'overcast',
};
const WX_WORDS = {
    TSTM: 'thunderstorm', TSTMS: 'thunderstorms', LGT: 'light', HVY: 'heavy', FRZ: 'freezing', DRZL: 'drizzle', BLWG: 'blowing',
    BLSN: 'blowing snow', SHWR: 'showers', SHWRS: 'showers', RN: 'rain', SN: 'snow', FLRY: 'flurries', FLRYS: 'flurries',
    WNDY: 'windy', MIX: 'mix', T: 'thunderstorm',
};
const WIND_DIRS = {
    N: 'north', NNE: 'north-northeast', NE: 'northeast', ENE: 'east-northeast', E: 'east', ESE: 'east-southeast',
    SE: 'southeast', SSE: 'south-southeast', S: 'south', SSW: 'south-southwest', SW: 'southwest', WSW: 'west-southwest',
    W: 'west', WNW: 'west-northwest', NW: 'northwest', NNW: 'north-northwest', VRB: 'variable',
};

function weatherWords(code) {
    return code.split(/\s+/).map((w) => WX_WORDS[w] || w.toLowerCase()).join(' ');
}

function joinList(items) {
    if (items.length < 2) return items.join('');
    if (items.length === 2) return `${items[0]} and ${items[1]}`;
    return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function headerClock(lines) {
    for (const line of lines) {
        const m = /^\s*(\d{1,4})\s+([AP]M)\s+[A-Z]{2,4}\s+[A-Z]{3}\s+[A-Z]{3}\s+\d{1,2}\s+\d{4}\s*$/i.exec(line);
        if (m) return clockTime(`${m[1]} ${m[2]}`);
    }
    return null;
}

export function windPhrase(code) {
    const c = String(code || '').toUpperCase();
    if (c === 'CALM') return 'calm';
    const m = /^([NSEW]{1,3}|VRB)(\d{1,3})(?:G(\d{1,3}))?$/.exec(c);
    if (!m || !WIND_DIRS[m[1]]) return null;
    return `${WIND_DIRS[m[1]]} at ${m[2]} miles an hour${m[3] ? `, gusting to ${m[3]}` : ''}`;
}

export function readWeatherRoundup(raw) {
    const lines = lineList(raw);
    const rows = [];
    let skyAt = -1;
    for (const line of lines) {
        const header = /^(\s*(?:CITY|STATION|LOCATION)\s+)SKY\/WX\s+TMP\b/i.exec(line);
        if (header) {
            skyAt = header[1].length;
            continue;
        }
        if (skyAt < 0) continue;
        if (!line.trim() || line.trim() === '$$' || /^\s*\.\.\./.test(line)) {
            if (line.trim() === '$$' || /^\s*\.\.\./.test(line)) skyAt = -1;
            continue;
        }
        const city = line.slice(0, skyAt).trim();
        const rest = line.slice(skyAt).trim();
        if (!city) continue;
        const m = /^(.*?)\s+(-?\d{1,3}|MM?)\s+(-?\d{1,3}|MM?)\s+(\d{1,3}|MM?)\s+(\S+)(?:\s+(\d{2}\.\d{2}[RFS]?|MM?))?(?:\s+(.*))?$/.exec(rest);
        rows.push(m
            ? { city, sky: m[1].trim(), temp: plainValue(m[2]), dew: plainValue(m[3]), rh: plainValue(m[4]), wind: m[5], remarks: m[7] || '' }
            : { city, sky: rest, temp: null });
    }
    if (!rows.length) return null;
    const groups = new Map();
    const unavailable = [];
    for (const row of rows) {
        const place = titleWords(row.city);
        if (/^(?:NOT AVBL|N\/A|MISG|MISSING|NA)$/i.test(row.sky) || !row.sky && row.temp == null) {
            unavailable.push(place);
            continue;
        }
        const sky = row.sky.toUpperCase();
        const key = SKY_WORDS[sky] ? `sky:${SKY_WORDS[sky]}` : `wx:${weatherWords(sky)}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({ place, temp: row.temp });
    }
    const out = [];
    const when = headerClock(lines);
    out.push(sentence(`${when ? `At ${when}, here` : 'Here'} are the latest weather reports from around the region`));
    for (const [key, members] of groups) {
        const [kind, words] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
        const withTemp = members.filter((m) => m.temp != null);
        const without = members.filter((m) => m.temp == null).map((m) => m.place);
        const lead = kind === 'sky' ? `it was ${words}` : `${/^thunderstorm$/.test(words) ? 'a thunderstorm' : words} was reported`;
        if (withTemp.length === 1 && !without.length) {
            out.push(sentence(`At ${withTemp[0].place}, ${lead}, with a temperature of ${withTemp[0].temp}`));
            continue;
        }
        if (withTemp.length) {
            out.push(sentence(`${lead}, with a temperature of ${joinList(withTemp.map((m) => `${m.temp} at ${m.place}`))}`));
        }
        if (without.length) out.push(sentence(`${lead} at ${joinList(without)}`));
    }
    if (unavailable.length) {
        out.push(sentence(unavailable.length === 1
            ? `The report from ${unavailable[0]} was not available`
            : `The reports from ${joinList(unavailable)} were not available`));
    }
    return out.length > 1 ? out.join(' ') : null;
}

function stageName(text) {
    return titleWords(text.replace(/\(/g, ' (').replace(/\s+/g, ' ').trim())
        .replace(/\bLdg\b/g, 'Landing').replace(/\bDam\b/g, 'Dam');
}

export function readRiverLevels(raw) {
    const lines = lineList(raw);
    const headerAt = lines.findIndex((l) => /\bFLOOD\b/i.test(l) && /\bCURRENT\b/i.test(l)
        || /\bSTAGE\b.*\bSTAGE\b/i.test(l) || /^\s*(?:RIVER|STATION)\b.*\bSTAGE\b/i.test(l));
    if (headerAt < 0) return null;
    const out = [];
    let river = null;
    let reservoir = false;
    for (const line of lines.slice(headerAt + 1)) {
        const t = line.trim();
        if (!t || t === '$$') {
            if (t === '$$') break;
            continue;
        }
        if (/\bPOOL\b|\bRESERVOIR\b|\bELEVATION\b/i.test(t) && !/\d+\.\d/.test(t)) {
            reservoir = true;
            river = null;
            continue;
        }
        if (/\bFLOOD\b|\bSTAGE\b|^\s*FULL\b/i.test(t) && !/\d+\.\d/.test(t)) continue;
        const at = /^([A-Z][A-Z .'-]*?)\s+AT\s*$/i.exec(t);
        if (at) {
            river = titleWords(at[1]);
            continue;
        }
        if (/^[A-Z][A-Z .'-]*\s+BASIN$/i.test(t)) continue;
        const m = /^(.+?(?:\s{2}|\)\s))\s*(\d+(?:\.\d+)?|M)\s+(\d+(?:\.\d+)?|M)(?:\s+[A-Z]{3}\s+\d{1,2}\s*[AP]M)?(?:\s+(-?\d+(?:\.\d+)?|M))?\s*$/i.exec(line.trim());
        if (!m) continue;
        const name = stageName(m[1]);
        const limit = plainValue(m[2]);
        const level = plainValue(m[3]);
        if (level == null) continue;
        if (reservoir) {
            const lake = /\bLake\b/.test(name) ? name : `${name} Lake`;
            out.push(sentence(`The level of ${lake} was ${amount(level, 'foot', 'feet')}${limit != null ? `, full pool is ${limit}` : ''}`));
        } else {
            const where = river ? `The ${river} River at ${name}` : `The river at ${name}`;
            out.push(sentence(`${where} was ${amount(level, 'foot', 'feet')}${limit != null ? `, flood stage is ${limit}` : ''}`));
        }
    }
    if (!out.length) return null;
    return [sentence('Here are the river and lake levels for today'), ...out].join(' ');
}

export function readTableProduct(raw) {
    for (const reader of [readClimateReport, readRegionalTemperatures, readWeatherRoundup, readRiverLevels]) {
        const text = reader(raw);
        if (text) return text;
    }
    return null;
}
