import { describe, expect, it } from 'vitest';

import {
    controlValues,
    defaultValues,
    fitControlValue,
    formatNumber,
    hasSlider,
    paramsFromValues,
    parseParams,
    quoteValue,
    readControlValue,
    sliderStep,
} from '../assets/js/splicer/effect-params.js';

const vst = [
    { key: 'Frequency', label: 'Frequency', kind: 'number', index: 0, min: 0, max: 1, value: 0.51310003, display: '700' },
    { key: 'Q', label: 'Q', kind: 'number', index: 1, min: 0, max: 1, value: 0.5, display: '0.70' },
    { key: 'Intensity', label: 'Intensity', kind: 'number', index: 2, min: 0, max: 1, value: 0.5, display: '25' },
    { key: 'Mix', label: 'Mix', kind: 'number', index: 3, min: 0, max: 1, value: 1, display: '100' },
];

const nyquist = [
    { key: '', label: 'Adjusts the level.', kind: 'note' },
    { key: 'mix', label: 'Mix', units: '%', kind: 'number', integer: true, min: 0, max: 100, value: 100 },
    { key: 'speed', label: 'Speed', kind: 'number', min: 0.1, max: 10, value: 1.5 },
    { key: 'prefilter', label: 'Prefilter', kind: 'choice', value: 'Music', choices: [{ value: 'Voice', label: 'Voice' }, { value: 'Music', label: 'Music' }] },
    { key: 'source', label: 'Source', kind: 'text', value: 'Speechify Tom' },
];

describe('parseParams', () => {
    it('reads quoted, escaped and bare values', () => {
        const parsed = parseParams('a="1" b="say \\"hi\\"" c=3 path="C:\\\\x"');
        expect([...parsed]).toEqual([['a', '1'], ['b', 'say "hi"'], ['c', '3'], ['path', 'C:\\x']]);
    });

    it('treats empty or missing text as no parameters', () => {
        expect(parseParams('').size).toBe(0);
        expect(parseParams(undefined).size).toBe(0);
    });
});

describe('quoteValue and formatNumber', () => {
    it('escapes quotes and backslashes', () => {
        expect(quoteValue('a"b\\c')).toBe('"a\\"b\\\\c"');
    });

    it('drops float noise but keeps the value', () => {
        expect(formatNumber(0.1 + 0.2)).toBe('0.3');
        expect(formatNumber(0.51310003)).toBe('0.51310003');
        expect(formatNumber('12')).toBe('12');
        expect(formatNumber('nope')).toBe('0');
    });
});

describe('readControlValue', () => {
    it('keeps numbers in range and falls back to the default otherwise', () => {
        const ctrl = nyquist[1];
        expect(readControlValue(ctrl, '50')).toBe(50);
        expect(readControlValue(ctrl, '150')).toBe(100);
        expect(readControlValue(ctrl, '-1')).toBe(100);
        expect(readControlValue(ctrl, '2.5')).toBe(100);
        expect(readControlValue(ctrl, ' ')).toBe(100);
        expect(readControlValue(ctrl, 'x')).toBe(100);
        expect(readControlValue(nyquist[2], '2.5')).toBe(2.5);
    });

    it('only accepts listed choices', () => {
        expect(readControlValue(nyquist[3], 'Voice')).toBe('Voice');
        expect(readControlValue(nyquist[3], 'Speech')).toBe('Music');
        expect(readControlValue(nyquist[3], undefined)).toBe('Music');
    });

    it('takes any text for a text control', () => {
        expect(readControlValue(nyquist[4], 'Speechify Mara')).toBe('Speechify Mara');
        expect(readControlValue(nyquist[4], undefined)).toBe('Speechify Tom');
    });
});

describe('fitControlValue', () => {
    const rate = { key: 'rate', label: 'Speaking rate', kind: 'number', integer: true, min: 33, max: 300, value: 75 };

    it('keeps a value in range without a note', () => {
        expect(fitControlValue(rate, '120', 75)).toEqual({ value: 120, note: '' });
        expect(fitControlValue(nyquist[2], '2.25', 1.5)).toEqual({ value: 2.25, note: '' });
    });

    it('moves an out-of-range value to the nearest limit and says so', () => {
        expect(fitControlValue(rate, '30', 75)).toEqual({ value: 33, note: 'Speaking rate goes from 33 to 300, so 30 was changed to 33.' });
        expect(fitControlValue(rate, '500', 75)).toEqual({ value: 300, note: 'Speaking rate goes from 33 to 300, so 500 was changed to 300.' });
    });

    it('rounds whole-number settings and says so', () => {
        expect(fitControlValue(rate, '80.6', 75)).toEqual({ value: 81, note: 'Speaking rate takes whole numbers, so 80.6 was changed to 81.' });
        expect(fitControlValue(rate, '300.7', 75)).toEqual({ value: 300, note: 'Speaking rate takes whole numbers and goes from 33 to 300, so 300.7 was changed to 300.' });
    });

    it('keeps the previous value when the box is empty or not a number', () => {
        expect(fitControlValue(rate, '', 90)).toEqual({ value: 90, note: 'Speaking rate needs a number, so it stayed at 90.' });
        expect(fitControlValue(rate, 'fast', 90).value).toBe(90);
    });
});

describe('controlValues and paramsFromValues', () => {
    it('writes VST settings with sorted keys, like Audacity', () => {
        const values = controlValues(vst, 'Frequency="0.9" Mix="0.25"');
        expect(values.get('Frequency')).toBe(0.9);
        expect(values.get('Q')).toBe(0.5);
        expect(paramsFromValues(vst, values, true)).toBe('Frequency="0.9" Intensity="0.5" Mix="0.25" Q="0.5"');
        expect(paramsFromValues(vst, defaultValues(vst), true)).toBe('Frequency="0.51310003" Intensity="0.5" Mix="1" Q="0.5"');
    });

    it('writes Nyquist settings in control order and skips notes', () => {
        const values = controlValues(nyquist, 'mix="25" prefilter="Voice" source="My \\"voice\\""');
        expect(values.has('')).toBe(false);
        expect(paramsFromValues(nyquist, values)).toBe('mix="25" speed="1.5" prefilter="Voice" source="My \\"voice\\""');
    });

    it('uses the default for a control missing from the values', () => {
        expect(paramsFromValues(nyquist, new Map())).toBe('mix="100" speed="1.5" prefilter="Music" source="Speechify Tom"');
    });
});

describe('sliders', () => {
    it('gives integer controls whole steps and others a thousandth of the range', () => {
        expect(sliderStep(nyquist[1])).toBe(1);
        expect(sliderStep(vst[0])).toBe(0.001);
        expect(sliderStep(nyquist[2])).toBe(0.0099);
        expect(sliderStep({ kind: 'number', min: 1, max: 1 })).toBe(0.001);
    });

    it('only shows a slider for a finite, usable range', () => {
        expect(hasSlider(vst[0])).toBe(true);
        expect(hasSlider({ kind: 'number', min: -3.4e38, max: 3.4e38 })).toBe(false);
        expect(hasSlider({ kind: 'number', min: 1, max: 1 })).toBe(false);
        expect(hasSlider(nyquist[3])).toBe(false);
    });
});
