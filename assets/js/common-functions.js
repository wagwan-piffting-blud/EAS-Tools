import { isEligibleVoice, normalizeMarkupTags, planRemoteSpeech } from './nwr-pronunciation.js';
import { createPronunciationRepository, readPersonal, readSelection } from './nwr-pronunciation-store.js';
import { spfyVoiceVariants } from './spfy-voices.js';

export async function saveFile(filename, content, mime, opts = {}) {
    const blob = (content instanceof Blob) ? content : new Blob([content], { type: mime });

    if(!/eas-recording-.*/.test(filename)) {
        let random_bytes = new Uint8Array(8);
        crypto.getRandomValues(random_bytes);
        const random_suffix = Array.from(random_bytes).map(b => b.toString(16).padStart(2, '0')).join('');
        var unique_filename = `${filename.replace(/(\.[^.]*)?$/, `_${random_suffix}$1`)}`;
    }

    else {
        var unique_filename = filename;
    }

    if (window.EASDownloads?.saveBlob) {
        await window.EASDownloads.saveBlob(blob, unique_filename, mime, opts);
        if (window.EASBridge?.send) {
            window.EASBridge.send('download:complete', { filename: unique_filename });
        }
        return;
    }

    const url = URL.createObjectURL(blob);
    try {
        const a = document.createElement('a');
        a.href = url;
        a.download = unique_filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
    } finally {
        URL.revokeObjectURL(url);
    }
}

function freezeBurstList(list) {
    return Object.freeze(list.map((item) => Object.freeze(item)));
}

export const DEFAULT_PRE_TONE_GAP_MS = 1000;
export const DEFAULT_PRE_MESSAGE_GAP_MS = 1000;
export const DEFAULT_EOM_LEAD_GAP_MS = 1000;
export const DEFAULT_EOM_TAIL_GAP_MS = 1000;
export const SILENCE_GAP_MAX_MS = 30000;

const ENDEC_MODE_PROFILE_SOURCE = {
    DEFAULT: {
        label: "None (Default)/EASyCAP",
        signature: { tail: "none", lead: "none", burstGapMs: 1000 },
        betweenGapMs: 1000,
        afterGapMs: 1000,
        sampleRate: 44100,
        headerBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }],
        eomBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }]
    },
    TFT: {
        label: "TFT",
        signature: { tail: "none", lead: "none", burstGapMs: 1000 },
        betweenGapMs: 1000,
        afterGapMs: 1000,
        sampleRate: 8000,
        headerBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }],
        eomBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }]
    },
    DASDEC: {
        label: "Monroe Electronics DASDEC",
        signature: { tail: "none", lead: "none", burstGapMs: 1000 },
        betweenGapMs: 1000,
        afterGapMs: 1000,
        sampleRate: 48000,
        headerBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }],
        eomBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }]
    },
    NWS: {
        label: "National Weather Service (Legacy/EAS.js)",
        signature: { tail: "00 00", lead: "none", burstGapMs: 1000 },
        betweenGapMs: 1000,
        afterGapMs: 1000,
        sampleRate: 11025,
        headerBursts: [{ prefix: "", suffix: "\x00\x00" }, { prefix: "", suffix: "\x00\x00" }, { prefix: "", suffix: "\x00\x00" }],
        eomBursts: [{ prefix: "", suffix: "\x00\x00" }, { prefix: "", suffix: "\x00\x00" }, { prefix: "", suffix: "\x00\x00" }]
    },
    NWS_CRS: {
        label: "National Weather Service - Console Replacement System (CRS, 1998-2016)",
        signature: { tail: "00", lead: "none", burstGapMs: 1000 },
        betweenGapMs: 1000,
        afterGapMs: 4000,
        preMessageGapMs: 1500,
        eomLeadGapMs: 2000,
        sampleRate: 11025,
        headerBursts: [{ prefix: "", suffix: "\x00\x00\x00" }, { prefix: "", suffix: "\x00\x00\x00" }, { prefix: "", suffix: "\x00\x00\x00" }],
        eomBursts: [{ prefix: "\x00", suffix: "\x00" }, { prefix: "\x00", suffix: "\x00" }, { prefix: "\x00", suffix: "\x00" }]
    },
    NWS_BMH: {
        label: "National Weather Service - Broadcast Message Handler (BMH, 2016-present)",
        signature: { tail: "00 00 00", lead: "none", burstGapMs: 1000 },
        betweenGapMs: 1000,
        afterGapMs: 1000,
        sampleRate: 11025,
        headerBursts: [{ prefix: "", suffix: "\x00\x00\x00" }, { prefix: "", suffix: "\x00\x00\x00" }, { prefix: "", suffix: "\x00\x00\x00" }],
        eomBursts: [{ prefix: "", suffix: "\x00\x00\x00" }, { prefix: "", suffix: "\x00\x00\x00" }, { prefix: "", suffix: "\x00\x00\x00" }]
    },
    SAGE_DIGITAL_3644: {
        label: "SAGE 3644/DIGITAL",
        signature: { tail: "FF FF", lead: "none", burstGapMs: 1013.76 },
        betweenGapMs: 1013.76,
        afterGapMs: 1013.76,
        sampleRate: 44100,
        headerBursts: [{ prefix: "", suffix: "\xFF\xFF" }, { prefix: "", suffix: "\xFF\xFF" }, { prefix: "", suffix: "\xFF\xFF" }],
        eomBursts: [{ prefix: "", suffix: "\xFF\xFF" }, { prefix: "", suffix: "\xFF\xFF" }, { prefix: "", suffix: "\xFF\xFF" }]
    },
    SAGE_ANALOG_1822: {
        label: "SAGE 1822/ANALOG",
        signature: { tail: "FF", lead: "FF", burstGapMs: 1000 },
        betweenGapMs: 1000,
        afterGapMs: 1000,
        sampleRate: 44100,
        headerBursts: [{ prefix: "\xFF", suffix: "\xFF" }, { prefix: "\xFF", suffix: "\xFF" }, { prefix: "\xFF", suffix: "\xFF" }],
        eomBursts: [{ prefix: "\xFF", suffix: "\xFF" }, { prefix: "\xFF", suffix: "\xFF" }, { prefix: "\xFF", suffix: "\xFF" }]
    },
    TRILITHIC: {
        label: "Trilithic EASyPLUS/EASyCAST/EASyIPTV",
        signature: { tail: "none", lead: "none", burstGapMs: 868 },
        betweenGapMs: 868,
        afterGapMs: 1118,
        relayPop: {
            enabled: false
        },
        sampleRate: 44100,
        headerBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }],
        eomBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }]
    },
    TRILITHIC_POP: {
        label: "Trilithic EASyPLUS/EASyCAST/EASyIPTV (with pop)",
        signature: { tail: "none", lead: "none", burstGapMs: 868 },
        betweenGapMs: 868,
        afterGapMs: 1118,
        relayPop: {
            enabled: true,
            fileStart: "assets/pop_start.wav",
            fileEnd: "assets/pop.wav"
        },
        sampleRate: 44100,
        headerBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }],
        eomBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }]
    },
    HOLLYANNE: {
        label: "HollyAnne HU-961",
        signature: { tail: "none", lead: "none", burstGapMs: 1000 },
        betweenGapMs: 1000,
        afterGapMs: 1000,
        sampleRate: 5000,
        headerBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }],
        eomBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }]
    },
    XFINITY: {
        label: "Xfinity X1 (Comcast)",
        signature: { tail: "none", lead: "none", burstGapMs: 1500 },
        betweenGapMs: 1500,
        afterGapMs: 1000,
        sampleRate: 44100,
        headerBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }],
        eomBursts: [{ prefix: "", suffix: "" }, { prefix: "", suffix: "" }, { prefix: "", suffix: "" }]
    }
};

