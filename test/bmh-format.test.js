import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
    BmhParseError, bmhSentences, bmhTransform, capitalizeFully, expandBmhUgcs, formatTtsReady, isBmhMessage,
    nwrwavesPostProcess, parseBmhMessage, removeBullets, sentenceRanges,
} from '../assets/js/bmh-format.js';

const oracle = JSON.parse(readFileSync(new URL('./fixtures/bmh-transform.json', import.meta.url), 'utf8'));

describe('bmhTransform matches the reference Python BMH MessageTransformer', () => {
    it.each(oracle.map((c) => [c.input, c.output]))('%j', (input, output) => {
        expect(bmhTransform(input)).toBe(output);
    });
});

describe('capitalizeFully', () => {
    it('lowercases, then capitalizes after whitespace only', () => {
        expect(capitalizeFully('TORNADO WARNING...FOR o\'HARE')).toBe('Tornado Warning...for O\'hare');
    });

    it('leaves engine markup untouched and treats it as a word break', () => {
        expect(capitalizeFully('A<vtml_pause time="5"/>BC <X Y="Z">DEF</X>')).toBe('A<vtml_pause time="5"/>Bc <X Y="Z">Def</X>');
    });

    it('keeps a character whose uppercase form is longer', () => {
        expect(capitalizeFully('ß straße')).toBe('ß Straße');
    });

    it('handles empty input', () => {
        expect(capitalizeFully(undefined)).toBe('');
    });
});

describe('removeBullets', () => {
    it('drops leading star, dash and dot bullets on every line', () => {
        expect(removeBullets('* WHAT...Tornado\n  - nested\n• dot\nkeep - this')).toBe('WHAT...Tornado\nnested\ndot\nkeep - this');
    });

    it('keeps a leading negative number', () => {
        expect(removeBullets('-5 degrees')).toBe('-5 degrees');
    });

    it('handles empty input', () => {
        expect(removeBullets(null)).toBe('');
    });
});

describe('sentenceRanges', () => {
    const bound = (start, end) => ({ start, end, bound: true });

    it('joins bound text outside every sentence to the next sentence, else the last one', () => {
        expect(sentenceRanges('... Two.', [bound(0, 3)])).toEqual([[0, 8]]);
        expect(sentenceRanges('One. ...', [bound(5, 8)])).toEqual([[0, 8]]);
        expect(sentenceRanges('...', [bound(0, 3)])).toEqual([[0, 3]]);
    });

    it('merges every sentence a bound span touches', () => {
        expect(sentenceRanges('One. Two. Three.', [bound(2, 7)])).toEqual([[0, 9], [10, 16]]);
    });
});

describe('bmhSentences', () => {
    it('splits on sentence ends and drops punctuation-only text', () => {
        expect(bmhSentences('One. Two!\nThree?')).toEqual(['One.', 'Two!', 'Three?']);
        expect(bmhSentences('... !!')).toEqual([]);
        expect(bmhSentences(undefined)).toEqual([]);
    });
});

describe('formatTtsReady', () => {
    it('runs the NWRWAVES clean-up, then the BMH rules', () => {
        expect(formatTtsReady('* WHAT...TORNADO.\n* WHERE...COOK COUNTY.')).toBe('What, Tornado. Where, Cook County.');
        expect(formatTtsReady('...TORNADO WARNING REMAINS IN EFFECT UNTIL 530 PM CDT FOR NORTHWESTERN COOK COUNTY...'))
            .toBe('Tornado Warning Remains In Effect Until 5:30 Pm Cdt For Northwestern Cook County.');
    });

    it('is stable when run twice', () => {
        const once = formatTtsReady(oracle[0].input);
        expect(formatTtsReady(once)).toBe(once);
    });
});

