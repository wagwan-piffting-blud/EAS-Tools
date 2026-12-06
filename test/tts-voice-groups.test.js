import { describe, expect, it } from 'vitest';
import {
    TTS_TIERS, groupTtsVoices, spfyToggleState, spfyToggleTarget, ttsTierLabel, ttsVoiceGroup, ttsVoiceName,
} from '../assets/js/tts-voice-groups.js';

const SPFY = [
    'spfy:tomnoaa', 'spfy:tomnoaa@16k', 'spfy:tomnoaa+s2m', 'spfy:tomnoaa+s2m@16k',
    'spfy:tom', 'spfy:tom@16k',
    'spfy:jill',
    'spfy:crysmara', 'spfy:crysmara+s2m',
];

describe('TTS voice tiers and engines', () => {
    it('puts the in-browser engines under WASM / Local', () => {
        expect(ttsVoiceGroup('wasm', '[WASM] WebAssembly (local) Voice')).toEqual({ tier: 'local', engine: 'Piper' });
        expect(ttsVoiceGroup('nanotts', '[NanoTTS] x')).toEqual({ tier: 'local', engine: 'NanoTTS' });
        expect(ttsVoiceGroup('spfy:tom@16k', '[Speechify] x')).toEqual({ tier: 'local', engine: 'Speechify' });
        expect(ttsVoiceGroup('acuvoice', '[AcuVoice] x')).toEqual({ tier: 'local', engine: 'AcuVoice' });
        expect(ttsVoiceGroup('espeak:en-us+m3', '[eSpeak] x')).toEqual({ tier: 'local', engine: 'eSpeak NG' });
        expect(ttsVoiceGroup('ios-native:com.apple.voice', 'Samantha')).toEqual({ tier: 'local', engine: 'iOS voices' });
        expect(ttsVoiceGroup('', '[Speechify] Loading voice list...')).toEqual({ tier: 'local', engine: 'Speechify' });
    });

    it('splits the server voices by the engine tag in their label', () => {
        expect(ttsVoiceGroup('paul', '[VT] Current NWS Paul')).toEqual({ tier: 'web', engine: 'VoiceText/NeoSpeech' });
        expect(ttsVoiceGroup('Speechify Tom', '[BAL] Speechify Tom')).toEqual({ tier: 'web', engine: 'Balabolka/SAPI' });
        expect(ttsVoiceGroup('x', '[bal/spfy] Speechify Tom')).toEqual({ tier: 'web', engine: 'Balabolka/SAPI' });
        expect(ttsVoiceGroup('Loquendo Dave', '[LTTS] Loquendo Dave')).toEqual({ tier: 'web', engine: 'Loquendo' });
        expect(ttsVoiceGroup('EMNet', '[EMNet] EMNet (uses generated headers as input)')).toEqual({ tier: 'web', engine: 'EMNet' });
        expect(ttsVoiceGroup('IBM Allison', '[ECI] IBM Allison V1')).toEqual({ tier: 'web', engine: 'IBM ViaVoice ECI' });
        expect(ttsVoiceGroup('new', '[NEWTAG] Something')).toEqual({ tier: 'web', engine: 'NEWTAG' });
        expect(ttsVoiceGroup('bare', 'No tag at all')).toEqual({ tier: 'web', engine: 'Other' });
        expect(ttsVoiceGroup(null, null)).toEqual({ tier: 'web', engine: 'Other' });
    });

    it('names a voice without the engine tag the heading already shows', () => {
        expect(ttsVoiceName('paul', '[VT] Current NWS Paul')).toBe('Current NWS Paul');
        expect(ttsVoiceName('wasm', '[WASM] WebAssembly (local) Voice (takes longer)')).toBe('Joe - English (US), slower on long text');
        expect(ttsVoiceName('nanotts', 'anything')).toBe('NanoTTS - English (US), faster but less natural');
        expect(ttsVoiceName('acuvoice', '[AcuVoice] WebAssembly (local) AcuVoice - Roger (~160 MB one-time download)')).toBe('Roger (~160 MB one-time download)');
        expect(ttsVoiceName('espeak:en-us+m3', '[eSpeak] eSpeak NG (local) - English (US), Male 3')).toBe('English (US), Male 3');
        expect(ttsVoiceName('spfy:tom', '[Speechify] WebAssembly (local) Speechify Tom - English, 8kHz')).toBe('Tom - English, 8kHz');
        expect(ttsVoiceName('ios-native:x', 'Samantha (Enhanced)')).toBe('Samantha (Enhanced)');
        expect(ttsVoiceName('empty', '')).toBe('empty');
        expect(ttsVoiceName(undefined, undefined)).toBe('');
    });

    it('labels the tiers', () => {
        expect(TTS_TIERS.map((tier) => tier.id)).toEqual(['local', 'web']);
        expect(ttsTierLabel('local')).toBe('WASM / Local');
        expect(ttsTierLabel('web')).toBe('Web');
        expect(ttsTierLabel('elsewhere')).toBe('elsewhere');
        expect(ttsTierLabel(undefined)).toBe('');
    });

    it('orders local engines first in a fixed order, then server engines as the server lists them', () => {
        const entries = [
            { value: 'paul', tier: 'web', engine: 'VoiceText/NeoSpeech' },
            { value: 'espeak:fr', tier: 'local', engine: 'eSpeak NG' },
            { value: 'RealSpeak Tom', tier: 'web', engine: 'Balabolka/SAPI' },
            { value: 'spfy:tom', tier: 'local', engine: 'Speechify' },
            { value: 'james', tier: 'web', engine: 'VoiceText/NeoSpeech' },
            { value: 'wasm', tier: 'local', engine: 'Piper' },
            { value: 'odd', tier: 'local', engine: 'Mystery' },
            null,
            { value: 'loose', tier: 'elsewhere' },
        ];
        const groups = groupTtsVoices(entries);
        expect(groups.map((group) => [group.tierLabel, group.engine])).toEqual([
            ['WASM / Local', 'Piper'],
            ['WASM / Local', 'Speechify'],
            ['WASM / Local', 'eSpeak NG'],
            ['WASM / Local', 'Mystery'],
            ['Web', 'VoiceText/NeoSpeech'],
            ['Web', 'Balabolka/SAPI'],
            ['Web', 'Other'],
        ]);
        expect(groups[4].entries.map((entry) => entry.value)).toEqual(['paul', 'james']);
        expect(groupTtsVoices(undefined)).toEqual([]);
    });
});