export const ENDEC_MODE_OPTIONS = Object.freeze(
    Object.entries(ENDEC_MODE_PROFILE_SOURCE).map(([mode, profile]) => Object.freeze({
        value: mode,
        label: profile.label
    }))
);

export const ENDEC_MODE_PROFILES = Object.freeze(
    Object.fromEntries(
        Object.entries(ENDEC_MODE_PROFILE_SOURCE).map(([mode, profile]) => {
            const frozenProfile = Object.freeze({
                signature: Object.freeze(profile.signature),
                betweenGapMs: profile.betweenGapMs,
                afterGapMs: profile.afterGapMs,
                preToneGapMs: Number.isFinite(profile.preToneGapMs) ? profile.preToneGapMs : DEFAULT_PRE_TONE_GAP_MS,
                preMessageGapMs: Number.isFinite(profile.preMessageGapMs) ? profile.preMessageGapMs : DEFAULT_PRE_MESSAGE_GAP_MS,
                eomLeadGapMs: Number.isFinite(profile.eomLeadGapMs) ? profile.eomLeadGapMs : DEFAULT_EOM_LEAD_GAP_MS,
                eomTailGapMs: Number.isFinite(profile.eomTailGapMs) ? profile.eomTailGapMs : DEFAULT_EOM_TAIL_GAP_MS,
                sampleRate: profile.sampleRate,
                relayPop: profile.relayPop ? Object.freeze({ ...profile.relayPop }) : null,
                headerBursts: freezeBurstList(profile.headerBursts),
                eomBursts: freezeBurstList(profile.eomBursts)
            });
            return [mode, frozenProfile];
        })
    )
);

export const ENDEC_MODES = Object.freeze(Object.keys(ENDEC_MODE_PROFILES));

export const ENDEC_MODE_SIGNATURES = Object.freeze(
    Object.fromEntries(
        ENDEC_MODES.map((mode) => [mode, ENDEC_MODE_PROFILES[mode].signature])
    )
);

export function normalizeEndecMode(mode) {
    const value = (typeof mode === "string") ? mode.trim().toUpperCase() : "DEFAULT";
    return ENDEC_MODE_PROFILES[value] ? value : "DEFAULT";
}

export function getEndecModeProfile(mode) {
    return ENDEC_MODE_PROFILES[normalizeEndecMode(mode)];
}

export function createEndecModeVotes(initialValue = 0) {
    const votes = {};
    for (let i = 0; i < ENDEC_MODES.length; i++) {
        votes[ENDEC_MODES[i]] = initialValue;
    }
    return votes;
}

export function responseOk(response) {
    return !!response && (response.ok || (response.status === 0 && response.type !== "opaque" && response.type !== "error"));
}

export function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

export const CODEMIRROR_LIGHT_THEME_NAME = "elegant";
export const CODEMIRROR_DARK_THEME_NAME = "dracula";

export const USES_DARK_THEME = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? true : false;

export const PIPER_BUNDLE_URL = 'assets/piper-tts/piper.tts.bundle.js';
export const PIPER_ORT_WASM_BASE = 'assets/piper-tts/onnxruntime-web/';
export const PIPER_DEFAULT_VOICE_ID = 'en_US-joe-medium';
export const PIPER_DEFAULT_VOICE = Object.freeze({
    id: PIPER_DEFAULT_VOICE_ID,
    modelUrl: 'assets/piper-tts/voices/en_US-joe-medium.onnx',
    configUrl: 'assets/piper-tts/voices/en_US-joe-medium.onnx.json',
});

export const REMOTE_VOICE_LIST_URL = 'https://wagspuzzle.space/tools/eas-tts/index.php?handler=toolkit&voicelist=true';

export const NANO_TTS_LANGUAGE = 'en-US';
export const NANO_TTS_VOLUME = 0.5;
export const NANO_TTS_WORKER_URL = new URL('./text2wav-worker.js', import.meta.url);

export const SPFY_WORKER_URL = new URL('./spfy-worker.js', import.meta.url);
export const SPFY_MANIFEST_URL = new URL('../wasm_tts_voices/spfy/voices/manifest.json', import.meta.url);
export const ACU_WORKER_URL = new URL('./acu-worker.js', import.meta.url);
export const ESPEAK_WORKER_URL = new URL('./espeak-worker.js', import.meta.url);

export function resamplePcm(pcm, fromRate, toRate) {
    if (!pcm) return new Float32Array(0);
    if (fromRate === toRate) return new Float32Array(pcm);
    const ratio = fromRate / toRate;
    const newLen = Math.max(1, Math.round(pcm.length / ratio));
    const out = new Float32Array(newLen);
    for (let i = 0; i < newLen; i++) {
        const pos = i * ratio;
        const idx = Math.floor(pos);
        const frac = pos - idx;
        const a = pcm[idx] ?? 0;
        const b = pcm[idx + 1] ?? a;
        out[i] = a + (b - a) * frac;
    }
    return out;
}

const SINC_TABLE_RESOLUTION = 512;
const SINC_KAISER_BETA = 4.551;

function besselI0(x) {
    const halfSquared = (x / 2) * (x / 2);
    let term = 1;
    let sum = 1;
    for (let k = 1; k < 40; k++) {
        term *= halfSquared / (k * k);
        sum += term;
        if (term < sum * 1e-12) break;
    }
    return sum;
}

function buildSincTable(cutoff, zeroCrossings) {
    const halfWidth = zeroCrossings / cutoff;
    const size = Math.ceil(halfWidth * SINC_TABLE_RESOLUTION) + 2;
    const table = new Float64Array(size);
    const betaScale = besselI0(SINC_KAISER_BETA);
    for (let i = 0; i < size; i++) {
        const t = i / SINC_TABLE_RESOLUTION;
        if (t >= halfWidth) {
            table[i] = 0;
            continue;
        }
        const x = Math.PI * cutoff * t;
        const sinc = (i === 0) ? 1 : Math.sin(x) / x;
        const edge = t / halfWidth;
        const window = besselI0(SINC_KAISER_BETA * Math.sqrt(1 - edge * edge)) / betaScale;
        table[i] = cutoff * sinc * window;
    }
    return { table, halfWidth };
}

export function resamplePcmSinc(pcm, fromRate, toRate, options = {}) {
    const src = (pcm instanceof Float32Array) ? pcm : Float32Array.from(pcm || []);
    if (src.length === 0) return new Float32Array(0);
    if (!Number.isFinite(fromRate) || !Number.isFinite(toRate) || fromRate <= 0 || toRate <= 0) {
        return new Float32Array(src);
    }

    const ratio = toRate / fromRate;
    const outLength = Number.isFinite(options.outLength)
        ? Math.max(1, Math.round(options.outLength))
        : Math.max(1, Math.round(src.length * ratio));
    if (fromRate === toRate && outLength === src.length) return new Float32Array(src);

    const rolloff = Number.isFinite(options.rolloff) ? options.rolloff : 0.95;
    const zeroCrossings = Number.isFinite(options.zeroCrossings) ? options.zeroCrossings : 16;
    const cutoff = Math.min(1, ratio) * rolloff;
    const { table, halfWidth } = buildSincTable(cutoff, zeroCrossings);
    const tableLimit = table.length - 2;
    const step = 1 / ratio;
    const srcLength = src.length;
    const out = new Float32Array(outLength);

    for (let i = 0; i < outLength; i++) {
        const pos = i * step;
        const first = Math.ceil(pos - halfWidth);
        const last = Math.floor(pos + halfWidth);
        let acc = 0;
        let norm = 0;
        for (let n = first; n <= last; n++) {
            const d = Math.abs(pos - n) * SINC_TABLE_RESOLUTION;
            const idx = d | 0;
            if (idx > tableLimit) continue;
            const weight = table[idx] + (table[idx + 1] - table[idx]) * (d - idx);
            norm += weight;
            if (n >= 0 && n < srcLength) acc += src[n] * weight;
        }
        out[i] = (norm > 1e-9) ? acc / norm : 0;
    }

    return out;
}

