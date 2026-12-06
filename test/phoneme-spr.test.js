import { describe, expect, it } from 'vitest';

import {
    Backend,
    convertPhonemes,
    crossPhonemes,
    emitSpr,
    looksLikeSpr,
    parseBalabolka,
    parseSpr,
    parseVTML,
    sprSyllables,
    wordToBackend,
} from '../assets/js/phoneme-translit.js';

const phones = (tokens) => tokens.filter((t) => t.type === 'phone').map((t) => `${t.cmu}${t.stress ?? ''}`).join(' ');

describe('reading SPR', () => {
    it('reads the README example', () => {
        expect(phones(parseSpr('.1hE.0lo'))).toBe('HH EH1 L OW0');
    });

    it('reads the inline \\![...] form, including one inside text', () => {
        expect(phones(parseSpr('\\![.1pa.0tx.0wa.0tu.0mi]'))).toBe('P AA1 T AX0 W AA0 T UW0 M IY0');
        expect(phones(parseSpr('I went to \\![.1pa.0tx] county.'))).toBe('P AA1 T AX0');
    });

    it('reads the looser forms in the NWS 2002 dictionary', () => {
        expect(phones(parseSpr('\\![1klWDi]'))).toBe('K L AW1 DH IY0');
        expect(phones(parseSpr('\\![b1uxi]'))).toBe('B UW1 AX0 IY0');
        expect(phones(parseSpr('\\![.1TRt.1tin]'))).toBe('TH ER1 T T IY1 N');
    });

    it('tells upper and lower case apart', () => {
        expect(phones(parseSpr('.1hH'))).toBe('HH AH1');
        expect(phones(parseSpr('.1rR'))).toBe('R ER1');
        expect(phones(parseSpr('.1bH.0tN'))).toBe('B AH1 T EN');
    });

    it('keeps a pause and rejects symbols SPR does not have', () => {
        expect(parseSpr('.1a_.1a').map((t) => t.type)).toEqual(['phone', 'sym', 'phone']);
        expect(() => parseSpr('.1q')).toThrow('Unknown SPR symbol "q"');
    });
});

describe('writing SPR', () => {
    const spr = (arpabet) => emitSpr(parseVTML(arpabet), { wrap: false });

    it('matches spfy_dumpwav --bal2spr for Pottawattamie', () => {
        expect(emitSpr(parseBalabolka('p aa 1 t ax w aa t uw m iy'))).toBe('\\![.1pa.0tx.0wa.0tu.0mi]');
    });

    it('puts consonants between vowels into the next syllable when English allows it', () => {
        expect(spr('HH EH1 L OW0')).toBe('.1hE.0lo');
        expect(spr('EH1 K S T R AH0')).toBe('.1Ek.0strH');
        expect(spr('AE1 T L AE2 S')).toBe('.1At.2lAs');
        expect(spr('S IH1 NG ER0')).toBe('.1sIG.0R');
    });

    it('keeps final consonants in the last syllable', () => {
        expect(spr('K AE1 T')).toBe('.1kAt');
        expect(spr('S T R EH1 NG K TH S')).toBe('.1strEGkTs');
    });

    it('treats syllabic consonants as their own syllable', () => {
        expect(spr('B AH1 T EN')).toBe('.1bH.0tN');
        expect(spr('L IH1 T EL')).toBe('.1lI.0tl');
    });

    it('writes consonants with no vowel as one syllable', () => {
        expect(sprSyllables(parseVTML('SH'))).toEqual([{ stress: 0, phones: ['SH'] }]);
        expect(sprSyllables([])).toEqual([]);
    });
});

describe('spotting SPR', () => {
    it('does not mistake Balabolka, VTML or plain text for SPR', () => {
        expect(looksLikeSpr('p aa 1 t ax w aa t uw m iy')).toBe(false);
        expect(looksLikeSpr('AA1')).toBe(false);
        expect(looksLikeSpr('hello')).toBe(false);
    });

    it('spots SPR with syllable marks or the inline form', () => {
        expect(looksLikeSpr('.1hE.0lo')).toBe(true);
        expect(looksLikeSpr('[.1hE.0lo]')).toBe(true);
        expect(looksLikeSpr('I went to \\![1klWDi] county')).toBe(true);
    });
});

describe('the three modes', () => {
    it('turns a word into SPR', () => {
        const overrides = { hello: 'HH AH0 L OW1' };
        expect(wordToBackend('hello', Backend.SPR, { overrides })).toBe('\\![.0hH.1lo]');
        const all = wordToBackend('hello', Backend.ALL, { overrides });
        expect(all.split('\n\n').map((line) => line.slice(0, 5))).toEqual(['VTML:', 'BAL: ', 'DT:  ', 'SPR: ']);
        expect(all).toContain('SPR:  \\![.0hH.1lo]');
    });

    it('reports phones SPR cannot write', () => {
        expect(() => wordToBackend('uh oh', Backend.SPR, { overrides: { 'uh oh': 'AH1 Q OW2' } })).toThrow('Q (no SPR mapping)');
        expect(wordToBackend('uh oh', Backend.ALL, { overrides: { 'uh oh': 'AH1 Q OW2' } })).toContain('SPR:  [ERROR]');
    });

    it('turns SPR back into a word', () => {
        expect(convertPhonemes('\\![.1hE.0lo]', { lexicon: { hello: 'HH EH1 L OW0' } })).toBe('hello');
        expect(convertPhonemes('.1kAt')).toBeTruthy();
    });

    it('converts between SPR and the other backends', () => {
        expect(crossPhonemes('.1hE.0lo', 'spr', 'bal')).toBe('<pron sym="h eh 1 l ow" />');
        expect(crossPhonemes('.1hE.0lo', 'speechify', 'dt')).toBe("[:phoneme on] [hx 'eh l ow]");
        expect(crossPhonemes('h eh 1 l ow', 'bal', 'spr')).toBe('\\![.1hE.0lo]');
        expect(crossPhonemes('\\![.1hE.0lo]', 'all', 'spr')).toBe('\\![.1hE.0lo]');
        const all = crossPhonemes('.1hE.0lo', 'spr', 'all', { text: 'hello' });
        expect(all).toContain('SPR:  \\![.1hE.0lo]');
        expect(all).toContain('VTML: <vtml_phoneme alphabet="x-cmu" ph="HH EH1 L OW0">hello</vtml_phoneme>');
    });
});