describe('nwrwavesPostProcess', () => {
    it('turns ellipses into commas and a double period into a sentence end', () => {
        expect(nwrwavesPostProcess('STORMS...SOME SEVERE....ARE LIKELY..TONIGHT')).toBe('STORMS, SOME SEVERE, ARE LIKELY. TONIGHT');
    });

    it('drops leading dots, .NOW... and line breaks', () => {
        expect(nwrwavesPostProcess('...HEADLINE...\n.NOW...\n.TONIGHT...CLEAR.\n  ...MORE')).toBe('HEADLINE, TONIGHT, CLEAR. MORE');
    });

    it('reads a second time zone with "or" and drops parentheses', () => {
        expect(nwrwavesPostProcess('UNTIL 1000 PM CDT (1100 PM EDT) TONIGHT')).toBe('UNTIL 10:00 PM CDT, OR 11:00 PM EDT TONIGHT');
        expect(nwrwavesPostProcess('UNTIL 1000 PM CDT/1100 PM EDT/ TONIGHT')).toBe('UNTIL 10:00 PM CDT, OR 11:00 PM EDT TONIGHT');
        expect(nwrwavesPostProcess('SEE (ABOVE)')).toBe('SEE ABOVE');
    });

    it('ends an UNTIL bullet with a period and removes bullets', () => {
        expect(nwrwavesPostProcess('* UNTIL 1030 PM CDT\n* AT 1000 PM CDT, STORMS\n- MORE • TEXT')).toBe('UNTIL 10:30 PM CDT. AT 10:00 PM CDT, STORMS MORE • TEXT');
    });

    it('reads interstates, phone numbers, number ranges and clock times', () => {
        expect(nwrwavesPostProcess('ON I-35 AND I-80')).toBe('ON INTERSTATE 35 AND INTERSTATE 80');
        expect(nwrwavesPostProcess('CALL 1-800-555-1212 OR 402-555-0199.')).toBe('CALL 1, 8 0 0, 5 5 5, 1 2 1 2 OR 4 0 2, 5 5 5, 0 1 9 9.');
        expect(nwrwavesPostProcess('WINDS 60-70 MPH, HAIL 1-2 INCHES')).toBe('WINDS 60 to 70 MPH, HAIL 1 to 2 INCHES');
        expect(nwrwavesPostProcess('CALL 2-1-1 FOR HELP')).toBe('CALL 2-1-1 FOR HELP');
        expect(nwrwavesPostProcess('AT 915 AM, 1245pm AND 7:30 PM')).toBe('AT 9:15 AM, 12:45 pm AND 7:30 PM');
    });

    it('tidies commas, slashes and the end of the text', () => {
        expect(nwrwavesPostProcess('A ,, B , C ,. D., E /F...')).toBe('A, B, C, D. E,OR F.');
        expect(nwrwavesPostProcess(null)).toBe('');
    });
});

const ESC = '\u001b';

function bmhMessage(fields = {}, content = '\n THE NATIONAL WEATHER SERVICE HAS ISSUED A TEST... \nSTAY TUNED. \n') {
    const f = {
        format: 'T_ENG', afos: 'ANCZFPANC', created: '1408092002', effective: '1408092002', periodicity: '        ',
        mrd: '257', active: 'C', save: 'D', confirm: ' ', interrupt: 'I', tone: 'A', polygon: '',
        ugc: 'AKC000-PKC052', ugcEnd: 'c', expires: '1411060300', start: ESC + 'a', end: ESC + 'b\n', ...fields,
    };
    return f.start + f.format + f.afos + f.created + f.effective + f.periodicity + f.mrd + f.active + f.save
        + f.confirm + f.interrupt + f.tone + f.polygon + f.ugc + f.ugcEnd + f.expires + content + f.end;
}