export function emulateSampleRate(pcm, hostRate, targetRate, options = {}) {
    const src = (pcm instanceof Float32Array) ? pcm : Float32Array.from(pcm || []);
    if (src.length === 0) return new Float32Array(0);
    if (!Number.isFinite(hostRate) || !Number.isFinite(targetRate) || hostRate <= 0 || targetRate <= 0) {
        return new Float32Array(src);
    }
    if (targetRate >= hostRate) return new Float32Array(src);

    const decimated = resamplePcmSinc(src, hostRate, targetRate, options);
    return resamplePcmSinc(decimated, targetRate, hostRate, { ...options, outLength: src.length });
}

export function vmifyPcm(pcm, sampleRate, options = {}) {
    if (!(pcm instanceof Float32Array) || pcm.length === 0) {
        return pcm;
    }

    const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44100;
    const nyquist = sr / 2;
    if (nyquist < 5000) return pcm;

    let intensity = Number.isFinite(options.intensity) ? options.intensity : 1;
    if (intensity < 0) intensity = 0;
    else if (intensity > 3) intensity = 3;

    const drive = 3.16;
    const driven = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) {
        driven[i] = Math.tanh(pcm[i] * drive);
    }

    const freq = Math.min(4000, nyquist * 0.8);
    const w0 = 2 * Math.PI * freq / sr;
    const cos0 = Math.cos(w0);
    const alp = Math.sin(w0) / (2 * 0.707);
    const norm = 1 / (1 + alp);
    const b0 = ((1 + cos0) / 2) * norm;
    const b1 = -(1 + cos0) * norm;
    const b2 = b0;
    const a1 = (-2 * cos0) * norm;
    const a2 = (1 - alp) * norm;

    let s1x1 = 0, s1x2 = 0, s1y1 = 0, s1y2 = 0;
    let s2x1 = 0, s2x2 = 0, s2y1 = 0, s2y2 = 0;

    const hfGain = 1.41 * intensity;
    const out = new Float32Array(pcm.length);
    let peak = 0;

    for (let i = 0; i < pcm.length; i++) {
        const x0 = driven[i];
        const y0 = b0 * x0 + b1 * s1x1 + b2 * s1x2 - a1 * s1y1 - a2 * s1y2;
        s1x2 = s1x1; s1x1 = x0;
        s1y2 = s1y1; s1y1 = y0;

        const y1 = b0 * y0 + b1 * s2x1 + b2 * s2x2 - a1 * s2y1 - a2 * s2y2;
        s2x2 = s2x1; s2x1 = y0;
        s2y2 = s2y1; s2y1 = y1;

        out[i] = pcm[i] + y1 * hfGain;
        const abs = out[i] < 0 ? -out[i] : out[i];
        if (abs > peak) peak = abs;
    }

    if (peak > 0.9441) {
        const g = 0.9441 / peak;
        for (let i = 0; i < out.length; i++) out[i] *= g;
    }

    return out;
}

function indexToLineCol(s, idx) {
    let line = 1, col = 1;
    for (let i = 0; i < idx; i++) {
        if (s[i] === "\n") { line++; col = 1; }
        else col++;
    }
    return { line, col };
}

export function findLikelyXmlMismatch(xml) {
    const stack = [];
    const len = xml.length;

    let i = 0;
    while (i < len) {
        const lt = xml.indexOf("<", i);
        if (lt === -1) break;

        i = lt;

        if (i + 1 >= len) break;

        const gt = xml.indexOf(">", i + 1);
        if (gt === -1) {
            return { type: "unterminated-tag", index: i, ...indexToLineCol(xml, i) };
        }

        const raw = xml.slice(i + 1, gt).trim();

        if (raw.startsWith("?") || raw.startsWith("!")) {
            i = gt + 1;
            continue;
        }

        const isClose = raw.startsWith("/");
        const isSelfClose = raw.endsWith("/");

        if (isClose) {
            const name = raw.slice(1).trim().split(/\s+/)[0];
            const top = stack[stack.length - 1];

            if (!top) {
                return { type: "unexpected-close", name, index: i, ...indexToLineCol(xml, i) };
            }
            if (top.name !== name) {
                return {
                    type: "mismatched-close",
                    got: name,
                    expected: top.name,
                    closeIndex: i,
                    closeLineCol: indexToLineCol(xml, i),
                    openIndex: top.index,
                    ...indexToLineCol(xml, top.index),
                };
            }
            stack.pop();
        } else if (!isSelfClose) {
            const name = raw.split(/\s+/)[0];
            stack.push({ name, index: i });
        }

        i = gt + 1;
    }

    if (stack.length) {
        const top = stack[stack.length - 1];
        return {
            type: "unexpected-eof",
            expectedClose: top.name,
            openIndex: top.index,
            ...indexToLineCol(xml, top.index),
        };
    }

    return null;
}

function customAlertDiv(message) {
    const alertDiv = document.createElement("div");
    alertDiv.style.position = "fixed";
    alertDiv.style.top = "50%";
    alertDiv.style.left = "50%";
    alertDiv.style.transform = "translate(-50%, -50%)";
    alertDiv.style.backgroundColor = "#050505";
    alertDiv.style.border = "2px solid #f5f5f5";
    alertDiv.style.padding = "20px";
    alertDiv.style.zIndex = "10000";
    alertDiv.style.maxWidth = "80%";
    alertDiv.style.maxHeight = "80%";
    alertDiv.style.overflowY = "auto";
    alertDiv.style.fontFamily = "Hack, monospace";
    alertDiv.style.color = "#f5f5f5";
    alertDiv.innerText = message;

    const closeButton = document.createElement("button");
    closeButton.innerText = "Close";
    closeButton.style.marginTop = "10px";
    closeButton.onclick = () => {
        document.body.removeChild(alertDiv);
    };
    alertDiv.appendChild(closeButton);

    document.body.appendChild(alertDiv);
}

