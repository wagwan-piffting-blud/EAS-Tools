import { describe, expect, it } from 'vitest';
import {
    formatSpfyVariant, parseSpfyVariant, spfyVariantBytes, spfyVoiceOffers, spfyVoiceVariants,
} from '../assets/js/spfy-voices.js';

const file = (name, bytes) => ({ name, bytes, parts: [name] });

const plainVoice = {
    id: 'jill',
    prefix: 'jill',
    files: [file('jill.vin', 300), file('jill8.vdb', 700), file('jill.vcf', 5)],
};

const bankVoice = {
    id: 'tom',
    prefix: 'tom',
    files: [file('tom.vin', 300), file('tom8.vdb', 600), file('tom.vcf', 5), file('tom8.pmdata', 20)],
    bank16: { totalBytes: 1700, files: [file('tom16.vdb', 1700)] },
};

const fullVoice = {
    id: 'TomNOAA',
    prefix: 'tomnoaa',
    files: [file('tomnoaa.vin', 300), file('tomnoaa8.vdb', 600), file('tomnoaa.vcf', 5)],
    bank16: { totalBytes: 1700, files: [file('tomnoaa16.vdb', 1700)] },
    s2m: { totalBytes: 1830, files: [file('tomnoaa.s215', 1800), file('tomnoaa.s2r', 30)] },
};

describe('Speechify WASM voice variants', () => {
    it('splits a variant name into voice, sample rate and Speechify 2 flag', () => {
        expect(parseSpfyVariant('tom')).toEqual({ id: 'tom', khz: 8, s2m: false });
        expect(parseSpfyVariant(' Tom@16k ')).toEqual({ id: 'tom', khz: 16, s2m: false });
        expect(parseSpfyVariant('tom@8k')).toEqual({ id: 'tom', khz: 8, s2m: false });
        expect(parseSpfyVariant('tomnoaa+s2m')).toEqual({ id: 'tomnoaa', khz: 8, s2m: true });
        expect(parseSpfyVariant('tomnoaa+s2m@16k')).toEqual({ id: 'tomnoaa', khz: 16, s2m: true });
        expect(parseSpfyVariant('tomnoaa@16k+s2m')).toEqual({ id: 'tomnoaa@16k', khz: 8, s2m: true });
        expect(parseSpfyVariant(null)).toEqual({ id: '', khz: 8, s2m: false });
        expect(parseSpfyVariant(undefined)).toEqual({ id: '', khz: 8, s2m: false });
    });

    it('writes a variant name the parser reads back', () => {
        expect(formatSpfyVariant({ id: 'tom' })).toBe('tom');
        expect(formatSpfyVariant({ id: 'tom', khz: 16 })).toBe('tom@16k');
        expect(formatSpfyVariant({ id: 'tomnoaa', s2m: true })).toBe('tomnoaa+s2m');
        expect(formatSpfyVariant({ id: ' TomNOAA ', khz: 16, s2m: true })).toBe('TomNOAA+s2m@16k');
        expect(formatSpfyVariant({ id: 'tom', khz: 44 })).toBe('tom');
        expect(formatSpfyVariant({ id: null })).toBe('');
        expect(formatSpfyVariant()).toBe('');
        for (const khz of [8, 16]) {
            for (const s2m of [false, true]) {
                expect(parseSpfyVariant(formatSpfyVariant({ id: 'felix', khz, s2m }))).toEqual({ id: 'felix', khz, s2m });
            }
        }
    });

    it('offers only what the manifest voice ships', () => {
        expect(spfyVoiceOffers(plainVoice)).toBe(true);
        expect(spfyVoiceOffers(plainVoice, { khz: 16 })).toBe(false);
        expect(spfyVoiceOffers(plainVoice, { s2m: true })).toBe(false);
        expect(spfyVoiceOffers(bankVoice, { khz: 16 })).toBe(true);
        expect(spfyVoiceOffers(bankVoice, { khz: 16, s2m: true })).toBe(false);
        expect(spfyVoiceOffers(fullVoice, { khz: 16, s2m: true })).toBe(true);
        expect(spfyVoiceOffers(fullVoice, { khz: 22 })).toBe(false);
        expect(spfyVoiceOffers({ ...fullVoice, bank16: { files: [] } }, { khz: 16 })).toBe(false);
        expect(spfyVoiceOffers({ ...fullVoice, s2m: { files: 'nope' } }, { s2m: true })).toBe(false);
        expect(spfyVoiceOffers(null)).toBe(false);
        expect(spfyVoiceOffers({ prefix: 'x' })).toBe(false);
    });

    it('counts the download of each variant, swapping the bank at 16 kHz', () => {
        expect(spfyVariantBytes(plainVoice)).toBe(1005);
        expect(spfyVariantBytes(bankVoice, { khz: 16 })).toBe(300 + 5 + 20 + 1700);
        expect(spfyVariantBytes(fullVoice, { s2m: true })).toBe(905 + 1830);
        expect(spfyVariantBytes(fullVoice, { khz: 16, s2m: true })).toBe(305 + 1700 + 1830);
        expect(spfyVariantBytes({ id: 'x', files: [file('a', -4), file('b', 'many'), null, file('c', 7)] })).toBe(7);
        expect(spfyVariantBytes({ id: 'x', files: [file('8.vdb', 9), null, file('c', 7)], bank16: {} }, { khz: 16 })).toBe(7);
        expect(spfyVariantBytes({ id: 'x' })).toBe(0);
        expect(spfyVariantBytes(null, { khz: 16, s2m: true })).toBe(0);
    });

    it('lists the variants plainest first and keeps the manifest spelling of the id', () => {
        expect(spfyVoiceVariants(plainVoice)).toEqual([
            { id: 'jill', khz: 8, s2m: false, value: 'jill', totalBytes: 1005 },
        ]);
        expect(spfyVoiceVariants(bankVoice).map((v) => v.value)).toEqual(['tom', 'tom@16k']);
        expect(spfyVoiceVariants(fullVoice)).toEqual([
            { id: 'TomNOAA', khz: 8, s2m: false, value: 'TomNOAA', totalBytes: 905 },
            { id: 'TomNOAA', khz: 16, s2m: false, value: 'TomNOAA@16k', totalBytes: 2005 },
            { id: 'TomNOAA', khz: 8, s2m: true, value: 'TomNOAA+s2m', totalBytes: 2735 },
            { id: 'TomNOAA', khz: 16, s2m: true, value: 'TomNOAA+s2m@16k', totalBytes: 3835 },
        ]);
        expect(spfyVoiceVariants(null)).toEqual([]);
        expect(spfyVoiceVariants({ files: [] })).toEqual([]);
    });
});