describe('parseBmhMessage (BMH InputMessageParser)', () => {
    it('reads every header field and the text between ESC a and ESC b', () => {
        expect(parseBmhMessage(bmhMessage({ polygon: '1234 1234 1234 1234' }))).toEqual({
            language: 'english',
            afosId: 'ANCZFPANC',
            created: new Date(Date.UTC(2014, 7, 9, 20, 2)),
            effective: new Date(Date.UTC(2014, 7, 9, 20, 2)),
            periodicity: null,
            mrd: '257',
            active: true,
            confirm: false,
            interrupt: true,
            alertTone: true,
            sameTone: true,
            polygon: [['1234', '1234'], ['1234', '1234']],
            areaCodes: ['AKC000', 'PKC052'],
            expires: new Date(Date.UTC(2014, 10, 6, 3, 0)),
            content: 'THE NATIONAL WEATHER SERVICE HAS ISSUED A TEST... \nSTAY TUNED.',
        });
    });

    it('takes the optional fields and flags the way BMH does', () => {
        const message = parseBmhMessage(bmhMessage({
            format: 'T_SPA', afos: '   TORAFC', periodicity: '00012000', mrd: '', active: 'I', confirm: 'C',
            interrupt: ' ', tone: 'N', expires: '9999999999', polygon: '-1234',
        }));
        expect(message).toMatchObject({
            language: 'spanish', afosId: 'TORAFC', periodicity: '00012000', mrd: null, active: false,
            confirm: true, interrupt: false, alertTone: false, sameTone: false, expires: null, polygon: [['-1234', null]],
        });
        expect(parseBmhMessage(bmhMessage({ tone: ' ', mrd: '123R456789' })).mrd).toBe('123R456789');
        expect(() => parseBmhMessage(bmhMessage({ mrd: '123R456F' }))).toThrow('Unrecognized Active/Inactive Character: F');
        expect(parseBmhMessage(bmhMessage({ active: 'X' })).active).toBe(true);
    });

    it('accepts a message whose ESC bytes were lost on the way', () => {
        const loose = bmhMessage({ start: 'a', end: '\nb\n' });
        expect(isBmhMessage(loose)).toBe(true);
        expect(parseBmhMessage(loose).content).toBe('THE NATIONAL WEATHER SERVICE HAS ISSUED A TEST... \nSTAY TUNED.');
        expect(isBmhMessage(bmhMessage())).toBe(true);
        expect(isBmhMessage('A TORNADO WARNING')).toBe(false);
        expect(isBmhMessage(undefined)).toBe(false);
    });

    it('rejects a bad message with BMH\'s own error', () => {
        const fails = (fields, message, content) => expect(() => parseBmhMessage(bmhMessage(fields, content))).toThrow(message);
        expect(() => parseBmhMessage('no message here')).toThrow('No Start Message Indicator.');
        fails({ format: 'TXENG' }, 'Invalid Message Format.');
        fails({ format: 'X_ENG' }, 'Unhandled format:X');
        fails({ format: 'T_SUM' }, 'Unhandled language:SUM');
        fails({ afos: 'anczfpanc' }, 'Invalid Afosid.');
        fails({ created: '14O8092002' }, 'Invalid Creation Date.');
        fails({ effective: '1413092002' }, 'Invalid Effective Date.');
        fails({ periodicity: '1234    ' }, 'Invalid Periodicity.');
        fails({ mrd: '257F001' }, 'MRD Follows is no longer supported');
        fails({ active: 'Z' }, 'Unrecognized Active/Inactive Character: Z');
        fails({ confirm: 'W' }, 'Unrecognized Confirmation Character: W');
        fails({ interrupt: '6' }, 'Unrecognized Interrupt Flag Character: 6');
        fails({ tone: '6' }, 'Unrecognized Alert Tone Character: 6');
        fails({ afos: '   TORAF ' }, 'Message type length must be >= 7 characters.');
        fails({ ugcEnd: '' }, 'Invalid Listening Area Codes.', ' TEXT WITHOUT THE LETTER');
        fails({ expires: '14110603' }, 'Invalid Expiration Date.');
        fails({ expires: '1499060300' }, 'Invalid Expiration Date.');
        fails({ end: '' }, 'No End Message indicator');
        expect(() => parseBmhMessage(bmhMessage({ end: '' }))).toThrow(BmhParseError);
    });
});

describe('expandBmhUgcs', () => {
    it('expands NNN>NNN runs and three-digit codes under the last state', () => {
        expect(expandBmhUgcs('NEC009>011-015-NEZ001')).toEqual(['NEC009', 'NEC010', 'NEC011', 'NEC015', 'NEZ001']);
        expect(expandBmhUgcs('AKC000')).toEqual(['AKC000']);
        expect(expandBmhUgcs('')).toEqual([]);
        expect(expandBmhUgcs('NEC001-003>004')).toEqual(['NEC001', 'NEC003', 'NEC004']);
    });

    it('rejects malformed area codes', () => {
        expect(() => expandBmhUgcs('009-NEC010')).toThrow('First ugc: 009');
        expect(() => expandBmhUgcs('009>010-NEC010')).toThrow('First ugc: 009>010');
        expect(() => expandBmhUgcs('NEC001-0004')).toThrow('UGC component: 0004');
        expect(() => expandBmhUgcs('NEC001>002>003-X')).toThrow('[SSF]NNN>NNN');
        expect(() => expandBmhUgcs('NEC00A>002-X')).toThrow('invalid numeric reference');
        expect(() => expandBmhUgcs('NEC005>002-X')).toThrow('start is before end');
    });
});