export function validateTtsText(voiceBackendMap, voice, text) {
    const requiredBackend = Object.keys(voiceBackendMap).find(backend => voiceBackendMap[backend].includes(voice));
    const normalizedBackend = requiredBackend ? requiredBackend.toLowerCase() : "";
    let ttsText = text;
    const usesBalPhonemes = /<\s*\/?\s*(silence|pron|phoneme)/i.test(ttsText);
    const usesVtmlTags = /<\s*\/?\s*vtml/i.test(ttsText);
    const usesDtPhonemes = /\[:phoneme/i.test(ttsText);

    if (normalizedBackend.includes("bal")) {
        if (usesVtmlTags || usesDtPhonemes) {
            alert("BAL backend cannot include VT or DT phoneme markup.");
            return false;
        }

        if (usesBalPhonemes && !/<(silence|pron|phoneme).*/i.test(ttsText)) {
            alert("TTS Text contains invalid BAL phonemes or formatting.");
            return false;
        }

        if (ttsText.match(/“|”/)) {
            ttsText = ttsText.replace(/“|”/g, '"');
            window.ttsText = ttsText;
            return true;
        }
    }
    else if (normalizedBackend.includes("vt")) {
        if (usesBalPhonemes || usesDtPhonemes) {
            alert("VT backend cannot include BAL or DT phoneme markup.");
            return false;
        }

        if (usesVtmlTags && !/<vtml.*/i.test(ttsText)) {
            alert("TTS Text contains invalid VT phonemes or formatting.");
            return false;
        }

        if (ttsText.match(/“|”/)) {
            ttsText = ttsText.replace(/“|”/g, '"');
            window.ttsText = ttsText;
            return true;
        }
    }
    else if (normalizedBackend.includes("dt")) {
        if (usesBalPhonemes || usesVtmlTags) {
            alert("DT backend cannot include BAL or VT phoneme markup.");
            return false;
        }

        if (usesDtPhonemes && !/\[:phoneme on].*/i.test(ttsText)) {
            alert("TTS Text contains invalid DT phonemes or formatting.");
            return false;
        }
    }
    else if (!normalizedBackend.includes("bal") && !normalizedBackend.includes("vt") && !normalizedBackend.includes("dt")) {
        if (usesBalPhonemes || usesVtmlTags || usesDtPhonemes) {
            alert("Selected TTS voice backend does not support BAL, VT, or DT phoneme markup.");
            return false;
        }
    }
    return true;
}

export async function validateMarkupAndText(voiceBackendMap, voice, text) {
    const isValidTextForBackend = await validateTtsText(voiceBackendMap, voice, text);
    if (!isValidTextForBackend) {
        return false;
    }
    else {
        let ttsText = text;
        const err = findLikelyXmlMismatch(ttsText);
        const context = 50;
        if (err) {
            console.log(err);
            let substring = "";
            substring = ttsText.slice(err.col - context, err.col + context).replace(/\n/g, " ");
            let message = `Announcement text contains malformed XML/markup at line ${err.line}, column ${err.col}.\n\n${substring}\n${"-".repeat(context)}^${"-".repeat(context - 1)}\n\nMake sure all XML tags are properly opened and closed or are self-closing.\n`;
            customAlertDiv(message);
            return false;
        }
        return true;
    }
}

export function createNanoTtsEngine(config = {}) {
    const {
        reportStatus = () => {},
        decodeBlob,
        readyStatus = null,
        workerUrl = NANO_TTS_WORKER_URL,
        language = NANO_TTS_LANGUAGE,
        volume = NANO_TTS_VOLUME,
    } = config;

    const state = {
        worker: null,
        ready: false,
        queue: [],
        currentJob: null,
    };

    const flushQueue = (error) => {
        while (state.queue.length) {
            const job = state.queue.shift();
            job.reject(error);
        }
    };

    const startNextJob = () => {
        if (!state.worker || !state.ready) return;
        if (state.currentJob || !state.queue.length) return;
        const job = state.queue.shift();
        state.currentJob = job;
        state.worker.postMessage({
            lang: job.lang || language,
            volume: `${job.volume ?? volume}`,
            text: job.text,
        });
    };

    const processBlob = async (blob) => {
        const job = state.currentJob;
        if (!job) return;
        try {
            const result = await decodeBlob(blob);
            job.resolve(result);
        } catch (err) {
            job.reject(err);
        } finally {
            state.currentJob = null;
            startNextJob();
        }
    };

    const handleWorkerError = (message, fatal = false) => {
        const error = message instanceof Error ? message : new Error(message || 'NanoTTS error');
        reportStatus(error.message, "ERROR");
        if (state.currentJob) {
            state.currentJob.reject(error);
            state.currentJob = null;
        }
        if (fatal) {
            if (state.worker) {
                state.worker.terminate();
            }
            state.worker = null;
            state.ready = false;
            flushQueue(error);
        } else {
            startNextJob();
        }
    };

    const handleWorkerMessage = (event) => {
        const data = event?.data || {};
        if (data.type === "ready") {
            state.ready = true;
            if (readyStatus) reportStatus(readyStatus, "LOG");
            startNextJob();
            return;
        }
        if (data.type === "progress") {
            if (data.error) {
                handleWorkerError(data.error);
            } else if (data.data) {
                reportStatus(data.data, "LOG");
            }
            return;
        }
        if (data.error) {
            handleWorkerError(data.error);
            return;
        }
        if (data.blob) {
            processBlob(data.blob);
        }
    };

    const ensureWorker = () => {
        if (!window.Worker) {
            throw new Error('NanoTTS requires Web Worker support in this browser.');
        }
        if (state.worker) return state.worker;
        let worker;
        try {
            worker = new Worker(workerUrl, { type: 'classic' });
        } catch (err) {
            worker = new Worker(workerUrl);
        }
        worker.addEventListener('message', handleWorkerMessage);
        worker.addEventListener('error', (event) => handleWorkerError(event?.message || 'NanoTTS worker error', true));
        worker.addEventListener('messageerror', () => handleWorkerError('NanoTTS worker message error', true));
        state.worker = worker;
        state.ready = false;
        return worker;
    };

    const synth = (text) => {
        ensureWorker();
        return new Promise((resolve, reject) => {
            state.queue.push({
                text,
                resolve,
                reject,
                lang: language,
                volume,
            });
            startNextJob();
        });
    };

    return { synth, ensureWorker, state };
}

export function createWasmVoiceWorkerEngine(config = {}) {
    const { workerUrl, readyStatus = null } = config;
    let reportStatus = typeof config.reportStatus === 'function' ? config.reportStatus : () => {};
    let onProgress = typeof config.onProgress === 'function' ? config.onProgress : () => {};

    const state = {
        worker: null,
        ready: false,
        queue: [],
        currentJob: null,
    };

    const failAll = (error) => {
        if (state.currentJob) {
            state.currentJob.reject(error);
            state.currentJob = null;
        }
        while (state.queue.length) {
            state.queue.shift().reject(error);
        }
    };

    const teardown = (error) => {
        if (state.worker) {
            state.worker.terminate();
            state.worker = null;
        }
        state.ready = false;
        onProgress(null);
        failAll(error);
    };

    const pump = () => {
        if (!state.worker || !state.ready || state.currentJob || !state.queue.length) return;
        const job = state.queue.shift();
        state.currentJob = job;
        state.worker.postMessage({
            type: 'synth',
            text: job.text,
            voice: job.voice || null,
            rate: job.rate ?? null,
            pitch: job.pitch ?? null,
        });
    };

    const handleMessage = (event) => {
        const data = event?.data || {};
        if (data.type === 'download') {
            onProgress({ loaded: data.loaded, total: data.total, label: data.label });
            return;
        }
        if (data.type === 'progress') {
            onProgress(null);
            if (data.data) reportStatus(data.data, 'LOG');
            return;
        }
        if (data.type === 'ready') {
            onProgress(null);
            state.ready = true;
            if (readyStatus) reportStatus(readyStatus, 'LOG');
            pump();
            return;
        }
        if (data.type === 'audio') {
            const job = state.currentJob;
            state.currentJob = null;
            if (job) job.resolve({ pcm: new Float32Array(data.pcm), sampleRate: data.sampleRate });
            pump();
            return;
        }
        if (data.type === 'synth-error') {
            const job = state.currentJob;
            state.currentJob = null;
            if (job) job.reject(new Error(data.error || 'Synthesis failed'));
            pump();
            return;
        }
        if (data.type === 'fatal') {
            const error = new Error(data.error || 'Voice engine failed to load');
            reportStatus(error.message, 'ERROR');
            teardown(error);
        }
    };

    const ensureWorker = () => {
        if (!window.Worker) {
            throw new Error('This voice requires Web Worker support in this browser.');
        }
        if (state.worker) return state.worker;
        let worker;
        try {
            worker = new Worker(workerUrl, { type: 'classic' });
        } catch (err) {
            worker = new Worker(workerUrl);
        }
        worker.addEventListener('message', handleMessage);
        worker.addEventListener('error', (event) => {
            const message = event?.message || 'Voice worker error';
            reportStatus(message, 'ERROR');
            teardown(new Error(message));
        });
        worker.addEventListener('messageerror', () => teardown(new Error('Voice worker message error')));
        state.worker = worker;
        state.ready = false;
        return worker;
    };

    const synth = (text, opts = {}) => {
        if (typeof opts.reportStatus === 'function') reportStatus = opts.reportStatus;
        if (typeof opts.onProgress === 'function') onProgress = opts.onProgress;
        ensureWorker();
        return new Promise((resolve, reject) => {
            state.queue.push({
                text,
                resolve,
                reject,
                voice: opts.voice || null,
                rate: opts.rate ?? null,
                pitch: opts.pitch ?? null,
            });
            pump();
        });
    };

    return { synth, ensureWorker, state };
}

let __spfyEngine = null;
export function getSpfyEngine() {
    if (!__spfyEngine) {
        __spfyEngine = createWasmVoiceWorkerEngine({
            workerUrl: SPFY_WORKER_URL,
            readyStatus: 'Speechify engine ready.',
        });
    }
    return __spfyEngine;
}

export const SPFY_DEFAULT_VOICE = 'tom';

export function parseSpfyVoiceId(value) {
    const normalized = ('' + (value || '')).trim().toLowerCase();
    if (normalized === 'spfy') return SPFY_DEFAULT_VOICE;
    if (normalized.startsWith('spfy:')) return normalized.slice(5) || SPFY_DEFAULT_VOICE;
    return null;
}

let __acuEngine = null;
export function getAcuEngine() {
    if (!__acuEngine) {
        __acuEngine = createWasmVoiceWorkerEngine({
            workerUrl: ACU_WORKER_URL,
            readyStatus: 'AcuVoice ready.',
        });
    }
    return __acuEngine;
}

export const ESPEAK_DEFAULT_VOICE = 'en-us';

export const ESPEAK_VOICES = Object.freeze([
    { id: 'en-us', label: 'English (US)' },
    { id: 'en-us+m3', label: 'English (US), male 3' },
    { id: 'en-us+f2', label: 'English (US), female 2' },
    { id: 'en-us+whisper', label: 'English (US), whisper' },
    { id: 'en-us+croak', label: 'English (US), croak' },
    { id: 'en-us+klatt', label: 'English (US), Klatt formant' },
    { id: 'en', label: 'English (UK)' },
    { id: 'es-419', label: 'Spanish (Latin America)' },
    { id: 'fr', label: 'French' },
]);

const ESPEAK_VOICE_IDS = new Set(ESPEAK_VOICES.map(voice => voice.id));

export function parseEspeakVoiceId(value) {
    const normalized = ('' + (value || '')).trim().toLowerCase();
    if (normalized === 'espeak') return ESPEAK_DEFAULT_VOICE;
    if (!normalized.startsWith('espeak:')) return null;
    const id = normalized.slice(7);
    if (!id) return ESPEAK_DEFAULT_VOICE;
    return ESPEAK_VOICE_IDS.has(id) ? id : ESPEAK_DEFAULT_VOICE;
}

export function espeakRateFromSlider(value) {
    const slider = Number(value);
    if (!Number.isFinite(slider) || slider === 0) return 175;
    return Math.round(slider < 0 ? 175 + slider * 9.5 : 175 + slider * 27.5);
}

export function espeakPitchFromSlider(value) {
    const slider = Number(value);
    if (!Number.isFinite(slider) || slider === 0) return 50;
    return Math.round(slider < 0 ? 50 + slider * 5 : 50 + slider * 4.9);
}

let __espeakEngine = null;
export function getEspeakEngine() {
    if (!__espeakEngine) {
        __espeakEngine = createWasmVoiceWorkerEngine({
            workerUrl: ESPEAK_WORKER_URL,
            readyStatus: 'eSpeak NG ready.',
        });
    }
    return __espeakEngine;
}

export function bindSliderNumberPair(config = {}) {
    const { sliderId, numberId, resetId = null, defaultValue = 0 } = config;

    const slider = document.getElementById(sliderId);
    const number = document.getElementById(numberId);
    if (!slider || !number) return null;

    const min = Number(slider.min);
    const max = Number(slider.max);
    const fallback = Number.isFinite(Number(defaultValue)) ? Number(defaultValue) : 0;
    let syncing = false;

    const clamp = (value) => Math.min(max, Math.max(min, Math.round(value)));

    const mirrorToNumber = () => {
        if (syncing) return;
        number.value = slider.value;
    };

    const commit = (value) => {
        const next = String(clamp(value));
        if (slider.value === next) return;
        syncing = true;
        slider.value = next;
        slider.dispatchEvent(new Event('change', { bubbles: true }));
        syncing = false;
    };

    for (const eventName of ['input', 'change']) {
        slider.addEventListener(eventName, mirrorToNumber);
    }

    number.addEventListener('input', () => {
        const raw = number.value;
        if (raw === '' || raw === '-') return;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed) || parsed < min || parsed > max) return;
        commit(parsed);
    });

    number.addEventListener('change', () => {
        const parsed = Number(number.value);
        commit(Number.isFinite(parsed) && number.value !== '' ? parsed : fallback);
        number.value = slider.value;
    });

    if (resetId) {
        const reset = document.getElementById(resetId);
        if (reset) {
            reset.addEventListener('click', () => {
                commit(fallback);
                number.value = slider.value;
            });
        }
    }

    number.value = slider.value;
    return { slider, number };
}

