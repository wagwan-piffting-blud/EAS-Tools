import { formatSpfyVariant, parseSpfyVariant } from './spfy-voices.js';

export const TTS_TIERS = Object.freeze([
    Object.freeze({ id: 'local', label: 'WASM / Local' }),
    Object.freeze({ id: 'web', label: 'Web' }),
]);

const LOCAL_ENGINE_ORDER = Object.freeze(['Piper', 'NanoTTS', 'Speechify', 'AcuVoice', 'eSpeak NG', 'iOS voices']);

const ENGINE_TAGS = Object.freeze({
    WASM: ['local', 'Piper'],
    NANOTTS: ['local', 'NanoTTS'],
    SPEECHIFY: ['local', 'Speechify'],
    ACUVOICE: ['local', 'AcuVoice'],
    ESPEAK: ['local', 'eSpeak NG'],
    VT: ['web', 'VoiceText/NeoSpeech'],
    BAL: ['web', 'Balabolka/SAPI'],
    'BAL/SPFY': ['web', 'Balabolka/SAPI'],
    DT: ['web', 'DECtalk'],
    FEST: ['web', 'Festvox'],
    LTTS: ['web', 'Loquendo'],
    CEP6: ['web', 'Cepstral'],
    ECI: ['web', 'IBM ViaVoice ECI'],
    WAT: ['web', 'IBM Watson'],
    EMNET: ['web', 'EMNet'],
});

const LOCAL_NAMES = Object.freeze({
    wasm: 'Joe - English (US), slower on long text',
    nanotts: 'NanoTTS - English (US), faster but less natural',
});

const SPFY_PREFIX = 'spfy:';
const IOS_NATIVE_PREFIX = 'ios-native:';

function labelTag(label) {
    const match = /^\s*\[([^\]]+)\]/.exec('' + (label ?? ''));
    return match ? match[1].trim() : '';
}

export function ttsTierLabel(tier) {
    const found = TTS_TIERS.find((entry) => entry.id === tier);
    return found ? found.label : '' + (tier ?? '');
}

export function ttsVoiceGroup(value, label) {
    const id = '' + (value ?? '');
    if (id.startsWith(IOS_NATIVE_PREFIX)) return { tier: 'local', engine: 'iOS voices' };
    if (id.startsWith(SPFY_PREFIX)) return { tier: 'local', engine: 'Speechify' };
    if (id.startsWith('espeak:')) return { tier: 'local', engine: 'eSpeak NG' };
    if (id === 'wasm') return { tier: 'local', engine: 'Piper' };
    if (id === 'nanotts') return { tier: 'local', engine: 'NanoTTS' };
    if (id === 'acuvoice') return { tier: 'local', engine: 'AcuVoice' };
    const tag = labelTag(label);
    const known = ENGINE_TAGS[tag.toUpperCase()];
    if (known) return { tier: known[0], engine: known[1] };
    return { tier: 'web', engine: tag || 'Other' };
}

export function ttsVoiceName(value, label) {
    const id = '' + (value ?? '');
    if (LOCAL_NAMES[id]) return LOCAL_NAMES[id];
    let name = ('' + (label ?? '')).trim().replace(/^\[[^\]]*\]\s*/, '');
    name = name.replace(/^WebAssembly \(local\)\s*/i, '').replace(/^eSpeak NG \(local\)\s*-\s*/i, '');
    if (id.startsWith(SPFY_PREFIX)) name = name.replace(/^Speechify\s+/i, '');
    if (id === 'acuvoice') name = name.replace(/^AcuVoice\s*-\s*/i, '');
    return name || id;
}

export function groupTtsVoices(entries) {
    const groups = [];
    const byKey = new Map();
    for (const entry of entries || []) {
        if (!entry) continue;
        const tier = entry.tier === 'local' ? 'local' : 'web';
        const engine = '' + (entry.engine || 'Other');
        const key = tier + '\u0000' + engine;
        let group = byKey.get(key);
        if (!group) {
            group = { tier, tierLabel: ttsTierLabel(tier), engine, entries: [], firstSeen: groups.length };
            byKey.set(key, group);
            groups.push(group);
        }
        group.entries.push(entry);
    }
    const tierRank = (tier) => TTS_TIERS.findIndex((entry) => entry.id === tier);
    const engineRank = (group) => {
        if (group.tier !== 'local') return LOCAL_ENGINE_ORDER.length;
        const rank = LOCAL_ENGINE_ORDER.indexOf(group.engine);
        return rank === -1 ? LOCAL_ENGINE_ORDER.length : rank;
    };
    groups.sort((a, b) => tierRank(a.tier) - tierRank(b.tier) || engineRank(a) - engineRank(b) || a.firstSeen - b.firstSeen);
    return groups.map(({ tier, tierLabel, engine, entries: list }) => ({ tier, tierLabel, engine, entries: list }));
}

function spfyIndex(values) {
    const index = new Map();
    for (const value of values || []) {
        const text = '' + (value ?? '');
        if (!text.toLowerCase().startsWith(SPFY_PREFIX)) continue;
        const parsed = parseSpfyVariant(text.slice(SPFY_PREFIX.length));
        if (!parsed.id) continue;
        let voice = index.get(parsed.id);
        if (!voice) {
            voice = new Map();
            index.set(parsed.id, voice);
        }
        voice.set((parsed.khz === 16 ? '16' : '8') + (parsed.s2m ? '+s2m' : ''), text);
    }
    return index;
}

export function spfyToggleState(value, values) {
    const text = '' + (value ?? '');
    if (!text.toLowerCase().startsWith(SPFY_PREFIX)) return null;
    const parsed = parseSpfyVariant(text.slice(SPFY_PREFIX.length));
    const variants = spfyIndex(values).get(parsed.id);
    if (!parsed.id || !variants) return null;
    const keys = Array.from(variants.keys());
    return {
        base: variants.get('8') || SPFY_PREFIX + formatSpfyVariant({ id: parsed.id }),
        khz16: parsed.khz === 16,
        s2m: parsed.s2m,
        can16: keys.some((key) => key.startsWith('16')),
        canS2m: keys.some((key) => key.endsWith('+s2m')),
    };
}

export function spfyToggleTarget(value, wanted, values) {
    const text = '' + (value ?? '');
    if (!text.toLowerCase().startsWith(SPFY_PREFIX)) return null;
    const parsed = parseSpfyVariant(text.slice(SPFY_PREFIX.length));
    const variants = spfyIndex(values).get(parsed.id);
    if (!parsed.id || !variants) return null;
    const want16 = Boolean(wanted && wanted.khz16);
    const wantS2m = Boolean(wanted && wanted.s2m);
    const tries = [[want16, wantS2m], [want16, false], [false, wantS2m], [false, false]];
    for (const [khz16, s2m] of tries) {
        const found = variants.get((khz16 ? '16' : '8') + (s2m ? '+s2m' : ''));
        if (found) return found;
    }
    return null;
}