describe('Speechify 16 kHz and CRS mode checkboxes', () => {
    it('reads the checkbox state from the chosen variant', () => {
        expect(spfyToggleState('spfy:tomnoaa+s2m@16k', SPFY)).toEqual({
            base: 'spfy:tomnoaa', khz16: true, s2m: true, can16: true, canS2m: true,
        });
        expect(spfyToggleState('spfy:tom', SPFY)).toEqual({
            base: 'spfy:tom', khz16: false, s2m: false, can16: true, canS2m: false,
        });
        expect(spfyToggleState('spfy:jill', SPFY)).toMatchObject({ can16: false, canS2m: false });
        expect(spfyToggleState('spfy:crysmara+s2m', SPFY)).toMatchObject({ s2m: true, can16: false, canS2m: true });
    });

    it('has no checkboxes for other voices or unknown Speechify ids', () => {
        expect(spfyToggleState('paul', SPFY)).toBeNull();
        expect(spfyToggleState('spfy:nobody', SPFY)).toBeNull();
        expect(spfyToggleState('spfy:', SPFY)).toBeNull();
        expect(spfyToggleState(null, SPFY)).toBeNull();
        expect(spfyToggleState('spfy:tom', null)).toBeNull();
    });

    it('keeps the voice base when only add-on variants are listed', () => {
        expect(spfyToggleState('spfy:solo@16k', ['spfy:solo@16k', 'paul', '', null]).base).toBe('spfy:solo');
    });

    it('picks the variant for the boxes, falling back to what the voice has', () => {
        expect(spfyToggleTarget('spfy:tomnoaa', { khz16: true, s2m: true }, SPFY)).toBe('spfy:tomnoaa+s2m@16k');
        expect(spfyToggleTarget('spfy:tomnoaa+s2m@16k', { khz16: false, s2m: true }, SPFY)).toBe('spfy:tomnoaa+s2m');
        expect(spfyToggleTarget('spfy:tom', { khz16: true, s2m: true }, SPFY)).toBe('spfy:tom@16k');
        expect(spfyToggleTarget('spfy:crysmara', { khz16: true, s2m: true }, SPFY)).toBe('spfy:crysmara+s2m');
        expect(spfyToggleTarget('spfy:jill', { khz16: true, s2m: true }, SPFY)).toBe('spfy:jill');
        expect(spfyToggleTarget('spfy:tom@16k', {}, SPFY)).toBe('spfy:tom');
        expect(spfyToggleTarget('spfy:tom@16k', null, SPFY)).toBe('spfy:tom');
    });

    it('has no target for other voices or a voice missing every variant', () => {
        expect(spfyToggleTarget('paul', { khz16: true }, SPFY)).toBeNull();
        expect(spfyToggleTarget('spfy:nobody', { khz16: true }, SPFY)).toBeNull();
        expect(spfyToggleTarget(undefined, {}, SPFY)).toBeNull();
        expect(spfyToggleTarget('spfy:odd', { khz16: true }, ['spfy:odd+s2m@16k'])).toBeNull();
    });
});