export const TTS_BACKEND_URL = 'https://wagspuzzle.space/tools/eas-tts/index.php?handler=toolkit';
export const TTS_BACKEND_ASSET_BASE = 'https://wagspuzzle.space/tools/eas-tts/';

export class TtsRequestError extends Error {
    constructor(message, kind = 'request') {
        super(message);
        this.name = 'TtsRequestError';
        this.kind = kind;
    }
}

export function resolveVoiceBackend(voiceBackendMap, voiceId) {
    if (!voiceBackendMap || !voiceId) return 'Unknown';
    const backend = Object.keys(voiceBackendMap)
        .find(name => Array.isArray(voiceBackendMap[name]) && voiceBackendMap[name].includes(voiceId));
    return backend || 'Unknown';
}

export function backendSupportsProsody(backend) {
    const normalized = ('' + (backend || '')).toLowerCase();
    return normalized.includes('bal') || normalized.includes('vt');
}

export function backendSupportsVolumeBoost(backend) {
    return ('' + (backend || '')).toLowerCase().includes('vt');
}

function prosodyNumber(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
}

function sapiScale(value) {
    return Math.min(10, Math.max(-10, Math.round(prosodyNumber(value))));
}

function vtSpeedPitchScale(value) {
    return Math.min(200, Math.max(0, Math.round(prosodyNumber(value) * 10 + 100)));
}

