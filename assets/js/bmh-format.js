const MARKUP_RE = /<[^<>]+>/g;
const NEWLINE_RE = /[\r\n|]/g;
const SENTENCE_RE = /[^.!?\s][^.!?]*(?:[.!?](?!['"]?\s|$)[^.!?]*)*[.!?]?['"]?(?=\s|$)/g;
const WHITESPACE_RE = /\s+/g;
const SPACE_BEFORE_PUNCT_RE = /\s+(?=[,.;:!?])/g;
const BULLET_RE = /^[ \t]*(?:[*•◦▪‣⁃]|-(?!\d))[ \t]*/gm;

function capitalizeRun(text, capitalizeNext) {
    let out = '';
    let next = capitalizeNext;
    for (const ch of text.toLowerCase()) {
        if (/\s/.test(ch)) {
            next = true;
            out += ch;
        } else if (next) {
            const upper = ch.toUpperCase();
            out += [...upper].length === 1 ? upper : ch;
            next = false;
        } else {
            out += ch;
        }
    }
    return out;
}

export function capitalizeFully(text) {
    const value = String(text ?? '');
    let out = '';
    let pos = 0;
    let next = true;
    for (const match of value.matchAll(MARKUP_RE)) {
        out += capitalizeRun(value.slice(pos, match.index), next);
        out += match[0];
        next = true;
        pos = match.index + match[0].length;
    }
    return out + capitalizeRun(value.slice(pos), next);
}

export function removeBullets(text) {
    return String(text ?? '').replace(BULLET_RE, '');
}

function markupSpans(text) {
    const spans = [];
    let pos = 0;
    for (const match of text.matchAll(MARKUP_RE)) {
        if (match.index > pos) spans.push({ start: pos, end: match.index, bound: false });
        spans.push({ start: match.index, end: match.index + match[0].length, bound: true });
        pos = match.index + match[0].length;
    }
    if (pos < text.length) spans.push({ start: pos, end: text.length, bound: false });
    return spans;
}

export function sentenceRanges(text, spans) {
    const ranges = [...text.matchAll(SENTENCE_RE)].map((m) => [m.index, m.index + m[0].length]);
    for (const span of spans) {
        if (!span.bound) continue;
        const hits = ranges.filter((r) => r[0] < span.end && span.start < r[1]);
        if (hits.length) {
            const first = hits[0];
            const last = hits[hits.length - 1];
            first[0] = Math.min(first[0], span.start);
            first[1] = Math.max(last[1], span.end);
            for (const r of hits.slice(1)) ranges.splice(ranges.indexOf(r), 1);
            continue;
        }
        const following = ranges.find((r) => r[0] >= span.end);
        if (following) following[0] = span.start;
        else if (ranges.length) ranges[ranges.length - 1][1] = span.end;
        else ranges.push([span.start, span.end]);
    }
    return ranges;
}

export function bmhSentences(text) {
    const clean = String(text ?? '').replace(NEWLINE_RE, ' ').trim();
    const spans = markupSpans(clean);
    const sentences = [];
    for (const [start, end] of sentenceRanges(clean, spans)) {
        let joined = '';
        for (const span of spans) {
            if (span.end <= start || span.start >= end) continue;
            joined += span.bound
                ? clean.slice(span.start, span.end)
                : clean.slice(Math.max(start, span.start), Math.min(end, span.end));
        }
        const sentence = joined.replace(WHITESPACE_RE, ' ').replace(SPACE_BEFORE_PUNCT_RE, '').trim();
        if (sentence) sentences.push(sentence);
    }
    return sentences;
}

export function bmhTransform(text) {
    return bmhSentences(capitalizeFully(String(text ?? '').trim())).join(' ');
}

const ZONE = '[HPMCEA][DS]T';

function spellDigits(digits) {
    return digits.split('').join(' ');
}

export function nwrwavesPostProcess(input) {
    let text = String(input ?? '').replace(/\r\n?/g, '\n');
    text = text.replace(/\.NOW\.\.\.\n?/g, '');
    if (text.startsWith('...')) text = '\n' + text.slice(3);
    text = text.replace(/\n[ \t]*\.\.\./g, '\n').replace(/\n[ \t]*\./g, '\n');
    text = text.replace(/\.\.\.\./g, ', ').replace(/\.\.\./g, ', ').replace(/\.\./g, '. ');
    text = text.replace(/ +/g, ' ');
    text = text.replace(new RegExp(`(${ZONE}) ?\\(`, 'g'), '$1, OR ').replace(/T\)/g, 'T');
    text = text.replace(new RegExp(`(${ZONE}) ?/ ?(?=[0-9])`, 'g'), '$1, OR ');
    text = text.replace(new RegExp(`(${ZONE}) ?/`, 'g'), '$1');
    text = text.replace(/[()]/g, '');
    text = text.replace(new RegExp(`(\\* *UNTIL [0-9]+(?::[0-9]{2})? [AP]M ${ZONE})[ \\t]*\\n`, 'gi'), '$1.\n');
    text = removeBullets(text).replace(/\*/g, '');
    text = text.replace(/\bI-([0-9]+)/g, 'INTERSTATE $1');
    text = text.replace(/\b(?:(1)-)?([0-9]{3})-([0-9]{3})-([0-9]{4})\b/g, (m, one, a, b, c) => [one, a, b, c].filter(Boolean).map(spellDigits).join(', '));
    text = text.replace(/(?<![0-9-])\b([0-9]+)-([0-9]+)\b(?!-[0-9])/g, '$1 to $2');
    text = text.replace(/\b(1[0-2]|[1-9])([0-5][0-9]) *([AP]M)\b/gi, '$1:$2 $3');
    text = text.replace(/\n/g, ' ').replace(/ +/g, ' ');
    text = text.replace(/ \//g, ' ,OR ');
    text = text.replace(/, ,/g, ', ').replace(/ +,/g, ',').replace(/,,/g, ', ').replace(/,\./g, ', ').replace(/\.,/g, '. ');
    text = text.replace(/ +/g, ' ').trim().replace(/,$/, '.');
    return text;
}

export function formatTtsReady(text) {
    return bmhTransform(nwrwavesPostProcess(text));
}

export class BmhParseError extends Error {
    constructor(message, index) {
        super(message);
        this.name = 'BmhParseError';
        this.index = index;
    }
}

const ESC = '\u001b';
const BMH_LOOSE_START_RE = /^\s*a(?=[A-Z]_[A-Z]{3})/;
const BMH_LOOSE_END_RE = /\n[ \t]*b[ \t]*\n?\s*$/;

export function isBmhMessage(text) {
    const value = String(text ?? '');
    return value.includes(ESC + 'a') || BMH_LOOSE_START_RE.test(value);
}

function bmhStart(text) {
    const at = text.indexOf(ESC + 'a');
    if (at !== -1) return at + 2;
    const loose = BMH_LOOSE_START_RE.exec(text);
    if (loose) return loose[0].length;
    throw new BmhParseError('No Start Message Indicator.', 0);
}

function readSticky(re, text, index) {
    re.lastIndex = index;
    return re.exec(text);
}

function bmhDate(digits) {
    const [yy, mm, dd, hh, mi] = digits.match(/../g).map(Number);
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || hh > 23 || mi > 59) return null;
    return new Date(Date.UTC(2000 + yy, mm - 1, dd, hh, mi));
}

export function expandBmhUgcs(ugcString) {
    const parts = String(ugcString ?? '').split('-');
    if (parts.length === 1) return parts[0] ? [parts[0]] : [];
    const out = [];
    let lastSsf = null;
    for (const part of parts) {
        if (part.includes('>')) {
            const pair = part.split('>');
            if (pair.length !== 2) throw new BmhParseError(`UGC consecutive sequence: ${part} was not in the expected [SSF]NNN>NNN format.`);
            let [first, last] = pair;
            if (lastSsf === null && first.length !== 6) throw new BmhParseError(`First ugc: ${part} was not in the expected SSFNNN format.`);
            if (first.length === 6) {
                lastSsf = first.slice(0, 3);
                first = first.slice(3);
            }
            if (!/^[0-9]{3}$/.test(first) || !/^[0-9]{3}$/.test(last)) throw new BmhParseError(`UGC consecutive sequence: ${part} contains invalid numeric reference.`);
            const from = Number(first);
            const to = Number(last);
            if (from > to) throw new BmhParseError(`UGC consecutive sequence: ${part} start is before end.`);
            for (let n = from; n <= to; n++) out.push(lastSsf + String(n).padStart(3, '0'));
        } else if (part.length === 6) {
            lastSsf = part.slice(0, 3);
            out.push(part);
        } else if (lastSsf !== null && part.length === 3) {
            out.push(lastSsf + part);
        } else {
            throw new BmhParseError(lastSsf === null ? `First ugc: ${part} was not in the expected SSFNNN format.` : `UGC component: ${part} was not in the expected NNN format.`);
        }
    }
    return out;
}

export function parseBmhMessage(input) {
    const text = String(input ?? '');
    let index = bmhStart(text);
    const message = {};

    const format = readSticky(/([A-Z])_([A-Z]{3})/y, text, index);
    if (!format) throw new BmhParseError('Invalid Message Format.', index);
    if (format[1] !== 'T') throw new BmhParseError('Unhandled format:' + format[1], index);
    if (format[2] !== 'ENG' && format[2] !== 'SPA') throw new BmhParseError('Unhandled language:' + format[2], index + 2);
    message.language = format[2] === 'ENG' ? 'english' : 'spanish';
    index += format[0].length;

    const afos = readSticky(/(?:[A-Z0-9]{3}| {3})[A-Z0-9]{5}[A-Z0-9 ]/y, text, index);
    if (!afos) throw new BmhParseError('Invalid Afosid.', index);
    message.afosId = afos[0].trim();
    index += afos[0].length;

    for (const [key, label] of [['created', 'Creation'], ['effective', 'Effective']]) {
        const date = readSticky(/[0-9]{10}/y, text, index);
        const parsed = date && bmhDate(date[0]);
        if (!parsed) throw new BmhParseError(`Invalid ${label} Date.`, index);
        message[key] = parsed;
        index += 10;
    }

    const periodicity = readSticky(/[0-9]{8}| {8}/y, text, index);
    if (!periodicity) throw new BmhParseError('Invalid Periodicity.', index);
    message.periodicity = periodicity[0].trim() ? periodicity[0] : null;
    index += 8;

    const mrd = readSticky(/[0-9]{3}(?:R(?:[0-9]{3}){1,20})?(?:F(?:[0-9]{3}){1,10})?/y, text, index);
    message.mrd = null;
    if (mrd) {
        if (mrd[0].includes('F')) throw new BmhParseError('MRD Follows is no longer supported; discovered in mrd: ' + mrd[0], index);
        message.mrd = mrd[0];
        index += mrd[0].length;
    }

    const flag = (allowed, label) => {
        const ch = text.charAt(index);
        if (!(ch in allowed)) throw new BmhParseError(`Unrecognized ${label} Character: ${ch}`, index);
        index += 1;
        return allowed[ch];
    };
    message.active = flag({ A: true, C: true, X: true, I: false }, 'Active/Inactive');
    index += 1;
    message.confirm = flag({ C: true, ' ': false }, 'Confirmation');
    message.interrupt = flag({ I: true, ' ': false }, 'Interrupt Flag');
    const tone = flag({ A: 'alert', ' ': 'same', N: 'none' }, 'Alert Tone');
    message.alertTone = tone === 'alert';
    message.sameTone = tone !== 'none';
    if (message.sameTone && message.afosId.length < 7) {
        throw new BmhParseError('Invalid message type. Message type length must be >= 7 characters.', index - 1);
    }

    const vertices = [];
    for (;;) {
        const lat = readSticky(/-?[0-9]{3,5} ?/y, text, index);
        if (!lat) break;
        index += lat[0].length;
        const lon = readSticky(/-?[0-9]{3,5} ?/y, text, index);
        if (lon) index += lon[0].length;
        vertices.push([lat[0].trim(), lon ? lon[0].trim() : null]);
    }
    message.polygon = vertices;

    const ugc = readSticky(/([^c]*)c/y, text, index);
    if (!ugc) throw new BmhParseError('Invalid Listening Area Codes.', index);
    message.areaCodes = expandBmhUgcs(ugc[1]);
    index += ugc[0].length;

    const expires = readSticky(/[0-9]{10}/y, text, index);
    if (!expires) throw new BmhParseError('Invalid Expiration Date.', index);
    if (expires[0] === '9999999999') {
        message.expires = null;
    } else {
        message.expires = bmhDate(expires[0]);
        if (!message.expires) throw new BmhParseError('Invalid Expiration Date.', index);
    }
    index += 10;

    const rest = text.slice(index);
    let end = rest.lastIndexOf(ESC + 'b');
    if (end === -1) {
        const loose = BMH_LOOSE_END_RE.exec(rest);
        if (!loose) throw new BmhParseError('No End Message indicator', index);
        end = loose.index;
    }
    message.content = rest.slice(0, end).trim();
    return message;
}