function vtVolumeScale(value) {
    const slider = prosodyNumber(value);
    const scaled = slider < 0 ? 100 + slider * 9.9 : 100 + slider * 40;
    return Math.min(500, Math.max(1, Math.round(scaled)));
}

function balVolumeScale(value) {
    const slider = prosodyNumber(value);
    const scaled = slider < 0 ? 100 + slider * 9.9 : 100;
    return Math.min(100, Math.max(1, Math.round(scaled)));
}

export const TTS_PROSODY_SCALES = Object.freeze({
    sapi: sapiScale,
    vtSpeedPitch: vtSpeedPitchScale,
    vtVolume: vtVolumeScale,
    balVolume: balVolumeScale,
});

export function ttsVolumeGain(backend, volume) {
    const slider = prosodyNumber(volume);
    if (slider === 0) return 1;
    if (!backendSupportsProsody(backend)) return 1;
    const scaled = backendSupportsVolumeBoost(backend) ? vtVolumeScale(slider) : balVolumeScale(slider);
    return scaled / 100;
}

export function readTtsProsodyControls(suffix = '') {
    const read = (id) => {
        const element = document.getElementById(id + suffix);
        return element ? element.value : '0';
    };
    return {
        rate: read('ttsRate'),
        pitch: read('ttsPitch'),
        volume: read('ttsVolume'),
    };
}

export function applyTtsProsodyMarkup(text, backend, prosody = {}) {
    const normalized = ('' + (backend || '')).toLowerCase();
    const isBal = normalized.includes('bal');
    const isVt = normalized.includes('vt');
    if (!isBal && !isVt) return text;

    const rate = prosodyNumber(prosody.rate);
    const pitch = prosodyNumber(prosody.pitch);
    const volume = prosodyNumber(prosody.volume);

    let out = text;
    if (isBal) {
        if (rate !== 0) out = `<rate absspeed="${sapiScale(rate)}">${out}</rate>`;
        if (pitch !== 0) out = `<pitch absmiddle="${sapiScale(pitch)}">${out}</pitch>`;
        const balVolume = balVolumeScale(volume);
        if (volume !== 0 && balVolume !== 100) out = `<volume level="${balVolume}">${out}</volume>`;
        return out;
    }

    if (rate !== 0) out = `<vtml_speed value="${vtSpeedPitchScale(rate)}">${out}</vtml_speed>`;
    if (pitch !== 0) out = `<vtml_pitch value="${vtSpeedPitchScale(pitch)}">${out}</vtml_pitch>`;
    const vtVolume = vtVolumeScale(volume);
    if (volume !== 0 && vtVolume !== 100) out = `<vtml_volume value="${vtVolume}">${out}</vtml_volume>`;
    return out;
}

function ttsPayloadToArrayBuffer(payload) {
    if (payload instanceof ArrayBuffer) return Promise.resolve(payload);
    if (payload instanceof Blob) return payload.arrayBuffer();
    if (typeof payload !== 'string') {
        return Promise.reject(new TtsRequestError('Unsupported payload type', 'decode'));
    }

    const withoutPrefix = payload.replace(/^data:audio\/[\w.+-]+;base64,/, '');
    const bytesFrom = (source, mask) => {
        const buffer = new ArrayBuffer(source.length);
        const bytes = new Uint8Array(buffer);
        for (let i = 0; i < source.length; i++) {
            bytes[i] = mask ? source.charCodeAt(i) & 0xff : source.charCodeAt(i);
        }
        return buffer;
    };

    try {
        return Promise.resolve(bytesFrom(atob(withoutPrefix.replace(/\s/g, '')), false));
    } catch (error) {
        try {
            return Promise.resolve(bytesFrom(withoutPrefix, true));
        } catch {
            return Promise.reject(new TtsRequestError('Could not read the audio payload', 'decode'));
        }
    }
}

async function decodeTtsArrayBuffer(arrayBuffer) {
    const audioContext = new (window.AudioContext || window.webkitAudioContext)();
    try {
        const decode = audioContext.decodeAudioData.bind(audioContext);
        return await (decode.length > 1
            ? new Promise((resolve, reject) => decode(arrayBuffer, resolve, reject))
            : decode(arrayBuffer));
    } finally {
        if (typeof audioContext.close === 'function') {
            audioContext.close().catch(() => { });
        }
    }
}

async function ttsAudioFromHtmlResponse(response) {
    const responseText = new TextDecoder('utf-8').decode(response);
    const jsonMatch = responseText.match(/<span id="jsonErrorMsg">(.*)</i);
    if (jsonMatch && jsonMatch[1]) {
        const cleaned = jsonMatch[1].replace(/.*Exact error: (.*)/, '$1');
        throw new TtsRequestError(cleaned !== '' ? cleaned : jsonMatch[1], 'server');
    }

    const audioMatch = responseText.match(/id="downloadlink"><a href="(.*)" download/i);
    if (!audioMatch || !audioMatch[1]) {
        throw new TtsRequestError('No audio found in the response', 'empty');
    }

    const audioResponse = await fetch(TTS_BACKEND_ASSET_BASE + audioMatch[1]);
    return decodeTtsArrayBuffer(await audioResponse.arrayBuffer());
}

let remoteTtsFeatures = null;
let pronunciationRepository = null;

export function getRemoteTtsFeatures() {
    return remoteTtsFeatures;
}

export function setRemoteTtsFeatures(features) {
    remoteTtsFeatures = isObject(features) ? features : null;
    pronunciationRepository?.invalidate();
}

export function getPronunciationRepository() {
    if (!pronunciationRepository) {
        pronunciationRepository = createPronunciationRepository({
            bundledBase: new URL('../nwr-pronunciation/', import.meta.url).href,
            apiUrl: TTS_BACKEND_URL,
            remoteEnabled: () => isObject(remoteTtsFeatures?.pronunciation),
        });
    }
    return pronunciationRepository;
}

export async function planTtsPronunciation({ text, voice, backend = '', prosody = null, pronunciation } = {}) {
    const unchanged = { text, prosody, fields: {}, summary: null, applied: false };
    if (pronunciation === false || !('' + (backend || '')).toLowerCase().includes('vt')) return unchanged;
    try {
        const repository = getPronunciationRepository();
        const index = await repository.loadIndex();
        if (!isEligibleVoice(voice, backend, index.voices)) return unchanged;
        const selection = isObject(pronunciation)
            ? { enabled: pronunciation.enabled !== false, source: pronunciation.source || '', ttsReady: pronunciation.ttsReady === true }
            : readSelection();
        const context = await repository.resolveContext(selection, readPersonal());
        const plan = planRemoteSpeech({ text, voice, backend, prosody: prosody || {}, context, features: remoteTtsFeatures, ttsReady: selection.ttsReady === true });
        return plan.applied ? plan : unchanged;
    } catch (error) {
        console.warn('[TTS] Pronunciation overrides skipped:', error);
        return unchanged;
    }
}

export async function fetchRemoteTtsAudio({ text, voice, overrideTZ = 'UTC', backend = '', prosody = null, pronunciation, extraFields = null } = {}) {
    const plan = await planTtsPronunciation({ text, voice, backend, prosody, pronunciation });
    const marked = plan.prosody ? applyTtsProsodyMarkup(plan.text, backend, plan.prosody) : plan.text;
    const spoken = /vt|bal/.test(('' + (backend || '')).toLowerCase()) ? normalizeMarkupTags(marked) : marked;

    const params = new URLSearchParams();
    params.append('text', spoken);
    params.append('voice', voice);
    params.append('useOverrideTZ', overrideTZ ?? 'UTC');
    for (const [field, value] of Object.entries(plan.fields)) params.append(field, String(value));
    if (isObject(extraFields)) {
        for (const [field, value] of Object.entries(extraFields)) params.append(field, String(value));
    }

    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', TTS_BACKEND_URL, true);
        xhr.responseType = 'arraybuffer';
        xhr.setRequestHeader('Accept', '*/*');
        xhr.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded');

        const succeed = (buffer) => {
            if (!buffer) {
                reject(new TtsRequestError('The response contained no audio', 'empty'));
                return;
            }
            resolve({ pcm: buffer.getChannelData(0), sampleRate: buffer.sampleRate, pronunciation: plan.summary });
        };

        const fail = (error) => {
            reject(error instanceof TtsRequestError
                ? error
                : new TtsRequestError((error && error.message) || 'TTS request failed', 'decode'));
        };

        xhr.onload = () => {
            const contentType = xhr.getResponseHeader('Content-Type') || '';

            if (xhr.status >= 200 && xhr.status < 300 && contentType.startsWith('audio/wav')) {
                if (typeof window.updateTTSRequestsCounter === 'function') {
                    window.updateTTSRequestsCounter();
                }
                ttsPayloadToArrayBuffer(xhr.response ?? xhr.responseText)
                    .then(decodeTtsArrayBuffer)
                    .then(succeed)
                    .catch(fail);
                return;
            }

            if (contentType.startsWith('application/json')) {
                let message = 'The TTS service returned an error';
                try {
                    const parsed = JSON.parse(new TextDecoder('utf-8').decode(xhr.response));
                    if (parsed && parsed.error) message = parsed.error;
                } catch { /* keep the generic message */ }
                reject(new TtsRequestError(message, 'server'));
                return;
            }

            ttsAudioFromHtmlResponse(xhr.response).then(succeed).catch(fail);
        };

        xhr.onerror = () => {
            reject(new TtsRequestError(`Network error: ${xhr.status} ${xhr.statusText}`, 'network'));
        };

        xhr.send(params.toString());
    });
}

export function createTtsTextEditor(config = {}) {
    const {
        textareaId,
        ariaLabel,
        theme,
        width = '27vw',
        height = '15rem',
        onChange = null,
    } = config;

    if (!window.CodeMirror) return null;
    const textarea = document.getElementById(textareaId);
    if (!textarea) return null;

    const editor = window.CodeMirror.fromTextArea(textarea, {
        lineNumbers: true,
        mode: 'text/xml',
        matchBrackets: true,
        theme,
        lineWrapping: true,
    });

    editor.getInputField().setAttribute('aria-label', ariaLabel);
    editor.setSize(width, height);

    const wrapper = editor.getWrapperElement();
    wrapper.classList.add('ttsText', 'ttsText--editor');

    editor.on('change', () => {
        editor.save();
        if (onChange) onChange(editor);
    });

    if (editor.getOption('inputStyle') === 'contenteditable') passTextTouchesToBrowser(editor);

    return editor;
}

function passTextTouchesToBrowser(editor) {
    let lastTouch = 0;
    const inText = (e) => !!(e.target && e.target.closest && e.target.closest('.CodeMirror-code'));
    editor.on('touchstart', (_cm, e) => {
        if (!inText(e)) return;
        lastTouch = Date.now();
        e.codemirrorIgnore = true;
    });
    editor.on('mousedown', (_cm, e) => {
        if (inText(e) && Date.now() - lastTouch < 1000) e.codemirrorIgnore = true;
    });
    editor.on('dblclick', (_cm, e) => {
        if (inText(e)) e.codemirrorIgnore = true;
    });
}

let __piperLoading = null;
let __piperReady = false;
let __piperFetchPatched = false;

export function ensurePiperLoaded(config = {}) {
    const {
        reportStatus = () => {},
        voice = PIPER_DEFAULT_VOICE,
        bundleUrl = PIPER_BUNDLE_URL,
        wasmBase = PIPER_ORT_WASM_BASE,
    } = config;

    const mirror = (typeof window !== 'undefined' && window.__EAS_REMOTE_BASE__) || '';
    const pageBase = (typeof document !== 'undefined' && document.baseURI) || (typeof location !== 'undefined' ? location.href : '');
    const toAbs = (u) => {
        if (!u) return u;
        if (/^https?:\/\//i.test(u)) return u;
        const rel = String(u).replace(/^\.?\//, '');
        if (mirror) return mirror + rel;
        try { return new URL(rel, pageBase).href; } catch (_) { return u; }
    };
    const wasmBaseFinal = toAbs(wasmBase);
    const voiceFinal = { ...voice, modelUrl: toAbs(voice.modelUrl), configUrl: toAbs(voice.configUrl) };

    return (async () => {
        if (__piperReady) return;

        if (!__piperLoading) {
            __piperLoading = new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = bundleUrl;
                s.async = true;
                s.onload = resolve;
                s.onerror = reject;
                document.head.appendChild(s);
            });
        }
        await __piperLoading;

        if (window.ort?.env?.wasm) {
            window.ort.env.wasm.wasmPaths = wasmBaseFinal;
        }

        if (!__piperFetchPatched) {
            const HF_URL_HINT = '/rhasspy/piper-voices/resolve';
            const origFetch = window.fetch.bind(window);
            window.fetch = async (input, init) => {
                const url = typeof input === 'string' ? input : (input?.url || '');
                if (url.includes(HF_URL_HINT) || /voices(\.json)?$/.test(url)) {
                    const manifest = {};
                    manifest[voiceFinal.id] = { model: voiceFinal.modelUrl, config: voiceFinal.configUrl };
                    return new Response(new Blob([JSON.stringify(manifest)], { type: 'application/json' }), { status: 200 });
                }
                return origFetch(input, init);
            };
            __piperFetchPatched = true;
        }

        if (window.PiperTTS?.init) {
            await window.PiperTTS.init({ voiceId: voiceFinal.id, warmup: false, onnxWasm: wasmBaseFinal });
        }

        let lastError = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                if (window.PiperTTS?.pcmFor) {
                    await window.PiperTTS.pcmFor('test', voiceFinal.id, 22050);
                } else if (window.PiperTTS?.synthToWavBlob) {
                    await window.PiperTTS.synthToWavBlob('test');
                }
                __piperReady = true;
                return;
            } catch (e) {
                lastError = e;
                await new Promise((r) => setTimeout(r, 500));
            }
        }
        reportStatus('PiperTTS: warm-up failed, please try again.', "ERROR");
        throw lastError;
    })();
}

export async function getPiperPcm(text, targetRate, config = {}) {
    const {
        ensureLoaded = null,
        reportStatus = () => {},
        voiceId = PIPER_DEFAULT_VOICE_ID,
    } = config;

    if (!text || !text.trim()) return null;

    if (ensureLoaded) await ensureLoaded();

    reportStatus("Generating local TTS audio... this may take a while, especially if your text is longer than a few sentences.");

    if (window.PiperTTS?.pcmFor) {
        return new Float32Array(await window.PiperTTS.pcmFor(text, voiceId, targetRate));
    }

    let wavBlob = null;

    if (window.PiperTTS?.synthToWavBlob) {
        wavBlob = await window.PiperTTS.synthToWavBlob(text);
    }

    else {
        reportStatus('PiperTTS: no synthToWavBlob/pcmFor found.', "WARN");
        return null;
    }

    if (window.wavefile?.WaveFile) {
        const WaveFile = window.wavefile.WaveFile;
        const ab = await wavBlob.arrayBuffer();
        let w = new WaveFile(new Uint8Array(ab));

        if (w.fmt.sampleRate !== targetRate) {
            w.toSampleRate(targetRate, { algorithm: 'sinc' });
        }

        w.toBitDepth('32f');
        const f64 = w.getSamples();
        return new Float32Array(f64);
    }

    if (window.PiperTTS?.wavBlobToPcm) {
        const { pcm, sampleRate } = await window.PiperTTS.wavBlobToPcm(wavBlob);
        return resamplePcm(pcm, sampleRate, targetRate);
    }

    reportStatus('No decoder for WAV to PCM.', "WARN");
    return null;
}

export async function populateRemoteVoiceList(config = {}) {
    const {
        selectElement,
        voiceBackendMap,
        reportError = () => {},
        url = REMOTE_VOICE_LIST_URL,
    } = config;

    if (!selectElement) return false;

    try {
        const response = await fetch(url);
        const data = await response.json();
        if (isObject(data.features)) setRemoteTtsFeatures(data.features);

        for (const [voiceId, voiceName] of Object.entries(data.voices)) {
            if (voiceName.toLowerCase().includes("emnet")) {
                const option = document.createElement("option");
                option.value = voiceId;
                option.textContent = "[EMNet] EMNet (uses generated headers as input)";
                selectElement.appendChild(option);
            }

            else {
                const backendMatch = voiceName.match(/\[(.*?)\]/);
                let backend = backendMatch ? backendMatch[1] : "Unknown";

                if (voiceName.toLowerCase().includes("bal/spfy")) {
                    backend = "BAL";
                }

                if (!voiceBackendMap[backend]) {
                    voiceBackendMap[backend] = [];
                }

                voiceBackendMap[backend].push(voiceId);
                const option = document.createElement("option");
                option.value = voiceId;
                option.textContent = voiceName;
                selectElement.appendChild(option);
            }
        }

        return true;
    }

    catch (error) {
        console.error("Error fetching voice list:", error);
        reportError(error);
        return false;
    }
}

const SPFY_LANGUAGE_LABELS = {
    'en-US': 'English',
    'en-GB': 'British English',
    'es-MX': 'Spanish',
    'es-ES': 'Castilian Spanish',
    'fr-CA': 'Canadian French',
    'fr-FR': 'French',
};

function spfyLanguageLabel(lang) {
    const tag = ('' + (lang || '')).trim();
    if (!tag) return '';
    if (SPFY_LANGUAGE_LABELS[tag]) return SPFY_LANGUAGE_LABELS[tag];

    try {
        const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(tag);
        if (name && name !== tag) return name;
    }

    catch (error) { }

    return tag;
}

// `variant` is one of spfyVoiceVariants(voice): the voice's 16 kHz bank and/or
// its Speechify 2 selection model ("CRS Mode" to users), each a separate entry
// and download.
function spfyVoiceOptionLabel(voice, variant = null) {
    const language = spfyLanguageLabel(voice.lang);
    const plain = !variant || (variant.khz === 8 && !variant.s2m);
    const bytes = plain ? Number(voice.totalBytes) : Number(variant.totalBytes);
    const megabytes = bytes > 0 ? Math.round(bytes / (1024 * 1024)) : 0;

    let rate = Number(voice.sampleRate) > 0 ? Math.round(Number(voice.sampleRate) / 1000) + 'kHz' : '8kHz';
    if (variant && variant.khz === 16) rate = '16kHz';

    let label = '[Speechify] WebAssembly (local) Speechify ' + (voice.display || voice.id) + ' - ';
    if (language) label += language + ', ';
    label += rate;
    if (variant && variant.s2m) label += ', CRS Mode';
    if (megabytes) label += ' (~' + megabytes + ' MB one-time download)';
    return label;
}

function spfyVoiceShortName(voice, variant = null) {
    const language = spfyLanguageLabel(voice.lang);
    const plain = !variant || (variant.khz === 8 && !variant.s2m);
    const bytes = plain ? Number(voice.totalBytes) : Number(variant.totalBytes);
    const megabytes = bytes > 0 ? Math.round(bytes / (1024 * 1024)) : 0;
    const parts = [voice.display || voice.id];
    if (language) parts.push(language);
    let name = parts.join(' - ');
    if (variant && variant.khz === 16) name += ', 16 kHz';
    if (variant && variant.s2m) name += ', CRS mode';
    if (megabytes) name += ' (~' + megabytes + ' MB one-time download)';
    return name;
}

let __spfyManifestPromise = null;
export function loadSpfyVoiceManifest({ force = false } = {}) {
    if (force) __spfyManifestPromise = null;

    if (!__spfyManifestPromise) {
        __spfyManifestPromise = fetch(SPFY_MANIFEST_URL, { cache: 'no-store' })
            .then((response) => {
                if (!response || !response.ok) throw new Error('HTTP ' + (response ? response.status : '?'));
                return response.json();
            })
            .then((manifest) => {
                if (!manifest || !Array.isArray(manifest.voices) || !manifest.voices.length) {
                    throw new Error('Speechify voice manifest is empty');
                }
                return manifest;
            })
            .catch((error) => {
                __spfyManifestPromise = null;
                throw error;
            });
    }

    return __spfyManifestPromise;
}

export async function populateSpfyVoiceList(config = {}) {
    const {
        selectElement,
        reportError = () => {},
    } = config;

    if (!selectElement) return false;

    const slot = selectElement.querySelector('[data-spfy-voice-slot]');

    let manifest;
    try {
        manifest = await loadSpfyVoiceManifest();
    }

    catch (error) {
        console.error("Error fetching Speechify voice manifest:", error);
        if (slot) {
            slot.textContent = '[Speechify] Voice list unavailable';
            slot.disabled = true;
        }
        reportError(error);
        return false;
    }

    const previousValue = selectElement.value;
    for (const stale of selectElement.querySelectorAll('option[data-spfy-voice]')) {
        stale.remove();
    }

    const fragment = document.createDocumentFragment();
    for (const voice of manifest.voices) {
        if (!voice || !voice.id) continue;
        let base = null;
        for (const variant of spfyVoiceVariants(voice)) {
            const option = document.createElement('option');
            option.value = 'spfy:' + variant.value;
            option.dataset.spfyVoice = variant.value;
            option.textContent = spfyVoiceOptionLabel(voice, variant);
            option.dataset.name = spfyVoiceShortName(voice, variant);
            if (base) {
                option.hidden = true;
                option.dataset.variantOf = base;
            } else {
                base = option.value;
            }
            fragment.appendChild(option);
        }
    }

    if (slot && slot.parentNode) {
        slot.parentNode.insertBefore(fragment, slot);
        slot.remove();
    }

    else {
        selectElement.appendChild(fragment);
    }

    if (previousValue && selectElement.value !== previousValue) {
        const restored = Array.from(selectElement.options).some(option => option.value === previousValue);
        if (restored) selectElement.value = previousValue;
    }

    return true;
}

let __numberWheelGuardInstalled = false;
export function installNumberInputWheelGuard() {
    if (__numberWheelGuardInstalled || typeof document === 'undefined') return;
    __numberWheelGuardInstalled = true;
    document.addEventListener('wheel', () => {
        const active = document.activeElement;
        if (active && active.tagName === 'INPUT' && active.type === 'number') {
            active.blur();
        }
    }, { passive: true, capture: true });
}

installNumberInputWheelGuard();
