import { ENDEC_MODE_OPTIONS, responseOk, getEndecModeProfile, normalizeEndecMode, saveFile, CODEMIRROR_DARK_THEME_NAME, CODEMIRROR_LIGHT_THEME_NAME, resamplePcm, resamplePcmSinc, emulateSampleRate, vmifyPcm, validateMarkupAndText, createNanoTtsEngine, createTtsTextEditor, ensurePiperLoaded, getPiperPcm, populateRemoteVoiceList, populateSpfyVoiceList, getSpfyEngine, getAcuEngine, parseSpfyVoiceId, getEspeakEngine, parseEspeakVoiceId, espeakRateFromSlider, espeakPitchFromSlider, bindSliderNumberPair, fetchRemoteTtsAudio, resolveVoiceBackend, readTtsProsodyControls, backendSupportsProsody, backendSupportsVolumeBoost, ttsVolumeGain, getPronunciationRepository, getRemoteTtsFeatures, TTS_BACKEND_URL } from './common-functions.js';
import { createSendMenu, receive, handIn, audioFile } from './handoff.js';
import { decodeAudioBlob } from './audio/decode.js';
import { bindExportControls, describeExport, exportChoices, exportFileName, loadExportPrefs, normalizeExportPrefs, renderExport, saveExportPrefs } from './audio/export.js';
import { addCustomEvent, removeCustomEvent, readCustomEvents, customEventTable, onCustomEventsChange } from './custom-events.js';
import { addCustomLocation, removeCustomLocation, readCustomLocations, customLocationName, onCustomLocationsChange } from './custom-locations.js';
import { mountPronunciationControls } from './nwr-pronunciation-ui.js';
import { bindSpfyVariantToggles, copyTtsVoiceGroup, enhanceTtsVoiceSelect, organizeTtsVoiceSelect, ttsVoiceBridgeEntries } from './tts-voice-picker.js';
import { entryKey, summarizePlan } from './nwr-pronunciation.js';
import { readSelection as readPronunciationSelection, writeSelection as writePronunciationSelection, onSelectionChange as onPronunciationSelectionChange, readPersonal as readPersonalPronunciations, readSubmissions as readPronunciationSubmissions } from './nwr-pronunciation-store.js';
import { STATUS_LABELS as PRONUNCIATION_STATUS_LABELS, checkSubmission, draftEntry as draftPronunciation, editorSnapshot, exportPersonalText as exportPersonalPronunciationText, importPersonalText as importPersonalPronunciationText, loadEditorContext, planSubmissions, removePersonalByKey, savePersonalDraft, sendSubmissions, turnOffShared, withdrawSubmission } from './nwr-pronunciation-editing.js';

if (typeof window !== 'undefined') {
    window.addEventListener('error', (event) => {
        console.error('Uncaught error:', event.message, event.filename, event.lineno, event.error);
    });

    window.addEventListener('unhandledrejection', (event) => {
        console.error('Unhandled rejection:', event.reason);
    });
}

(async function () {
    let encoderTextEditor = null;

    function initEncoderTextEditor() {
        if (encoderTextEditor || !window.CodeMirror) return encoderTextEditor;

        const encoderEditor = createTtsTextEditor({
            textareaId: 'ttsText',
            ariaLabel: 'Text to speak in the alert announcement',
            theme: window.matchMedia('(prefers-color-scheme: light)').matches ? CODEMIRROR_LIGHT_THEME_NAME : CODEMIRROR_DARK_THEME_NAME,
            onChange: (editor) => {
                window.ttsText = editor.getValue().trim();
            },
        });
        if (!encoderEditor) return null;

        encoderTextEditor = encoderEditor;
        return encoderEditor;
    }

    window.encoderEditor = initEncoderTextEditor();
    window.encoderEditor.refresh();
})();

async function fetchAndStore() {
    function processSameCodes(sameCodes) {
        window.rgn = {};
        window.state = {};
        window.county = {};
        window.sameEvents = {};
        window.abbrvs = {
            "United States": "US",
            "Alabama": "AL",
            "Alaska": "AK",
            "Arizona": "AZ",
            "Arkansas": "AR",
            "California": "CA",
            "Colorado": "CO",
            "Connecticut": "CT",
            "Delaware": "DE",
            "District of Columbia": "DC",
            "Florida": "FL",
            "Georgia": "GA",
            "Hawaii": "HI",
            "Idaho": "ID",
            "Illinois": "IL",
            "Indiana": "IN",
            "Iowa": "IA",
            "Kansas": "KS",
            "Kentucky": "KY",
            "Louisiana": "LA",
            "Maine": "ME",
            "Maryland": "MD",
            "Massachusetts": "MA",
            "Michigan": "MI",
            "Minnesota": "MN",
            "Mississippi": "MS",
            "Missouri": "MO",
            "Montana": "MT",
            "Nebraska": "NE",
            "Nevada": "NV",
            "New Hampshire": "NH",
            "New Jersey": "NJ",
            "New Mexico": "NM",
            "New York": "NY",
            "North Carolina": "NC",
            "North Dakota": "ND",
            "Ohio": "OH",
            "Oklahoma": "OK",
            "Oregon": "OR",
            "Pennsylvania": "PA",
            "Rhode Island": "RI",
            "South Carolina": "SC",
            "South Dakota": "SD",
            "Tennessee": "TN",
            "Texas": "TX",
            "Utah": "UT",
            "Vermont": "VT",
            "Virginia": "VA",
            "Washington": "WA",
            "West Virginia": "WV",
            "Wisconsin": "WI",
            "Wyoming": "WY",
            "American Samoa": "AS",
            "Guam": "GU",
            "Northern Mariana Islands": "MP",
            "Puerto Rico": "PR",
            "U.S. Virgin Islands": "VI",
        };

        for (const code in sameCodes['SUBDIV']) {
            const name = sameCodes['SUBDIV'][code];
            window.rgn[code] = name;
        }

        const usStateAbbrSet = new Set(
            Object.values(window.abbrvs).filter((abbrv) => typeof abbrv === 'string' && abbrv.length === 2 && abbrv !== 'US')
        );
        for (const code in sameCodes['SAME']) {
            let stcode = code.slice(0, 2);
            let countycode = code.slice(2);
            const name = sameCodes['SAME'][code];

            const expectedStateAbbr = window.state[stcode];
            if (countycode !== '000' && usStateAbbrSet.has(expectedStateAbbr)) {
                const suffixMatch = name.match(/,\s*([A-Z]{2})$/);
                if (suffixMatch && suffixMatch[1] !== expectedStateAbbr) {
                    continue;
                }
            }

            window.county[stcode] = window.county[stcode] || {};
            window.county[stcode][countycode] = name;
            if (countycode === '000') {
                let statename = name.replace(/^State of /, '').trim();
                const abbrv = window.abbrvs[statename] || statename;
                window.state[stcode] = abbrv;
            }
        }

        if (sameCodes['EVENTS'] && typeof sameCodes['EVENTS'] === 'object') {
            window.sameEvents = { ...sameCodes['EVENTS'] };
        }
    }

    const response = await fetch('assets/E2T/include/same-us.json');
    const data = await response.json();
    try {
        const marine = await (await fetch('assets/E2T/include/same-marine.json')).json();
        data.SAME = { ...data.SAME, ...marine.SAME };
    } catch (e) {
        console.error('Error loading marine SAME codes:', e);
    }
    processSameCodes(data);

    window.zoneCounty = {};
    try {
        const zcResponse = await fetch('assets/E2T/include/zone-county.json');
        window.zoneCounty = await zcResponse.json();
    } catch (e) {
        console.error('Error loading zone-county crosswalk:', e);
    }

    window.marineSame = {};
    try {
        const msResponse = await fetch('assets/E2T/include/marine-same.json');
        const msData = await msResponse.json();
        window.marineSame = (msData && msData.prefixes) || {};
    } catch (e) {
        console.error('Error loading marine SAME prefixes:', e);
    }

    window.vtecSame = {};
    try {
        const vsResponse = await fetch('assets/E2T/include/vtec-same.json');
        const vsData = await vsResponse.json();
        window.vtecSame = (vsData && vsData.map) || {};
    } catch (e) {
        console.error('Error loading VTEC to SAME map:', e);
    }

    window.canadaCounty = {};
    try {
        const caResponse = await fetch('assets/E2T/include/same-ca.json');
        const caData = await caResponse.json();
        if (caData['SAME']) {
            for (const code in caData['SAME']) {
                window.canadaCounty[code.padStart(5, "0")] = caData['SAME'][code];
            }
        }
    } catch (e) {
        console.error('Error loading Canadian FIPS:', e);
    }
}

(async function () {
    'use strict';

    await fetchAndStore().catch((error) => {
        console.error('Error fetching and storing data:', error);
    });

    const rgn = window.rgn || {};
    const state = window.state || {};
    const county = window.county || {};
    const canadaCounty = window.canadaCounty || {};

    const caProvinces = {};
    const caLocationsByProvince = {};
    for (const [code, name] of Object.entries(canadaCounty)) {
        const provDigit = code.charAt(0);
        const suffix = code.slice(1);
        if (suffix === "0000") {
            caProvinces[provDigit] = name.replace(/^All of /, '');
        }
        if (!caLocationsByProvince[provDigit]) caLocationsByProvince[provDigit] = {};
        caLocationsByProvince[provDigit][suffix] = name;
    }

    var context = new AudioContext();
    var gain = context.createGain();
    gain.gain.value = 0.25;
    gain.connect(context.destination);
    var AFSK_TIME = 0.00192;
    var SPACE_FREQ = 1562.5;
    var MARK_FREQ = 2083.3333333;
    var SAMPLE_RATE = 44100;
    var NRW_WAT_FREQ = 1050;
    var WAT_FREQ_1 = 853;
    var WAT_FREQ_2 = 960;
    var EOM = "NNNN";
    var HEADER = "ZCZC";
    var PREAMBLE = 0xD5; //0xab read from lsb to msb
    var samples = [];
    var alertParts = [];
    var alertInfo = null;
    var TWO_PI = 2 * Math.PI;

    function markPart(role) {
        alertParts.push({ role, at: samples.length });
    }
    var SAME_SAMPLES_PER_BIT = SAMPLE_RATE * AFSK_TIME;
    var MARK_PHASE_INC = TWO_PI * MARK_FREQ / SAMPLE_RATE;
    var SPACE_PHASE_INC = TWO_PI * SPACE_FREQ / SAMPLE_RATE;

    function generate_afsk(message) {
        let phase = 0;
        let clock = 0;
        for (let k = 0; k < message.length; k++) {
            const inc = message[k] ? MARK_PHASE_INC : SPACE_PHASE_INC;
            const bitEnd = (k + 1) * SAME_SAMPLES_PER_BIT;
            while (clock < bitEnd) {
                let s = Math.sin(phase);
                if (cl) {
                    if (s > 0.79) {
                        s = 0.79;
                    } else if (s < -0.79) {
                        s = -0.79;
                    }
                }
                samples.push(s);
                phase += inc;
                if (phase >= TWO_PI) {
                    phase -= TWO_PI;
                }
                clock++;
            }
        }
    }

    //cache the two frequencies
    function generate_tone(freq, length) {
        for (let i = 0; i < length; i++) {
            let s = Math.sin((i / SAMPLE_RATE) * 2 * Math.PI * freq);
            if (cl) {
                if (s > 0.79) {
                    s = 0.79;
                } else if (s < -0.79) {
                    s = -0.79;
                }
            }
            samples.push(s);
        }
    }

    function generate_dual_tone(freq1, freq2, length) {
        for (let i = 0; i < length; i++) {
            let s = 0.5 * (Math.sin((i * 2 * Math.PI * freq1) / SAMPLE_RATE) + Math.sin((i * 2 * Math.PI * freq2) / SAMPLE_RATE));
            if (cl) {
                if (s > 0.79) {
                    s = 0.79;
                } else if (s < -0.79) {
                    s = -0.79;
                }
            }
            samples.push(s);
        }
    }

    function generate_silence(length) {
        for (let i = 0; i < length; i++) {
            samples.push(0);
        }
    }

    function __clampSample(s) {
        if (cl) {
            if (s > 0.79) return 0.79;
            if (s < -0.79) return -0.79;
            return s;
        }
        if (s > 0.99) return 0.99;
        if (s < -0.99) return -0.99;
        return s;
    }

    const __relayPopFileCache = new Map();
    const __relayPopFileLoaders = new Map();

    let encoderDecodeContext = null;

    function getEncoderDecodeContext() {
        if (!encoderDecodeContext) {
            const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
            encoderDecodeContext = OfflineCtx
                ? new OfflineCtx(1, 1, SAMPLE_RATE)
                : new (window.AudioContext || window.webkitAudioContext)();
        }
        return encoderDecodeContext;
    }

    async function decodeEncoderAudio(source, mode = "mix") {
        const blob = source instanceof Blob ? source : new Blob([source]);
        const decoded = await decodeAudioBlob(blob, { context: getEncoderDecodeContext(), mode });
        const pcm = decoded.channels[0];
        if (!pcm || !pcm.length) {
            throw new Error("The file has no audio.");
        }
        return { pcm, sampleRate: decoded.sampleRate };
    }

    function __loadRelayPopFile(file) {
        if (__relayPopFileCache.has(file)) return Promise.resolve(__relayPopFileCache.get(file));
        if (__relayPopFileLoaders.has(file)) return __relayPopFileLoaders.get(file);

        const loader = (async () => {
            try {
                const response = await fetch(file);
                if (!responseOk(response)) {
                    throw new Error("Failed to fetch relay pop file.");
                }

                const decoded = await decodeEncoderAudio(await response.arrayBuffer());
                const pcm = (decoded.sampleRate === SAMPLE_RATE)
                    ? decoded.pcm
                    : resamplePcm(decoded.pcm, decoded.sampleRate, SAMPLE_RATE);
                __relayPopFileCache.set(file, pcm);
                return pcm;
            } catch (error) {
                console.error("Unable to decode relay pop audio.", error);
                addStatus(`Relay pop audio (${file}) could not be loaded, so this alert has no pop: ${error && error.message ? error.message : error}`, "WARN");
                return null;
            } finally {
                __relayPopFileLoaders.delete(file);
            }
        })();

        __relayPopFileLoaders.set(file, loader);
        return loader;
    }

    function appendRelayPop(cfg) {
        if (!cfg) return;
        const popPcm = __relayPopFileCache.get(cfg);
        if (!popPcm || !popPcm.length) return;
        for (let i = 0; i < popPcm.length; i++) {
            samples.push(__clampSample(popPcm[i]));
        }
    }

    async function ensureRelayPopReady(cfg) {
        if (!cfg || cfg.enabled === false || !cfg.fileStart || !cfg.fileEnd) return;
        await __loadRelayPopFile(cfg.fileStart);
        await __loadRelayPopFile(cfg.fileEnd);
    }

    const piperReportStatus = (message, level = "LOG") => addStatus(message, level);
    const ensurePiper = () => ensurePiperLoaded({ reportStatus: piperReportStatus });

    const nanoTts = createNanoTtsEngine({
        reportStatus: (message, level = "LOG") => {
            if (!message) return;
            addStatus(`NanoTTS: ${message}`, level);
        },
        readyStatus: "Local voice ready.",
        decodeBlob: async (blob) => {
            const audioContext = new (window.AudioContext || window.webkitAudioContext)();
            try {
                const buffer = await audioContext.decodeAudioData(await blob.arrayBuffer());
                const pcm = buffer.getChannelData(0);
                const copy = new Float32Array(pcm.length);
                copy.set(pcm);
                return { pcm: copy, sampleRate: buffer.sampleRate };
            } finally {
                if (typeof audioContext.close === "function") {
                    audioContext.close().catch(() => { });
                }
            }
        },
    });

    function dbToLin(db) { return Math.pow(10, db / 20); }

    const TTS_TARGET_DB = 3;

    function normalizeTtsPcm(pcm, { targetDb = -3, maxGainDb = 24, softClip = true, softClipK = 1.5 } = {}) {
        if (!pcm || !pcm.length) return pcm;

        let peak = 0;

        for (let i = 0; i < pcm.length; i++) {
            const a = Math.abs(pcm[i]);
            if (a > peak) peak = a;
        }

        if (peak <= 1e-8) return pcm;

        const target = dbToLin(targetDb);
        let gain = target / peak;
        const maxGain = dbToLin(maxGainDb);

        if (gain > maxGain) gain = maxGain;

        const out = new Float32Array(pcm.length);

        if (softClip) {
            const k = softClipK;
            const denom = Math.tanh(k);
            for (let i = 0; i < pcm.length; i++) {
                const x = pcm[i] * gain;
                out[i] = Math.tanh(k * x) / denom;
            }
        }

        else {
            for (let i = 0; i < pcm.length; i++) {
                let x = pcm[i] * gain;
                if (x > 0.999) x = 0.999; else if (x < -0.999) x = -0.999;
                out[i] = x;
            }
        }

        return out;
    }

    const bitcrushSpeechifyPcm = async (pcm, sampleRate) => {
        const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44100;

        if (!(pcm instanceof Float32Array) || pcm.length === 0) {
            return { pcm, sampleRate: sr };
        }

        const fallbackExciter = () => {
            const workSr = sr / 2 < 5000 ? 44100 : sr;
            const src = workSr === sr ? pcm : resamplePcmSinc(pcm, sr, workSr);
            const nyquist = workSr / 2;

            const out = new Float32Array(src.length);
            const drive = 3.16;
            const driven = new Float32Array(src.length);
            for (let i = 0; i < src.length; i++) {
                driven[i] = Math.tanh(src[i] * drive);
            }

            const freq = Math.min(4000, nyquist * 0.8);
            const w0 = 2 * Math.PI * freq / workSr;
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

            const hfGain = 1.41;
            let peak = 0;

            for (let i = 0; i < src.length; i++) {
                const x0 = driven[i];
                const y0 = b0 * x0 + b1 * s1x1 + b2 * s1x2 - a1 * s1y1 - a2 * s1y2;
                s1x2 = s1x1; s1x1 = x0;
                s1y2 = s1y1; s1y1 = y0;

                const y1 = b0 * y0 + b1 * s2x1 + b2 * s2x2 - a1 * s2y1 - a2 * s2y2;
                s2x2 = s2x1; s2x1 = y0;
                s2y2 = s2y1; s2y1 = y1;

                out[i] = src[i] + y1 * hfGain;
                const abs = out[i] < 0 ? -out[i] : out[i];
                if (abs > peak) peak = abs;
            }

            if (peak > 0.9441) {
                const g = 0.9441 / peak;
                for (let i = 0; i < out.length; i++) out[i] *= g;
            }

            return { pcm: out, sampleRate: workSr };
        };

        if (typeof window.SOXModule !== "function") {
            return fallbackExciter();
        }

        const input16 = new Int16Array(pcm.length);
        for (let i = 0; i < pcm.length; i++) {
            let s = pcm[i];
            if (s > 1) s = 1;
            else if (s < -1) s = -1;
            input16[i] = s < 0 ? (s * 0x8000) : (s * 0x7fff);
        }
        const inputRaw = new Uint8Array(input16.buffer);

        const runSox = async (args, files) => {
            const cfg = {
                arguments: args,
                preRun(mod) {
                    const vfs = (mod || cfg).FS;
                    for (const [name, data] of files) {
                        vfs.writeFile(name, data);
                    }
                },
                postRun() { }
            };

            const ret = window.SOXModule(cfg);
            let inst = cfg;
            if (ret && typeof ret.then === "function") {
                inst = await ret;
            } else if (ret && ret.FS) {
                inst = ret;
            }

            const fs = inst.FS || cfg.FS;
            if (!fs) return null;

            try {
                const raw = fs.readFile("out.raw", { encoding: "binary" });
                if (!raw || !raw.length) return null;
                const safe = new Uint8Array(raw.length);
                safe.set(raw);
                return safe;
            } catch {
                return null;
            }
        };

        const toInt16 = (u8) => {
            const buf = new ArrayBuffer(u8.byteLength);
            new Uint8Array(buf).set(u8);
            return new Int16Array(buf);
        };

        try {
            const needsUpsample = sr < 21000;
            const workRate = needsUpsample ? 44100 : sr;
            let workData = inputRaw;

            if (needsUpsample) {
                const upRaw = await runSox([
                    "-t", "raw", "-r", String(sr), "-L",
                    "-e", "signed-integer", "-b", "16", "-c", "1", "in.raw",
                    "-t", "raw", "-r", String(workRate), "-L",
                    "-e", "signed-integer", "-b", "16", "-c", "1", "out.raw",
                    "rate", "-v", String(workRate)
                ], [["in.raw", inputRaw]]);

                if (!upRaw) return fallbackExciter();
                workData = upRaw;
            }

            const hfRaw = await runSox([
                "-t", "raw", "-r", String(workRate), "-L",
                "-e", "signed-integer", "-b", "16", "-c", "1", "in.raw",
                "-t", "raw", "-r", String(workRate), "-L",
                "-e", "signed-integer", "-b", "16", "-c", "1", "out.raw",
                "overdrive", "10",
                "sinc", "4k-10.5k",
                "gain", "3"
            ], [["in.raw", workData]]);

            if (!hfRaw) return fallbackExciter();

            const orig = toInt16(workData);
            const hf = toInt16(hfRaw);
            const mixLen = Math.min(orig.length, hf.length);

            let peak = 0;
            for (let i = 0; i < mixLen; i++) {
                const v = orig[i] + hf[i];
                const a = v < 0 ? -v : v;
                if (a > peak) peak = a;
            }

            const ceiling = 30934;
            const gain = peak > ceiling ? ceiling / peak : 1.0;
            const inv = 1 / 0x7fff;
            const result = new Float32Array(mixLen);
            for (let i = 0; i < mixLen; i++) {
                result[i] = (orig[i] + hf[i]) * gain * inv;
            }

            return { pcm: result, sampleRate: workRate };
        } catch {
            return fallbackExciter();
        }
    };

    function appendPcmToSamples(pcm) {
        if (!pcm) return;
        for (let i = 0; i < pcm.length; i++) {
            let s = pcm[i];
            if (s > 0.99) s = 0.99;
            else if (s < -0.99) s = -0.99;
            samples.push(s);
        }
    }

    const ANNOUNCEMENT_GAIN_MIN_DB = -24;
    const ANNOUNCEMENT_GAIN_MAX_DB = 12;
    const ANNOUNCEMENT_CEILING = 0.99;
    const ANNOUNCEMENT_MAX_CEILING = 1.98;

    function announcementAutoLevelEnabled() {
        return document.getElementById("announcementAutoLevel")?.checked !== false;
    }

    function announcementGainLinear() {
        const db = Number(document.getElementById("announcementGain")?.value);
        if (!Number.isFinite(db) || db === 0) return 1;
        return dbToLin(Math.min(ANNOUNCEMENT_GAIN_MAX_DB, Math.max(ANNOUNCEMENT_GAIN_MIN_DB, db)));
    }

    function levelTtsPcm(pcm, options) {
        return announcementAutoLevelEnabled() ? normalizeTtsPcm(pcm, options) : pcm;
    }

    function appendAnnouncementPcm(pcm) {
        if (!pcm) return;
        const gain = announcementGainLinear();
        const ceiling = Math.min(ANNOUNCEMENT_MAX_CEILING, ANNOUNCEMENT_CEILING * Math.max(1, gain));
        for (let i = 0; i < pcm.length; i++) {
            let s = pcm[i] * gain;
            if (s > ceiling) s = ceiling;
            else if (s < -ceiling) s = -ceiling;
            samples.push(s);
        }
    }

    function sampleToInt32(s) {
        if (s > 2) s = 2;
        else if (s < -2) s = -2;
        return s * (2147483647 / 2);
    }

    var wav = new wavefile.WaveFile();

    function zero_pad_int(num, totalLength) {
        return num.toString().padStart(totalLength, '0');
    }

    function getDay(date) { return zero_pad_int(Math.floor((date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 0)) / 86400000), 3); }

    function getHour(date) { return zero_pad_int(date.getUTCHours(), 2); }

    function getMinute(date) { return zero_pad_int(date.getUTCMinutes(), 2); }

    function bytetobits(byteArray) {
        const bitsArray = [];
        for (let i = 0; i < byteArray.length; i++) {
            let byte = byteArray[i];
            for (let j = 7; j >= 0; j--) {
                bitsArray.push((byte & (1 << j)) >> j);
            }
        }
        return bitsArray;
    }

    function genPreamble() {
        const byteArray = new Uint8Array(16);
        byteArray.fill(PREAMBLE);
        return byteArray;
    }

    function preamble() {
        return bytetobits(genPreamble());
    }

    function getLocalDT(currentLocalDateTime) {
        const year = currentLocalDateTime.getFullYear();
        const month = ('0' + (currentLocalDateTime.getMonth() + 1)).slice(-2);
        const day = ('0' + currentLocalDateTime.getDate()).slice(-2);
        const hours = ('0' + currentLocalDateTime.getHours()).slice(-2);
        const minutes = ('0' + currentLocalDateTime.getMinutes()).slice(-2);
        return `${year}-${month}-${day}T${hours}:${minutes}`;
    }

    function genArray(str) {
        let pre = preamble();
        let byteData = [];
        for (let j = 0; j < str.length; j++) {
            for (let i = 0; i < 8; i++) {
                if ((str.charCodeAt(j) >> i) & 1) {
                    byteData.push(1);
                } else {
                    byteData.push(0);
                }
            }
        }
        let b = pre.concat(byteData);
        return b;
    }

    const MAX_PURGE_HOURS = 99;

    function populateHourOptions() {
        if (!hrselect) { return; }
        var previous = hrselect.value;
        hrselect.innerHTML = "";
        for (var h = 0; h <= MAX_PURGE_HOURS; h++) {
            var label = h.toString().padStart(2, "0");
            var o = document.createElement("option");
            o.innerHTML = label;
            o.value = label;
            hrselect.appendChild(o);
        }
        if (previous && Array.from(hrselect.options).some(opt => opt.value === previous)) {
            hrselect.value = previous;
        }
    }

    function getMinNodes() {
        var m = [0, 15, 30, 45];

        if (hr == 0) {
            m = [0, 15, 30, 45];
        }

        else if (hr > 5) {
            m = [0];
        }

        else if (hr > 0) {
            m = [0, 30];
        }

        else {
            m = [0, 15, 30, 45];
        }

        var nodes = [];
        m.forEach(e => { var o = document.createElement("option"); o.innerHTML = e.toString().padStart(2, "0"); o.value = e.toString().padStart(2, "0"); nodes.push(o); }); return nodes;
    }

    function buildEndecRateWav(mode, emulate) {
        const endecRate = getEndecModeProfile(mode).sampleRate;
        const useEndecRate = emulate && endecRate !== SAMPLE_RATE;
        const outRate = useEndecRate ? endecRate : SAMPLE_RATE;
        const outSamples = useEndecRate ? Array.from(resamplePcmSinc(samples, SAMPLE_RATE, endecRate)) : samples;
        wav.fromScratch(1, outRate, '32', outSamples.map(sampleToInt32));
        return { buffer: wav.toBuffer().buffer, outRate, useEndecRate };
    }

    const ENCODER_EXPORT_KEY = "eas-encoder-export";
    const ENCODER_EXPORT_GAIN = 0.5;
    const ENCODER_ORIGINAL_RATE_LABEL = "Original (44.1 kHz, or the ENDEC rate)";
    const encoderExportPrefs = loadExportPrefs(ENCODER_EXPORT_KEY);

    function encoderExportRate(prefs) {
        if (prefs.sampleRate) {
            return prefs.sampleRate;
        }
        const endecRate = getEndecModeProfile(getOverallEndecMode()).sampleRate;
        return shouldEmulateEndecRate() && endecRate ? endecRate : SAMPLE_RATE;
    }

    async function saveAudioFile(overrides = null) {
        if (!samples.length) {
            addStatus("Generate an alert before saving it.", "WARN");
            return null;
        }
        const prefs = overrides ? normalizeExportPrefs(overrides, encoderExportPrefs) : encoderExportPrefs;
        addStatus("Preparing the audio file...");
        try {
            const result = await renderExport([Float32Array.from(samples)], SAMPLE_RATE, prefs, {
                resample: resamplePcmSinc,
                gain: ENCODER_EXPORT_GAIN,
                targetRate: encoderExportRate(prefs),
            });
            await saveFile(exportFileName("eas", result.format), result.blob, result.mime);
            addStatus(`Download started: ${describeExport(result)}`);
            return result;
        } catch (err) {
            console.error("Unable to save the alert audio.", err);
            addStatus(`The audio file could not be saved: ${err && err.message ? err.message : err}`, "ERROR");
            return null;
        }
    }

    function bindEncoderExportControls() {
        const format = document.getElementById("encoderExportFormat");
        if (!format) {
            return;
        }
        bindExportControls({
            format,
            bitrate: document.getElementById("encoderExportBitrate"),
            bitrateRow: document.getElementById("encoderExportBitrateRow"),
            channels: document.getElementById("encoderExportChannels"),
            sampleRate: document.getElementById("encoderExportSampleRate"),
        }, encoderExportPrefs, {
            originalLabel: ENCODER_ORIGINAL_RATE_LABEL,
            onChange: (prefs) => saveExportPrefs(ENCODER_EXPORT_KEY, prefs),
        });
    }

    let decoderHandoffBlob = null;

    function decoderHandoffAudio() {
        if (!lastWavBlob) {
            return null;
        }
        if (!decoderHandoffBlob) {
            const mode = alertInfo ? alertInfo.mode : getOverallEndecMode();
            const emulate = alertInfo ? alertInfo.emulate : shouldEmulateEndecRate();
            const { buffer, useEndecRate } = buildEndecRateWav(mode, emulate);
            decoderHandoffBlob = useEndecRate ? new Blob([new DataView(buffer)], { type: 'audio/wav' }) : lastWavBlob;
        }
        return audioFile(decoderHandoffBlob, "eas-encoder-alert.wav");
    }

    function getOverallEndecMode() {
        const el = document.getElementById("overallEndecMode");
        const raw = (el && typeof el.value === "string") ? el.value : "DEFAULT";
        const normalized = (typeof raw === "string") ? raw.trim().toUpperCase() : "DEFAULT";

        if (normalized === LEGACY_DIGITAL_MODE) {
            return LEGACY_DIGITAL_MODE;
        }

        if (normalized === "DIGITAL") {
            return "SAGE_DIGITAL_3644";
        }

        if (normalized === "SAGE") {
            return "SAGE_ANALOG_1822";
        }

        return normalizeEndecMode(normalized);
    }

    function shouldEmulateEndecRate() {
        return document.getElementById("endecResample")?.checked !== false;
    }

    function samplesFromMs(ms) {
        return Math.round(SAMPLE_RATE * (ms / 1000));
    }

    const SILENCE_GAP_FIELDS = {
        preTone: { input: "silencePreTone", profile: "preToneGapMs", fallback: 1000 },
        headersToAttention: { input: "silenceHeadersToAttention", profile: "afterGapMs", fallback: 1000 },
        attentionToMessage: { input: "silenceAttentionToMessage", profile: "preMessageGapMs", fallback: 1000 },
        messageToEom: { input: "silenceMessageToEom", profile: "eomLeadGapMs", fallback: 1000 },
        eomToEnd: { input: "silenceEomToEnd", profile: "eomTailGapMs", fallback: 1000 }
    };
    const SILENCE_GAP_KEYS = Object.keys(SILENCE_GAP_FIELDS);
    const SILENCE_GAP_MAX_MILLISECONDS = 30000;
    let activeSilenceGaps = null;

    function clampSilenceMs(value, fallback) {
        const ms = parseFloat(value);
        if (!Number.isFinite(ms) || ms < 0) { return fallback; }
        return Math.min(ms, SILENCE_GAP_MAX_MILLISECONDS);
    }

    function profileSilenceMs(profile, key) {
        const spec = SILENCE_GAP_FIELDS[key];
        const value = profile ? profile[spec.profile] : undefined;
        return Number.isFinite(value) ? value : spec.fallback;
    }

    function isUniformSilenceEnabled() {
        const toggle = document.getElementById("silenceUniform");
        return !!(toggle && toggle.checked);
    }

    function getSilenceGapsMs(mode) {
        const profile = getEndecModeProfile(mode || getOverallEndecMode());
        const gaps = {};
        for (let i = 0; i < SILENCE_GAP_KEYS.length; i++) {
            const key = SILENCE_GAP_KEYS[i];
            const fallback = profileSilenceMs(profile, key);
            const input = document.getElementById(SILENCE_GAP_FIELDS[key].input);
            gaps[key] = input ? clampSilenceMs(input.value, fallback) : fallback;
        }
        if (isUniformSilenceEnabled()) {
            for (let i = 1; i < SILENCE_GAP_KEYS.length; i++) {
                gaps[SILENCE_GAP_KEYS[i]] = gaps.preTone;
            }
        }
        return gaps;
    }

    function silenceSamples(key) {
        const gaps = activeSilenceGaps || getSilenceGapsMs();
        return samplesFromMs(gaps[key]);
    }

    const MESSAGE_LIMIT_DEFAULT_SECONDS = 120;
    const MESSAGE_LIMIT_MAX_SECONDS = 600;

    function readMessageLimitSeconds() {
        if (!document.getElementById("messageLimitEnabled")?.checked) return 0;
        const seconds = parseFloat(document.getElementById("messageLimitSeconds")?.value);
        if (!Number.isFinite(seconds) || seconds <= 0) return MESSAGE_LIMIT_DEFAULT_SECONDS;
        return Math.min(seconds, MESSAGE_LIMIT_MAX_SECONDS);
    }

    function formatLimitSeconds(seconds) {
        const whole = Math.floor(seconds);
        const minutes = Math.floor(whole / 60);
        const rest = seconds - minutes * 60;
        const restText = Number.isInteger(rest) ? String(rest).padStart(2, "0") : rest.toFixed(1).padStart(4, "0");
        return minutes + ":" + restText;
    }

    function applyMessageTimeLimit() {
        const seconds = readMessageLimitSeconds();
        if (!seconds) return;
        const voice = alertParts.find((part) => part.role === "voice");
        if (!voice) return;
        const limit = voice.at + Math.round(seconds * SAMPLE_RATE);
        if (samples.length <= limit) return;
        const cut = (samples.length - limit) / SAMPLE_RATE;
        samples.length = limit;
        addStatus("Voice message cut off at " + formatLimitSeconds(seconds) + " (" + cut.toFixed(1) + " s removed), as an ENDEC with a message time limit would.");
    }

    const LEGACY_DIGITAL_MODE = "DIGITAL_LEGACY";
    const LEGACY_DIGITAL_LABEL = "SAGE 3644/DIGITAL (Legacy)";
    const SAME_PREAMBLE = "\xAB".repeat(16);
    const DIGITAL_TAIL = "\xFF\xFF\xFF";

    function ensureLegacyDigitalModeOption() {
        const modeSelect = document.getElementById("overallEndecMode");
        if (!modeSelect) {
            return;
        }

        const selectedValue = getOverallEndecMode();
        const optionsByValue = new Map();

        for (let i = 0; i < ENDEC_MODE_OPTIONS.length; i++) {
            const mode = ENDEC_MODE_OPTIONS[i];
            optionsByValue.set(mode.value, mode.label);
        }

        optionsByValue.set(LEGACY_DIGITAL_MODE, LEGACY_DIGITAL_LABEL);

        const fragment = document.createDocumentFragment();
        optionsByValue.forEach((label, value) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = label;
            fragment.appendChild(option);
        });

        modeSelect.replaceChildren(fragment);

        if (optionsByValue.has(selectedValue)) {
            modeSelect.value = selectedValue;
        } else {
            modeSelect.value = "DEFAULT";
        }
    }

    function stripLeadingPreamble16(s) {
        return (typeof s === "string" && s.startsWith(SAME_PREAMBLE)) ? s.slice(16) : s;
    }

    function bitsFromStringLSB(str) {
        const bits = [];
        for (let i = 0; i < str.length; i++) {
            const c = str.charCodeAt(i) & 0xFF;
            for (let b = 0; b < 8; b++) {
                bits.push((c >> b) & 1);
            }
        }
        return bits;
    }

    function buildTxStringsFromBursts(base, bursts) {
        const txStrings = new Array(bursts.length);
        for (let i = 0; i < bursts.length; i++) {
            const burst = bursts[i];
            txStrings[i] = burst.prefix + base + burst.suffix;
        }
        return txStrings;
    }

    function buildHeaderTxStrings(header, mode) {
        const msg = stripLeadingPreamble16(header);
        const data = SAME_PREAMBLE + msg;

        if (mode === LEGACY_DIGITAL_MODE) {
            const first = "\x00" + data + DIGITAL_TAIL;
            const std = "\xAB" + data + DIGITAL_TAIL;
            return [first, std, std];
        }

        const profile = getEndecModeProfile(mode);
        return buildTxStringsFromBursts(data, profile.headerBursts);
    }

    function buildEomTxStrings(mode) {
        const core = SAME_PREAMBLE + "NNNN";

        if (mode === LEGACY_DIGITAL_MODE) {
            const part1 = "\x00" + core + DIGITAL_TAIL;
            const part2 = core + DIGITAL_TAIL;
            return [part1, part2, part2];
        }

        const profile = getEndecModeProfile(mode);
        return buildTxStringsFromBursts(core, profile.eomBursts);
    }

    function emitTxBurstsFromStrings(txStrings, betweenSilenceSamples, finalSilenceSamples, relayPopCfg = null) {
        const cache = new Map();

        for (let i = 0; i < txStrings.length; i++) {
            const s = txStrings[i];
            let bits = cache.get(s);
            if (!bits) {
                bits = bitsFromStringLSB(s);
                cache.set(s, bits);
            }

            if (relayPopCfg !== null) appendRelayPop(relayPopCfg.fileStart);
            generate_afsk(bits);
            if (relayPopCfg !== null) appendRelayPop(relayPopCfg.fileEnd);

            const isLast = (i === txStrings.length - 1);
            if (!isLast) {
                generate_silence(betweenSilenceSamples);
            } else if (finalSilenceSamples != null) {
                generate_silence(finalSilenceSamples);
            }
        }
    }

    function create_header_tones(header) {
        const mode = getOverallEndecMode();
        const txStrings = buildHeaderTxStrings(header, mode);
        const isLegacyDigital = (mode === LEGACY_DIGITAL_MODE);
        const profile = isLegacyDigital ? null : getEndecModeProfile(mode);
        const between = samplesFromMs(isLegacyDigital ? 1000 : profile.betweenGapMs);
        const after = silenceSamples("headersToAttention");
        const relayPop = (mode === "TRILITHIC_POP") ? profile.relayPop : null;
        emitTxBurstsFromStrings(txStrings, between, after, relayPop);
    }

    function create_eom_tones(postPcm) {
        const mode = getOverallEndecMode();
        const isLegacyDigital = (mode === LEGACY_DIGITAL_MODE);
        const profile = isLegacyDigital ? null : getEndecModeProfile(mode);
        generate_silence(silenceSamples("messageToEom"));
        const txStrings = buildEomTxStrings(mode);
        const between = samplesFromMs(isLegacyDigital ? 1000 : profile.betweenGapMs);
        const relayPop = (mode === "TRILITHIC_POP") ? profile.relayPop : null;
        emitTxBurstsFromStrings(txStrings, between, null, relayPop);
        append_post_eom_audio(postPcm);
        generate_silence(silenceSamples("eomToEnd"));
    }

    function append_post_eom_audio(postPcm) {
        if (!postPcm || !postPcm.length) return;
        markPart("free");
        generate_silence(prePostGapSamples("post"));
        appendPcmToSamples(postPcm);
    }

    var pelmorexTonePromise = null;

    function loadPelmorexAttentionTone() {
        if (pelmorexTonePromise) {
            return pelmorexTonePromise;
        }

        pelmorexTonePromise = (async function () {
            try {
                const response = await fetch("assets/pelmorex.wav");
                if (!responseOk(response)) {
                    throw new Error("Failed to fetch Pelmorex attention tone reference.");
                }

                const arrayBuffer = await response.arrayBuffer();
                const decodeContext = new (window.AudioContext || window.webkitAudioContext)();
                const decode = decodeContext.decodeAudioData.bind(decodeContext);
                const audioBuffer = decode.length > 1
                    ? await new Promise((resolve, reject) => decode(arrayBuffer.slice(0), resolve, reject))
                    : await decode(arrayBuffer.slice(0));

                if (typeof decodeContext.close === "function") {
                    decodeContext.close().catch(() => { });
                }

                const channels = Math.max(1, audioBuffer.numberOfChannels);
                const length = audioBuffer.length;
                const merged = new Float32Array(length);
                const invChannels = 1 / channels;

                for (let channel = 0; channel < channels; channel++) {
                    const channelData = audioBuffer.getChannelData(channel);
                    for (let i = 0; i < length; i++) {
                        merged[i] += channelData[i] * invChannels;
                    }
                }

                return audioBuffer.sampleRate === SAMPLE_RATE
                    ? merged
                    : resamplePcm(merged, audioBuffer.sampleRate, SAMPLE_RATE);
            } catch (error) {
                console.error("Unable to decode Pelmorex reference tone.", error);
                return null;
            }
        })();

        return pelmorexTonePromise;
    }

    async function create_pelmorex_attention_tone() {
        const referenceTone = await loadPelmorexAttentionTone();
        if (referenceTone && referenceTone.length) {
            appendPcmToSamples(referenceTone);
            return;
        }
    }

    var buzzerTonePromise = null;

    function loadBuzzerTone() {
        if (buzzerTonePromise) {
            return buzzerTonePromise;
        }

        buzzerTonePromise = (async function () {
            try {
                const response = await fetch("assets/buzzer.wav");
                if (!responseOk(response)) {
                    throw new Error("Failed to fetch Buzzer tone reference.");
                }

                const arrayBuffer = await response.arrayBuffer();
                const decodeContext = new (window.AudioContext || window.webkitAudioContext)();
                const decode = decodeContext.decodeAudioData.bind(decodeContext);
                const audioBuffer = decode.length > 1
                    ? await new Promise((resolve, reject) => decode(arrayBuffer.slice(0), resolve, reject))
                    : await decode(arrayBuffer.slice(0));

                if (typeof decodeContext.close === "function") {
                    decodeContext.close().catch(() => { });
                }

                const channels = Math.max(1, audioBuffer.numberOfChannels);
                const length = audioBuffer.length;
                const merged = new Float32Array(length);
                const invChannels = 1 / channels;

                for (let channel = 0; channel < channels; channel++) {
                    const channelData = audioBuffer.getChannelData(channel);
                    for (let i = 0; i < length; i++) {
                        merged[i] += channelData[i] * invChannels;
                    }
                }

                return audioBuffer.sampleRate === SAMPLE_RATE
                    ? merged
                    : resamplePcm(merged, audioBuffer.sampleRate, SAMPLE_RATE);
            } catch (error) {
                console.error("Unable to decode Buzzer reference tone.", error);
                return null;
            }
        })();

        return buzzerTonePromise;
    }

    async function create_buzzer_tone() {
        const referenceTone = await loadBuzzerTone();
        if (referenceTone && referenceTone.length) {
            appendPcmToSamples(referenceTone);
            return;
        }
    }

    const PRE_POST_MANIFEST_URL = new URL('../preheader/manifest.json', import.meta.url);
    const PRE_POST_GAP_FALLBACK_MS = 1000;
    const PRE_POST_SLOTS = {
        pre: {
            select: "preHeaderAudio",
            file: "preHeaderAudioFile",
            fileRow: "preHeaderAudioFileRow",
            gap: "silencePreHeaderToHeaders",
            gapRow: "preHeaderGapRow",
            nativeKey: "_nativePreHeaderAudioBuffer",
            label: "Pre-alert audio"
        },
        post: {
            select: "postEomAudio",
            file: "postEomAudioFile",
            fileRow: "postEomAudioFileRow",
            gap: "silenceEomToPostEom",
            gapRow: "postEomGapRow",
            nativeKey: "_nativePostEomAudioBuffer",
            label: "Post-alert audio"
        }
    };
    const prePostOverrides = { pre: null, post: null, preGap: null, postGap: null };
    const prePostPcmCache = new Map();
    let prePostManifestPromise = null;

    function escapeStatusText(text) {
        return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    }

    function encoderAnnounce(message) {
        let region = document.getElementById("encoderAnnouncer");
        if (!region) {
            region = document.createElement("div");
            region.id = "encoderAnnouncer";
            region.className = "visually-hidden";
            region.setAttribute("role", "status");
            region.setAttribute("aria-live", "polite");
            region.setAttribute("aria-atomic", "true");
            (document.getElementById("encoder-panel") || document.body).appendChild(region);
        }
        const node = document.createElement("div");
        node.textContent = message;
        region.replaceChildren(node);
    }

    async function prePostFileExists(url) {
        try {
            const head = await fetch(url, { method: "HEAD", cache: "no-cache" });
            if (head.ok) return true;
            if (head.status !== 405 && head.status !== 501) return false;
        } catch (error) {
            return false;
        }
        try {
            const probe = await fetch(url, { headers: { Range: "bytes=0-0" }, cache: "no-cache" });
            if (probe.body && typeof probe.body.cancel === "function") probe.body.cancel().catch(() => { });
            return probe.ok;
        } catch (error) {
            return false;
        }
    }

    function loadPrePostManifest() {
        if (prePostManifestPromise) return prePostManifestPromise;
        prePostManifestPromise = (async () => {
            let presets = [];
            try {
                const response = await fetch(PRE_POST_MANIFEST_URL, { cache: "no-cache" });
                if (!response.ok) throw new Error("HTTP " + response.status);
                const data = await response.json();
                const list = Array.isArray(data) ? data : (data && Array.isArray(data.presets) ? data.presets : []);
                presets = list
                    .filter((p) => p && typeof p.id === "string" && p.id && p.id !== "none" && p.id !== "custom"
                        && typeof p.file === "string" && p.file && (p.slot === "pre" || p.slot === "post"))
                    .map((p) => ({
                        id: p.id,
                        label: (typeof p.label === "string" && p.label) ? p.label : p.id,
                        slot: p.slot,
                        pair: typeof p.pair === "string" ? p.pair : "",
                        url: new URL(p.file, PRE_POST_MANIFEST_URL).href,
                        available: false
                    }));
            } catch (error) {
                console.error("Unable to load the pre-header/post-EOM audio manifest.", error);
                return [];
            }
            await Promise.all(presets.map(async (preset) => {
                preset.available = await prePostFileExists(preset.url);
            }));
            return presets;
        })();
        return prePostManifestPromise;
    }

    async function decodePrePostAudio(source) {
        const { pcm, sampleRate } = await decodeEncoderAudio(source, "mix");
        return sampleRate === SAMPLE_RATE ? pcm : resamplePcmSinc(pcm, sampleRate, SAMPLE_RATE);
    }

    function readPrePostChoice(slot) {
        if (prePostOverrides[slot]) return prePostOverrides[slot];
        const select = document.getElementById(PRE_POST_SLOTS[slot].select);
        return select ? (select.value || "none") : "none";
    }

    function prePostGapSamples(slot) {
        const input = document.getElementById(PRE_POST_SLOTS[slot].gap);
        const raw = input ? input.value : prePostOverrides[slot + "Gap"];
        return samplesFromMs(clampSilenceMs(raw, PRE_POST_GAP_FALLBACK_MS));
    }

    function reportPrePost(message, type) {
        addStatus(escapeStatusText(message), type);
        encoderAnnounce(message);
    }

    async function resolvePrePostPcm(slot) {
        const spec = PRE_POST_SLOTS[slot];
        const choice = readPrePostChoice(slot);
        if (!choice || choice === "none") return null;

        if (choice === "custom") {
            try {
                const file = document.getElementById(spec.file)?.files?.[0];
                const arrayBuffer = file ? await file.arrayBuffer() : window[spec.nativeKey];
                if (!arrayBuffer) {
                    reportPrePost(spec.label + ": no custom audio file was selected, so it was skipped.", "WARN");
                    return null;
                }
                return await decodePrePostAudio(arrayBuffer);
            } catch (error) {
                console.error("Unable to decode " + spec.label + ".", error);
                reportPrePost(spec.label + ": the custom audio file could not be decoded, so it was skipped.", "ERROR");
                return null;
            }
        }

        const presets = await loadPrePostManifest();
        const preset = presets.find((p) => p.id === choice);
        if (!preset) {
            reportPrePost(spec.label + ": the built-in preset \"" + choice + "\" is not in the manifest, so it was skipped.", "WARN");
            return null;
        }
        if (prePostPcmCache.has(preset.url)) return prePostPcmCache.get(preset.url);
        try {
            const response = await fetch(preset.url);
            if (!responseOk(response)) {
                reportPrePost(spec.label + ": the recording for \"" + preset.label + "\" is not installed, so it was skipped.", "WARN");
                return null;
            }
            const pcm = await decodePrePostAudio(await response.arrayBuffer());
            prePostPcmCache.set(preset.url, pcm);
            return pcm;
        } catch (error) {
            console.error("Unable to load " + spec.label + " preset.", error);
            reportPrePost(spec.label + ": the recording for \"" + preset.label + "\" could not be loaded, so it was skipped.", "ERROR");
            return null;
        }
    }

    function syncPrePostUi(slot) {
        const spec = PRE_POST_SLOTS[slot];
        const select = document.getElementById(spec.select);
        if (!select) return;
        const value = select.value || "none";
        const fileRow = document.getElementById(spec.fileRow);
        const gapRow = document.getElementById(spec.gapRow);
        if (fileRow) fileRow.hidden = value !== "custom";
        if (gapRow) gapRow.hidden = value === "none";
    }

    function applyPrePostPair(preSelect) {
        const option = preSelect.options[preSelect.selectedIndex];
        const pair = option && option.dataset ? option.dataset.pair : "";
        if (!pair) return;
        const postSelect = document.getElementById(PRE_POST_SLOTS.post.select);
        if (!postSelect || postSelect.value !== "none") return;
        const partner = Array.from(postSelect.options).find((o) => o.value === pair && !o.disabled);
        if (!partner) return;
        postSelect.value = pair;
        prePostOverrides.post = null;
        syncPrePostUi("post");
        encoderAnnounce("Post-alert audio set to " + partner.textContent + " to match.");
    }

    function populatePrePostSelects(presets, saved) {
        for (const slot of Object.keys(PRE_POST_SLOTS)) {
            const spec = PRE_POST_SLOTS[slot];
            const select = document.getElementById(spec.select);
            if (!select) continue;
            select.querySelectorAll("optgroup[data-pre-post-presets]").forEach((g) => g.remove());
            const group = document.createElement("optgroup");
            group.label = "Built-in recordings";
            group.setAttribute("data-pre-post-presets", "");
            presets.filter((p) => p.slot === slot).forEach((preset) => {
                const option = document.createElement("option");
                option.value = preset.id;
                option.textContent = preset.available ? preset.label : preset.label + " (recording not installed)";
                option.disabled = !preset.available;
                if (preset.pair) option.dataset.pair = preset.pair;
                group.appendChild(option);
            });
            if (group.children.length) {
                const customOption = select.querySelector('option[value="custom"]');
                select.insertBefore(group, customOption || null);
            }
            const pending = saved ? saved[spec.select] : null;
            if (pending && select.value === "none" && !prePostOverrides[slot]) {
                const match = Array.from(select.options).find((o) => o.value === pending && !o.disabled);
                if (match) select.value = pending;
            }
            syncPrePostUi(slot);
        }
    }

    function initPrePostAudio(saved) {
        for (const slot of Object.keys(PRE_POST_SLOTS)) {
            const spec = PRE_POST_SLOTS[slot];
            const select = document.getElementById(spec.select);
            if (select) {
                select.addEventListener("change", () => {
                    prePostOverrides[slot] = null;
                    syncPrePostUi(slot);
                    if (slot === "pre") applyPrePostPair(select);
                });
                syncPrePostUi(slot);
            }
            const gapInput = document.getElementById(spec.gap);
            if (gapInput) {
                gapInput.addEventListener("change", () => {
                    prePostOverrides[slot + "Gap"] = null;
                    const raw = parseFloat(gapInput.value);
                    if (!Number.isFinite(raw) || raw < 0) {
                        gapInput.value = "0";
                    } else if (raw > SILENCE_GAP_MAX_MILLISECONDS) {
                        gapInput.value = SILENCE_GAP_MAX_MILLISECONDS.toString();
                    }
                });
            }
        }
        return loadPrePostManifest().then((presets) => {
            populatePrePostSelects(presets, saved);
            return presets;
        });
    }

    function create_header_string(origin, event, locations, length, date, par) {
        var h = "";
        var lengthCode = /^\d{4}$/.test(String(length)) ? String(length) : "0000";
        h += HEADER;
        h += "-";
        h += origin;
        h += "-";
        h += event;
        for (var i = 0; i < locations.length; i++) {
            h += "-";
            h += zero_pad_int(locations[i], 6);
        }
        h += "+";
        h += lengthCode;
        h += "-";
        h += getDay(date);
        h += getHour(date);
        h += getMinute(date);
        h += "-";
        h += par;
        h += "-";
        return h;
    }

    function create_wat() {
        generate_dual_tone(WAT_FREQ_1, WAT_FREQ_2, SAMPLE_RATE * tlen);
    }

    function create_nwr_tone() {
        generate_tone(1050, SAMPLE_RATE * tlen);
    }

    const voiceBackendMap = {};

    let spfyVariantToggles = null;

    async function getVoiceList() {
        const voiceListElement = document.getElementById("ttsVoice");
        organizeTtsVoiceSelect(voiceListElement);
        const enhanced = enhanceTtsVoiceSelect(voiceListElement);

        await populateSpfyVoiceList({
            selectElement: voiceListElement,
            reportError: (error) => addStatus("Error fetching the Speechify voice list: " + error.message + ". Speechify voices will not be available.", "ERROR"),
        });

        await populateRemoteVoiceList({
            selectElement: voiceListElement,
            voiceBackendMap,
            reportError: (error) => addStatus("Error fetching voice list: " + error.message + ". There will not be any voices available from the TTS service, only the in-browser WebAssembly voice.", "ERROR"),
        });

        organizeTtsVoiceSelect(voiceListElement);
        await enhanced;
        spfyVariantToggles = spfyVariantToggles || bindSpfyVariantToggles(voiceListElement, {
            container: document.getElementById("ttsSpfyVariants"),
            khz16: document.getElementById("ttsSpfy16k"),
            s2m: document.getElementById("ttsSpfyS2m"),
        });
        voiceListElement.dispatchEvent(new Event('change'));
    }

    function checkZCZCIsValid(header) {
        const zczcPattern = window.EASREGEX;
        return zczcPattern.test(header);
    }

    function ttsNormalizationTargetDb(backend, volume) {
        const gain = ttsVolumeGain(backend, volume);
        return gain === 1 ? TTS_TARGET_DB : TTS_TARGET_DB + 20 * Math.log10(gain);
    }

    async function webTTSGenerate(useOverrideTZ, header) {
        addStatus("Generating TTS audio using web request, this may take a while...");

        const voice = window.ttsVoice;
        const requestText = voice === "EMNet" ? header : window.ttsText;
        const backend = resolveVoiceBackend(voiceBackendMap, voice);
        const prosody = readTtsProsodyControls("");

        try {
            const result = await fetchRemoteTtsAudio({
                text: requestText,
                voice,
                overrideTZ: useOverrideTZ ?? "UTC",
                backend,
                prosody,
            });

            if (result.pronunciation) addStatus("NWR pronunciations: " + summarizePlan(result.pronunciation) + ".");

            const pcm = resamplePcm(result.pcm, result.sampleRate, SAMPLE_RATE);
            const normalizedPcm = levelTtsPcm(pcm, {
                targetDb: ttsNormalizationTargetDb(backend, prosody.volume),
                maxGainDb: 24,
                softClip: cl,
                softClipK: 1.6,
            });

            generate_silence(silenceSamples("attentionToMessage"));

            if (/Speechify/i.test(voice) && document.getElementById("shouldBitcrushSpeechify")?.checked) {
                const bitcrushed = await bitcrushSpeechifyPcm(normalizedPcm, SAMPLE_RATE);
                appendAnnouncementPcm(bitcrushed.sampleRate === SAMPLE_RATE
                    ? bitcrushed.pcm
                    : resamplePcmSinc(bitcrushed.pcm, bitcrushed.sampleRate, SAMPLE_RATE));
            }

            else {
                appendAnnouncementPcm(normalizedPcm);
            }
        }

        catch (error) {
            console.error("Error fetching TTS audio:", error);
            const detail = error && error.kind === "server"
                ? `The server said: '${error.message}'. `
                : (error && error.message ? `${error.message}. ` : "");
            addStatus(`Error fetching TTS audio. ${detail}There will instead be silence.`, "ERROR");
            generate_silence(Math.floor(SAMPLE_RATE * 1));
        }
    }

    async function create_alert_async(header, useOverrideTZ, { allowCustomAudio = false } = {}) {
        document.getElementById("generate").disabled = true;
        document.getElementById("save").disabled = true;
        addStatus("Generating EAS...");

        const endecMode = getOverallEndecMode();
        if (endecMode === "TRILITHIC_POP") {
            const profile = getEndecModeProfile(endecMode);
            await ensureRelayPopReady(profile.relayPop);
        }

        activeSilenceGaps = getSilenceGapsMs(endecMode);
        alertParts = [];
        alertInfo = { header, mode: endecMode, tone, tlen, clip: cl, emulate: shouldEmulateEndecRate() };
        const prePcm = await resolvePrePostPcm("pre");
        const postPcm = await resolvePrePostPcm("post");
        markPart("free");
        generate_silence(silenceSamples("preTone"));
        if (prePcm && prePcm.length) {
            appendPcmToSamples(prePcm);
            generate_silence(prePostGapSamples("pre"));
        }

        if (tone !== null) {
            switch (tone.toString()) {
                case "0":
                    markPart("header");
                    create_header_tones(header);
                    markPart("attn");
                    create_wat();
                    break;
                case "1":
                    markPart("header");
                    create_header_tones(header);
                    markPart("attn");
                    create_nwr_tone();
                    break;
                case "2":
                    markPart("attn");
                    await create_pelmorex_attention_tone();
                    break;
                case "3":
                    markPart("header");
                    create_header_tones(header);
                    markPart("attn");
                    await create_buzzer_tone();
                    break;
                case "4":
                    markPart("header");
                    create_header_tones(header);
                    break;
                case "5":
                    markPart("header");
                    create_header_tones(header);
                    markPart("attn");
                    create_nwr_tone();
                    generate_silence(silenceSamples("headersToAttention"));
                    create_wat();
                    break;
                case "6":
                    markPart("header");
                    create_header_tones(header);
                    markPart("attn");
                    create_wat();
                    generate_silence(silenceSamples("headersToAttention"));
                    create_nwr_tone();
                    break;
            }
        }

        markPart("voice");
        const appendAnnouncement = (pcmRaw) => {
            const pcm = levelTtsPcm(pcmRaw, { targetDb: 3, maxGainDb: 24, softClip: cl, softClipK: 1.6 });
            generate_silence(silenceSamples("attentionToMessage"));
            appendAnnouncementPcm(pcm);
        };

        const selectedVoiceRaw = (window.ttsVoice || '').trim();
        const normalizedVoice = selectedVoiceRaw.toLowerCase();
        const alertLanguage = dasdecAlertLanguage(endecMode);
        const englishSpoken = alertLanguage !== "es"
            && (window.announcementType === "tts" || (allowCustomAudio && window.announcementType === "custom"));

        if (alertLanguage === "es") {
            await appendDasdecSpanishPart(header, { afterEnglish: false });
        }

        else if (window.announcementType === "tts") {
            if (normalizedVoice === "wasm") {
                if (await validateMarkupAndText(voiceBackendMap, window.ttsVoice, window.ttsText || "") !== true) {
                    addStatus("Your text contains invalid or incomplete phoneme codes for the selected backend. This text will not be processed by the voice correctly. There will instead be silence. Try getting rid of ANY phoneme markups, if you're trying to use the WebAssembly voices.", "ERROR");
                    document.getElementById("generate").disabled = false;
                    document.getElementById("save").disabled = false;
                    generate_silence(Math.floor(SAMPLE_RATE * 1));
                    return;
                }
                const pcmRaw = await getPiperPcm(window.ttsText, SAMPLE_RATE, { ensureLoaded: ensurePiper, reportStatus: piperReportStatus });
                if (pcmRaw) {
                    appendAnnouncement(pcmRaw);
                } else {
                    generate_silence(Math.floor(SAMPLE_RATE * 1));
                }
            }

            else if (normalizedVoice === "nanotts") {
                const announcementText = (window.ttsText || '').trim();
                if (!announcementText) {
                    addStatus("NanoTTS requires announcement text. There will instead be silence.", "ERROR");
                    generate_silence(Math.floor(SAMPLE_RATE * 1));
                } else {
                    try {
                        if (await validateMarkupAndText(voiceBackendMap, window.ttsVoice, window.ttsText || "") !== true) {
                            addStatus("Your text contains invalid or incomplete phoneme codes for the selected backend. This text will not be processed by the voice correctly. There will instead be silence. Try getting rid of ANY phoneme markups, if you're trying to use the WebAssembly voices.", "ERROR");
                            document.getElementById("generate").disabled = false;
                            document.getElementById("save").disabled = false;
                            generate_silence(Math.floor(SAMPLE_RATE * 1));
                            return;
                        }
                        const result = await nanoTts.synth(announcementText);
                        if (result?.pcm?.length) {
                            const resampled = resamplePcm(result.pcm, result.sampleRate, SAMPLE_RATE);
                            appendAnnouncement(resampled);
                        } else {
                            addStatus("NanoTTS did not return audio. There will instead be silence.", "ERROR");
                            generate_silence(Math.floor(SAMPLE_RATE * 1));
                        }
                    } catch (error) {
                        console.error(error);
                        addStatus("NanoTTS generation failed. There will instead be silence.", "ERROR");
                        generate_silence(Math.floor(SAMPLE_RATE * 1));
                    }
                }
            }

            else if (parseSpfyVoiceId(normalizedVoice) !== null || normalizedVoice === "acuvoice") {
                const announcementText = (window.ttsText || '').trim();
                const spfyVoice = parseSpfyVoiceId(normalizedVoice);
                const engine = spfyVoice !== null ? getSpfyEngine() : getAcuEngine();
                const engineLabel = spfyVoice !== null ? "Speechify" : "AcuVoice";
                if (!announcementText) {
                    addStatus(`${engineLabel} requires announcement text. There will instead be silence.`, "ERROR");
                    generate_silence(Math.floor(SAMPLE_RATE * 1));
                } else {
                    try {
                        if (await validateMarkupAndText(voiceBackendMap, window.ttsVoice, window.ttsText || "") !== true) {
                            addStatus("Your text contains invalid or incomplete phoneme codes for the selected backend. This text will not be processed by the voice correctly. There will instead be silence. Try getting rid of ANY phoneme markups, if you're trying to use the WebAssembly voices.", "ERROR");
                            document.getElementById("generate").disabled = false;
                            document.getElementById("save").disabled = false;
                            generate_silence(Math.floor(SAMPLE_RATE * 1));
                            return;
                        }
                        const result = await engine.synth(announcementText, { reportStatus: piperReportStatus, onProgress: setVoiceDownloadProgress, voice: spfyVoice });
                        if (result?.pcm?.length) {
                            const resampled = resamplePcm(result.pcm, result.sampleRate, SAMPLE_RATE);
                            if (spfyVoice !== null && document.getElementById('shouldBitcrushSpeechify')?.checked === true) {
                                const normalized = levelTtsPcm(resampled, { targetDb: 3, maxGainDb: 24, softClip: cl, softClipK: 1.6 });
                                const bitcrushed = await bitcrushSpeechifyPcm(normalized, SAMPLE_RATE);
                                const bitcrushedPcm = bitcrushed.sampleRate === SAMPLE_RATE
                                    ? bitcrushed.pcm
                                    : resamplePcmSinc(bitcrushed.pcm, bitcrushed.sampleRate, SAMPLE_RATE);
                                generate_silence(silenceSamples("attentionToMessage"));
                                appendAnnouncementPcm(bitcrushedPcm);
                            } else {
                                appendAnnouncement(resampled);
                            }
                        } else {
                            addStatus(`${engineLabel} did not return audio. There will instead be silence.`, "ERROR");
                            generate_silence(Math.floor(SAMPLE_RATE * 1));
                        }
                    } catch (error) {
                        console.error(error);
                        addStatus(`${engineLabel} generation failed. There will instead be silence.`, "ERROR");
                        generate_silence(Math.floor(SAMPLE_RATE * 1));
                    }
                }
            }

            else if (parseEspeakVoiceId(normalizedVoice) !== null) {
                const announcementText = (window.ttsText || '').trim();
                const espeakVoice = parseEspeakVoiceId(normalizedVoice);
                if (!announcementText) {
                    addStatus("eSpeak NG requires announcement text. There will instead be silence.", "ERROR");
                    generate_silence(Math.floor(SAMPLE_RATE * 1));
                } else {
                    try {
                        if (await validateMarkupAndText(voiceBackendMap, window.ttsVoice, window.ttsText || "") !== true) {
                            addStatus("Your text contains invalid or incomplete phoneme codes for the selected backend. This text will not be processed by the voice correctly. There will instead be silence. Try getting rid of ANY phoneme markups, if you're trying to use the WebAssembly voices.", "ERROR");
                            document.getElementById("generate").disabled = false;
                            document.getElementById("save").disabled = false;
                            generate_silence(Math.floor(SAMPLE_RATE * 1));
                            return;
                        }
                        const result = await getEspeakEngine().synth(announcementText, {
                            reportStatus: piperReportStatus,
                            onProgress: setVoiceDownloadProgress,
                            voice: espeakVoice,
                            rate: espeakRateFromSlider(document.getElementById("ttsRate")?.value || "0"),
                            pitch: espeakPitchFromSlider(document.getElementById("ttsPitch")?.value || "0"),
                        });
                        if (result?.pcm?.length) {
                            const resampled = resamplePcmSinc(result.pcm, result.sampleRate, SAMPLE_RATE);
                            appendAnnouncement(resampled);
                        } else {
                            addStatus("eSpeak NG did not return audio. There will instead be silence.", "ERROR");
                            generate_silence(Math.floor(SAMPLE_RATE * 1));
                        }
                    } catch (error) {
                        console.error(error);
                        addStatus("eSpeak NG generation failed. There will instead be silence.", "ERROR");
                        generate_silence(Math.floor(SAMPLE_RATE * 1));
                    }
                }
            }

            else if (normalizedVoice.startsWith('ios-native:')) {
                const announcementText = (window.ttsText || '').trim();
                if (!announcementText) {
                    addStatus("Native TTS requires announcement text. There will instead be silence.", "ERROR");
                    generate_silence(Math.floor(SAMPLE_RATE * 1));
                } else if (window.EASBridge) {
                    addStatus("Generating native iOS TTS audio...");
                    const voiceId = selectedVoiceRaw.slice('ios-native:'.length);
                    const ttsRate = window._nativeTtsRate ?? 0.5;
                    const ttsPitch = window._nativeTtsPitch ?? 1.0;

                    const nativeTTSResult = await new Promise((resolve) => {
                        window.EASBridge.on('encoder:nativeTTSResult', (result) => {
                            resolve(result);
                        });
                        window.EASBridge.send('encoder:nativeTTS', {
                            text: announcementText,
                            voiceId: voiceId,
                            rate: ttsRate,
                            pitch: ttsPitch,
                        });
                    });

                    if (nativeTTSResult.error) {
                        addStatus("Native TTS error: " + nativeTTSResult.error + ". There will instead be silence.", "ERROR");
                        generate_silence(Math.floor(SAMPLE_RATE * 1));
                    } else if (nativeTTSResult.base64) {
                        const binary = atob(nativeTTSResult.base64);
                        const bytes = new Uint8Array(binary.length);
                        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
                        const audioContext = new (window.AudioContext || window.webkitAudioContext)();
                        const buffer = await audioContext.decodeAudioData(bytes.buffer);
                        const pcmRaw = buffer.getChannelData(0);
                        const resampled = resamplePcm(pcmRaw, buffer.sampleRate, SAMPLE_RATE);
                        appendAnnouncement(resampled);
                        addStatus("Native TTS audio generated successfully.");
                    } else {
                        addStatus("Native TTS returned no audio. There will instead be silence.", "ERROR");
                        generate_silence(Math.floor(SAMPLE_RATE * 1));
                    }
                } else {
                    addStatus("Native TTS is not available in this environment. There will instead be silence.", "ERROR");
                    generate_silence(Math.floor(SAMPLE_RATE * 1));
                }
            }

            else if (selectedVoiceRaw) {
                if (await validateMarkupAndText(voiceBackendMap, window.ttsVoice, window.ttsText || "") !== true) {
                    addStatus("Your text contains invalid or incomplete phoneme codes for the selected backend. This will not be processed by the voice correctly. There will instead be silence.", "ERROR");
                    document.getElementById("generate").disabled = false;
                    document.getElementById("save").disabled = false;
                    generate_silence(Math.floor(SAMPLE_RATE * 1));
                    return;
                }

                await webTTSGenerate(useOverrideTZ, header);
            }

            else {
                generate_silence(Math.floor(SAMPLE_RATE * 1));
            }
        }

        else if (allowCustomAudio && window.announcementType === "custom") {
            let customAudioFile = document.getElementById("customAudioFile")?.files?.[0];
            let customSource = customAudioFile || window._nativeCustomAudioBuffer;
            if (customSource) {
                const decodedCustom = await decodeEncoderAudio(customSource, 0);
                let pcm = resamplePcm(decodedCustom.pcm, decodedCustom.sampleRate, SAMPLE_RATE);
                if (document.getElementById("enable-vmify-custom")?.checked) {
                    const vmifyIntensityEl = document.getElementById("vmify-custom-intensity");
                    const vmifyIntensity = vmifyIntensityEl ? parseFloat(vmifyIntensityEl.value) : 1;
                    pcm = vmifyPcm(pcm, SAMPLE_RATE, { intensity: Number.isFinite(vmifyIntensity) ? vmifyIntensity : 1 });
                }
                generate_silence(silenceSamples("attentionToMessage"));
                appendAnnouncementPcm(pcm);
            }
            else {
                addStatus("You must select a custom audio file when using Custom Audio! There will instead be silence.", "ERROR");
                generate_silence(Math.floor(SAMPLE_RATE * 1));
            }
        }

        if (alertLanguage === "en-es") {
            await appendDasdecSpanishPart(header, { afterEnglish: englishSpoken });
        }

        applyMessageTimeLimit();
        markPart("eom");
        if (tone !== null) {
            switch (tone.toString()) {
                case "0":
                    create_eom_tones(postPcm);
                    break;
                case "1":
                    create_eom_tones(postPcm);
                    break;
                case "2":
                    append_post_eom_audio(postPcm);
                    generate_silence(silenceSamples("eomToEnd"));
                    break;
                case "3":
                    create_eom_tones(postPcm);
                    break;
                case "4":
                    create_eom_tones(postPcm);
                    break;
                case "5":
                    create_eom_tones(postPcm);
                    break;
                case "6":
                    create_eom_tones(postPcm);
                    break;
            }
        }

        else {
            append_post_eom_audio(postPcm);
            generate_silence(silenceSamples("eomToEnd"));
        }

        const endecRate = getEndecModeProfile(endecMode).sampleRate;
        if (endecRate !== SAMPLE_RATE) {
            if (shouldEmulateEndecRate()) {
                samples = emulateSampleRate(samples, SAMPLE_RATE, endecRate);
                addStatus("Emulated " + endecRate + " Hz ENDEC sample rate.");
            } else {
                addStatus("ENDEC sample rate emulation is off; keeping full-bandwidth audio.");
            }
        }

        document.getElementById("generate").disabled = false;
        document.getElementById("save").disabled = false;
    }

    var events = document.getElementById("events");
    var originators = document.getElementById("originators");
    var hrselect = document.getElementById("hr");
    var minselect = document.getElementById("min");
    populateHourOptions();
    var timeselect = document.getElementById("time");
    var parinput = document.getElementById("par");
    var statuselem = document.getElementById("status");
    var saveb = document.getElementById("save");
    var clr = document.getElementById("clr");
    var tl = document.getElementById("tlen");
    var att = document.getElementById("att");
    var extram = document.getElementById("em");
    var clip = document.getElementById("clip");
    var stateselect = document.getElementById("stateselect");
    var countyselect = document.getElementById("countyselect");
    var spaces = document.getElementById("spaces");
    var regionselect = document.getElementById("rgselect");
    var fipsinput = document.getElementById("fipsinput");
    var fipsModeSelect = document.getElementById("fipsMode");
    var rawinput = document.getElementById("cheader");

    function selectHasValue(selectElement, value) {
        if (!selectElement) { return false; }
        return Array.from(selectElement.options || []).some(opt => opt.value === value);
    }

    function setSelectNumericValue(selectElement, value) {
        if (!selectElement) { return false; }
        const raw = String(value).trim();
        const num = parseInt(raw, 10);
        if (!Number.isFinite(num)) { return false; }
        const candidates = [num.toString().padStart(2, "0"), num.toString(), raw];
        for (const candidate of candidates) {
            if (selectHasValue(selectElement, candidate)) {
                selectElement.value = candidate;
                return true;
            }
        }
        return false;
    }

    function readSelectInt(selectElement, fallback) {
        if (!selectElement) { return fallback; }
        const num = parseInt(selectElement.value, 10);
        return Number.isFinite(num) ? num : fallback;
    }

    function getDurationCode() {
        let hours = readSelectInt(hrselect, 0);
        let minutes = readSelectInt(minselect, 0);
        if (hours < 0) { hours = 0; }
        if (minutes < 0) { minutes = 0; }
        return hours.toString().padStart(2, "0") + minutes.toString().padStart(2, "0");
    }

    const EVENT_GROUP_KEYS = ["weather", "non_weather", "administrative", "national", "unimplemented", "nws_misc", "emnet", "custom"];
    let customEventCodes = new Set();

    const EMNET_EVENT_CODES = ["ADM", "HUS", "NHW", "NPW", "SVW", "SWS", "TOM", "VAW"];

    const WEATHER_EVENT_KEYWORDS = [
        "BLIZZARD", "COASTAL FLOOD", "DUST STORM", "EXTREME WIND", "FLASH FLOOD", "FLOOD",
        "HIGH WIND", "HURRICANE", "SEVERE THUNDERSTORM", "SEVERE WEATHER", "SNOW SQUALL",
        "SPECIAL MARINE", "SPECIAL WEATHER", "STORM SURGE", "TORNADO", "TROPICAL STORM", "TSUNAMI", "WINTER STORM"
    ];

    const NON_WEATHER_EVENT_KEYWORDS = [
        "AVALANCHE", "BLUE ALERT", "CHILD ABDUCTION", "CIVIL DANGER", "CIVIL EMERGENCY",
        "EARTHQUAKE", "IMMEDIATE EVACUATION", "FIRE WARNING", "HAZARDOUS MATERIALS",
        "LAW ENFORCEMENT", "LOCAL AREA EMERGENCY", "MISSING AND ENDANGERED",
        "911 TELEPHONE OUTAGE", "NUCLEAR PLANT", "RADIOLOGICAL HAZARD", "SHELTER IN PLACE", "VOLCANO WARNING"
    ];

    const ADMIN_EVENT_KEYWORDS = ["ADMINISTRATIVE MESSAGE", "PRACTICE/DEMO", "REQUIRED WEEKLY TEST", "REQUIRED MONTHLY TEST", "NETWORK MESSAGE"];

    const NATIONAL_EVENT_KEYWORDS = ["EMERGENCY ACTION", "NATIONAL ", "INFORMATION CENTER"];

    const UNIMPLEMENTED_EVENT_KEYWORDS = ["INDUSTRIAL FIRE", "WILD FIRE WARNING", "DUST STORM WATCH", "CIVIL DANGER WATCH", "RADIOLOGICAL HAZARD WATCH", "HAZARDOUS MATERIALS WATCH", "EARTHQUAKE WATCH", "NUCLEAR PLANT TEST", "IMMEDIATE EVACUATION WARNING"];

    saveb.addEventListener("click", () => saveAudioFile());
    bindEncoderExportControls();

    let lastSpeech = { text: "", voice: "", announcementType: "" };
    let lastWavBlob = null;
    let sendMenu = null;
    function ensureSendMenu() {
        if (sendMenu) return sendMenu;
        const noAlert = () => (samples.length && alertInfo) ? "" : "generate an alert first";
        sendMenu = createSendMenu({
            label: "Send to…",
            title: "Open the generated alert in another tool",
            items: [
                {
                    tool: "splicer",
                    label: "Audio Splicer (header, tone, message and EOM on their own tracks)",
                    what: "Alert",
                    unavailable: noAlert,
                    payload: () => {
                        const payload = splicerAlertPayload();
                        if (payload) addStatus("Sent the alert to the Audio Splicer.");
                        return payload;
                    },
                },
                {
                    tool: "decoder",
                    label: "Decoder (check that the alert decodes)",
                    what: "Alert audio",
                    unavailable: () => lastWavBlob ? "" : "generate an alert first",
                    payload: () => ({ audio: decoderHandoffAudio() }),
                },
                {
                    tool: "crawl",
                    label: "Text Crawl Generator (header)",
                    what: "Header",
                    unavailable: noAlert,
                    payload: () => alertInfo ? { header: alertInfo.header } : null,
                },
            ],
        });
        sendMenu.element.id = "encoderSendMenu";
        sendMenu.setVisible(false);
        saveb.insertAdjacentElement("afterend", sendMenu.element);
        return sendMenu;
    }

    function splicerAlertPayload() {
        if (!samples.length || !alertInfo) return null;
        const pcm = Float32Array.from(samples);
        const parts = alertParts.map((p, i) => ({
            role: p.role,
            from: p.at,
            to: i + 1 < alertParts.length ? alertParts[i + 1].at : pcm.length,
        })).filter((p) => p.to > p.from);
        return {
            alert: {
                pcm,
                sampleRate: SAMPLE_RATE,
                parts,
                info: { ...alertInfo, ...lastSpeech },
            },
        };
    }

    function hasAnyEventKeyword(labelUpper, keywords) {
        for (let i = 0; i < keywords.length; i++) {
            if (labelUpper.includes(keywords[i])) {
                return true;
            }
        }
        return false;
    }

    function normalizeEventLabel(description, code) {
        const text = (description || '').toString().trim();
        if (!text) return code;
        return text.replace(/^(?:a|an)\s+/i, '').trim();
    }

    function getEventGroupKey(code, labelUpper) {
        if (customEventCodes.has(code)) {
            return "custom";
        }
        if (EMNET_EVENT_CODES.includes(code)) {
            return "emnet";
        }
        if ((code || '').startsWith('TX') || labelUpper.includes('TRANSMITTER')) {
            return "nws_misc";
        }
        if (hasAnyEventKeyword(labelUpper, UNIMPLEMENTED_EVENT_KEYWORDS)) {
            return "unimplemented";
        }
        if (hasAnyEventKeyword(labelUpper, NATIONAL_EVENT_KEYWORDS)) {
            return "national";
        }
        if (hasAnyEventKeyword(labelUpper, ADMIN_EVENT_KEYWORDS)) {
            return "administrative";
        }
        if (hasAnyEventKeyword(labelUpper, WEATHER_EVENT_KEYWORDS)) {
            return "weather";
        }
        if (hasAnyEventKeyword(labelUpper, NON_WEATHER_EVENT_KEYWORDS)) {
            return "non_weather";
        }
        return "unimplemented";
    }

    function populateEventOptions(selectElement, sameEvents) {
        if (!selectElement || !sameEvents || typeof sameEvents !== 'object') {
            return;
        }

        let customGroup = selectElement.querySelector('optgroup[data-event-group="custom"]');
        if (!customGroup) {
            customGroup = document.createElement('optgroup');
            customGroup.label = 'Custom Codes';
            customGroup.setAttribute('data-event-group', 'custom');
            selectElement.appendChild(customGroup);
        }

        const groupElements = {};
        const fragments = {};
        const optgroups = selectElement.querySelectorAll('optgroup[data-event-group]');
        for (let i = 0; i < optgroups.length; i++) {
            const groupElement = optgroups[i];
            const key = groupElement.getAttribute('data-event-group');
            if (!key) continue;
            groupElements[key] = groupElement;
            groupElement.innerHTML = '';
        }
        for (let i = 0; i < EVENT_GROUP_KEYS.length; i++) {
            fragments[EVENT_GROUP_KEYS[i]] = document.createDocumentFragment();
        }

        const eventEntries = Object.entries(sameEvents)
            .filter(([code]) => /^[A-Z0-9]{3}$/.test(code) || /^\?\?[A-Z]$/.test(code))
            .map(([code, description]) => {
                const label = normalizeEventLabel(description, code);
                return { code, label, sortKey: label.toUpperCase() };
            })
            .sort((a, b) => {
                if (a.sortKey < b.sortKey) return -1;
                if (a.sortKey > b.sortKey) return 1;
                return a.code.localeCompare(b.code);
            });

        for (let i = 0; i < eventEntries.length; i++) {
            const eventEntry = eventEntries[i];
            const groupKey = getEventGroupKey(eventEntry.code, eventEntry.sortKey);
            const option = document.createElement('option');
            option.value = eventEntry.code;
            option.textContent = groupKey === "emnet" ? eventEntry.label + " (" + eventEntry.code + ")" : eventEntry.label;
            (fragments[groupKey] || fragments.unimplemented).appendChild(option);
        }

        for (let i = 0; i < EVENT_GROUP_KEYS.length; i++) {
            const key = EVENT_GROUP_KEYS[i];
            if (groupElements[key]) {
                groupElements[key].appendChild(fragments[key]);
            }
        }
        customGroup.hidden = !customGroup.querySelector('option');

        const preferredDefault = selectElement.querySelector('option[value="TOR"]');
        if (preferredDefault) {
            selectElement.value = "TOR";
            return;
        }

        const firstOption = selectElement.querySelector('option');
        if (firstOption) {
            selectElement.value = firstOption.value;
        }
    }

    function encoderEventTable() {
        const official = window.sameEvents || {};
        const custom = customEventTable();
        customEventCodes = new Set(Object.keys(custom).filter((code) => !(code in official)));
        const table = { ...official };
        customEventCodes.forEach((code) => { table[code] = custom[code]; });
        return table;
    }

    function refreshEventOptions() {
        const previous = events ? events.value : "";
        populateEventOptions(events, encoderEventTable());
        if (previous && events.querySelector('option[value="' + previous + '"]')) {
            events.value = previous;
        }
    }

    function mountCustomEventEditor() {
        if (!events || document.getElementById("customEventsEditor")) return;
        const details = document.createElement("details");
        details.id = "customEventsEditor";
        details.className = "custom-events";
        details.innerHTML =
            '<summary>Custom event codes</summary>' +
            '<p class="custom-events__hint">Codes saved here stay in this browser. The Encoder can put them in a header, and the Decoder and Text Crawl show their names instead of "Unrecognized".</p>' +
            '<div class="custom-events__form">' +
            '<label for="customEventCode">Code</label> ' +
            '<input id="customEventCode" maxlength="3" size="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="WCN"> ' +
            '<label for="customEventName">Name</label> ' +
            '<input id="customEventName" maxlength="60" autocomplete="off" placeholder="e.g. Biological Microbe Warning"> ' +
            '<button type="button" id="customEventSave">Save code</button>' +
            '</div>' +
            '<p id="customEventMessage" class="custom-events__message" role="status" aria-live="polite"></p>' +
            '<ul id="customEventList" class="custom-events__list" aria-label="Saved custom event codes"></ul>';
        events.after(details);

        const codeInput = details.querySelector("#customEventCode");
        const nameInput = details.querySelector("#customEventName");
        const message = details.querySelector("#customEventMessage");
        const list = details.querySelector("#customEventList");

        const render = () => {
            const custom = readCustomEvents();
            list.innerHTML = "";
            const codes = Object.keys(custom);
            if (!codes.length) {
                const empty = document.createElement("li");
                empty.className = "custom-events__empty";
                empty.textContent = "No custom codes yet.";
                list.appendChild(empty);
                return;
            }
            codes.forEach((code) => {
                const item = document.createElement("li");
                const codeEl = document.createElement("code");
                codeEl.textContent = code;
                const remove = document.createElement("button");
                remove.type = "button";
                remove.className = "custom-events__remove";
                remove.textContent = "Remove";
                remove.setAttribute("aria-label", "Remove custom code " + code + ", " + custom[code]);
                remove.addEventListener("click", () => {
                    removeCustomEvent(code);
                    message.textContent = "Removed " + code + ".";
                    (list.querySelector(".custom-events__remove") || codeInput).focus();
                });
                item.append(codeEl, " " + custom[code] + " ", remove);
                list.appendChild(item);
            });
        };

        const save = () => {
            const reserved = new Set(Object.keys(window.sameEvents || {}));
            const result = addCustomEvent(codeInput.value, nameInput.value, { reserved });
            if (!result.ok) {
                message.textContent = result.error;
                return;
            }
            message.textContent = (result.replaced ? "Updated " : "Saved ") + result.code + " (" + result.name + "). It is selected under Custom Codes.";
            codeInput.value = "";
            nameInput.value = "";
            events.value = result.code;
            events.dispatchEvent(new Event("change", { bubbles: true }));
            codeInput.focus();
        };

        details.querySelector("#customEventSave").addEventListener("click", save);
        [codeInput, nameInput].forEach((input) => input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                save();
            }
        }));
        codeInput.addEventListener("input", () => {
            const upper = codeInput.value.toUpperCase().replace(/[^A-Z]/g, "");
            if (upper !== codeInput.value) codeInput.value = upper;
        });

        render();
        onCustomEventsChange(() => {
            refreshEventOptions();
            render();
        });
    }

    refreshEventOptions();
    mountCustomEventEditor();
    var NWR = 1;
    var hr = 0;
    window.locations = ["036071"];
    var locations = window.locations;
    var es = false;
    var em = false;
    var cl = false;
    var tone = NWR;
    var tlen = 10;
    let startTime = null;
    let showTime = localStorage["showTime"];
    let lastValidTimeselectValue = "";
    const TIMSELECT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

    function isTimeselectValueValid(value) {
        if (!value) { return false; }
        const match = TIMSELECT_PATTERN.exec(value.trim());
        if (!match) { return false; }
        const year = parseInt(match[1], 10);
        const month = parseInt(match[2], 10);
        const day = parseInt(match[3], 10);
        const hour = parseInt(match[4], 10);
        const minute = parseInt(match[5], 10);
        if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) { return false; }
        const candidate = new Date(year, month - 1, day, hour, minute, 0, 0);
        return candidate.getFullYear() === year &&
            candidate.getMonth() === month - 1 &&
            candidate.getDate() === day &&
            candidate.getHours() === hour &&
            candidate.getMinutes() === minute;
    }

    function guardTimeselectValue(showAlert = true) {
        const value = timeselect.value;
        if (isTimeselectValueValid(value)) {
            lastValidTimeselectValue = value.trim();
            return true;
        }
        if (showAlert) {
            alert("Invalid date/time. Please enter a valid calendar date.");
        }
        if (lastValidTimeselectValue) {
            timeselect.value = lastValidTimeselectValue;
        } else {
            stime();
        }
        return false;
    }

    function stime() {
        const currentValue = getLocalDT(new Date());
        timeselect.value = currentValue;
        lastValidTimeselectValue = currentValue;
        updateHeaderPreview();
    }

    stime();

    let nwrPronControls = null;

    function updateVoiceOptions(t) {
        const selectedVoice = t.value;
        const selectedBackend = resolveVoiceBackend(voiceBackendMap, selectedVoice);
        nwrPronControls?.setVoice(selectedVoice, selectedBackend);
        window.ttsVoice = (selectedVoice || '').trim();
        const overrideTZElements = document.getElementsByClassName('overrideTZ');
        const ttsRatePitchControls = document.getElementById('ttsRatePitchControls');

        if (selectedVoice === 'EMNet') {
            for (let i = 0; i < overrideTZElements.length; i++) {
                overrideTZElements[i].style.display = 'inline-block';
            }
        }

        else {
            for (let i = 0; i < overrideTZElements.length; i++) {
                overrideTZElements[i].style.display = 'none';
            }
        }

        const supportsProsody = backendSupportsProsody(selectedBackend);

        if (supportsProsody || parseEspeakVoiceId(window.ttsVoice) !== null) {
            ttsRatePitchControls.style.display = 'block';
        }

        else {
            ttsRatePitchControls.style.display = 'none';
        }

        const ttsVolumeRow = document.getElementById('ttsVolumeRow');
        const ttsVolumeNote = document.getElementById('ttsVolumeNote');
        if (ttsVolumeRow) ttsVolumeRow.hidden = !supportsProsody;
        if (ttsVolumeNote) ttsVolumeNote.hidden = !supportsProsody || backendSupportsVolumeBoost(selectedBackend);

        if (selectedBackend.toLowerCase().includes("spfy") || /Speechify/i.test(window.ttsVoice) || parseSpfyVoiceId(window.ttsVoice) !== null) {
            document.getElementById('shouldBitcrushSpeechifyContainer').style.display = 'inline-block';
        }

        else {
            document.getElementById('shouldBitcrushSpeechifyContainer').style.display = 'none';
        }
    }

    hrselect.addEventListener("change", function () {
        var parsedHr = parseInt(hrselect.value, 10);
        if (!Number.isFinite(parsedHr)) {
            parsedHr = 0;
            setSelectNumericValue(hrselect, 0);
        }
        hr = parsedHr;
        var previousMin = readSelectInt(minselect, 0);
        minselect.innerHTML = "";
        var nodes = getMinNodes();
        nodes.forEach(e => { minselect.appendChild(e); });
        if (!setSelectNumericValue(minselect, previousMin) && minselect.options.length) {
            minselect.value = minselect.options[0].value;
        }
    });


    window.ttsText = (document.getElementById('ttsText')?.value || '').trim();
    window.ttsVoice = (document.getElementById('ttsVoice')?.value || '').trim();

    const audioPlayback = document.getElementById("audioPlayback");
    ensureLegacyDigitalModeOption();

    let encoderMode = document.getElementById("encoderMode").value;
    let event = document.getElementById("events").value;
    let originator = document.getElementById("originators").value;
    let hour = document.getElementById("hr").value
    let minute = document.getElementById("min").value;
    let senderid = document.getElementById("par").value;
    let locationsList = locations.slice();
    let attentionTone = document.getElementById("att").value;
    let attentionToneDuration = document.getElementById("tlen").value;
    let announcementType = document.getElementById("announcementType").value;
    let overrideTZ = document.getElementById("useOverrideTZ")?.value || '';
    let ttsText = (document.getElementById('ttsText')?.value || '').trim();
    let ttsVoice = (document.getElementById('ttsVoice')?.value || '').trim();
    let rawInput = (document.getElementById("cheader")?.value || '').trim();
    let clipSignal = document.getElementById("clip").checked;
    let endecResample = shouldEmulateEndecRate();
    let overallEndecMode = document.getElementById("overallEndecMode").value;

    async function generateEas() {
        encoderMode = document.getElementById("encoderMode").value;
        let eventCode = document.getElementById("events").value;
        let originatorCode = document.getElementById("originators").value;
        hour = document.getElementById("hr").value;
        minute = readSelectInt(minselect, 0).toString().padStart(2, "0");
        senderid = document.getElementById("par").value;
        locationsList = locations.slice();
        attentionTone = document.getElementById("att").value;
        attentionToneDuration = document.getElementById("tlen").value;
        announcementType = document.getElementById("announcementType").value;
        overrideTZ = document.getElementById("useOverrideTZ")?.value || '';
        ttsText = (document.getElementById('ttsText')?.value || '').trim();
        ttsVoice = (document.getElementById('ttsVoice')?.value || '').trim();
        rawInput = (document.getElementById("cheader")?.value || '').trim();
        clipSignal = document.getElementById("clip").checked;
        endecResample = shouldEmulateEndecRate();
        overallEndecMode = document.getElementById("overallEndecMode").value;

        localStorage.setItem("eas-tools-encoder-settings", JSON.stringify({
            'encoderMode': encoderMode,
            'events': eventCode,
            'originators': originatorCode,
            'hr': hour,
            'min': minute,
            'par': senderid,
            'locs': locationsList,
            'att': attentionTone,
            'tlen': attentionToneDuration,
            'overallEndecMode': overallEndecMode,
            'announcementType': announcementType,
            'useOverrideTZ': overrideTZ,
            'ttsText': ttsText,
            'ttsVoice': ttsVoice,
            'ttsRate': document.getElementById("ttsRate")?.value || '0',
            'ttsPitch': document.getElementById("ttsPitch")?.value || '0',
            'cheader': rawInput,
            'clip': clipSignal,
            'endecResample': endecResample,
            'enable-vmify-custom': document.getElementById('enable-vmify-custom')?.checked || false,
            'announcementAutoLevel': announcementAutoLevelEnabled(),
            'announcementGain': document.getElementById('announcementGain')?.value || '0',
            'vmify-custom-intensity': document.getElementById('vmify-custom-intensity')?.value || '1',
            'silenceUniform': document.getElementById('silenceUniform')?.checked || false,
            'silencePreTone': document.getElementById('silencePreTone')?.value ?? '1000',
            'silenceHeadersToAttention': document.getElementById('silenceHeadersToAttention')?.value ?? '1000',
            'silenceAttentionToMessage': document.getElementById('silenceAttentionToMessage')?.value ?? '1000',
            'silenceMessageToEom': document.getElementById('silenceMessageToEom')?.value ?? '1000',
            'silenceEomToEnd': document.getElementById('silenceEomToEnd')?.value ?? '1000',
            'ttsMatchEndec': document.getElementById('ttsMatchEndec')?.checked || false,
            'productToTts': document.getElementById('productToTts')?.checked ?? true,
            'dasdecLanguage': document.getElementById('dasdecLanguage')?.value || 'en',
            'dasdecSpanishVoicePick': dasdecSpanishVoice(),
            'messageLimitEnabled': document.getElementById('messageLimitEnabled')?.checked || false,
            'messageLimitSeconds': document.getElementById('messageLimitSeconds')?.value ?? String(MESSAGE_LIMIT_DEFAULT_SECONDS),
            'preHeaderAudio': readPrePostChoice("pre"),
            'postEomAudio': readPrePostChoice("post"),
            'silencePreHeaderToHeaders': document.getElementById('silencePreHeaderToHeaders')?.value ?? String(prePostOverrides.preGap ?? PRE_POST_GAP_FALLBACK_MS),
            'silenceEomToPostEom': document.getElementById('silenceEomToPostEom')?.value ?? String(prePostOverrides.postGap ?? PRE_POST_GAP_FALLBACK_MS)
        }));

        samples = [];
        startTime = performance.now();
        cl = clipSignal;

        var par = parinput.value;
        if (par.length < 8) {
            var neededPadding = 8 - par.length;
            par += " ".repeat(neededPadding);
        }
        if (locations.length < 1) { addStatus("There must be at least one location!", "ERROR"); return; }

        if (!guardTimeselectValue()) { return; }

        var time = new Date(timeselect.value);
        var originator = originators.value;
        var event = events.value;
        tlen = parseInt(tl.value);
        var l = getDurationCode();
        if (!/^\d{4}$/.test(l)) {
            addStatus("Invalid purge time selection, please re-select the duration!", "ERROR");
            return;
        }
        tone = parseInt(att.value);
        var usesCustomHeader = (window.useCustom && window.mode === "header");
        var customHeaderValue = rawinput.value;

        if (usesCustomHeader) {
            const resolved = resolveHeaderInput(rawinput.value);
            if (!resolved.ok) {
                alert(resolved.error);
                return;
            }
            customHeaderValue = resolved.header;
            if (resolved.notes) {
                resolved.notes.forEach(function (n, i) { addStatus(n, i ? "ERROR" : undefined); });
            }
        }

        const useOverrideTZ = (document.getElementById('useOverrideTZ')?.value || '').trim();
        const header = create_header_string(originator, event, locations, l, time, par);

        if (!window.ttsText && window.ttsVoice !== "EMNet" && window.announcementType === "tts") {
            alert("TTS text is required.");
            return;
        }

        const allowCustomAudio = window.announcementType === "custom";
        await create_alert_async(usesCustomHeader ? customHeaderValue : header, useOverrideTZ, { allowCustomAudio }).catch((error) => {
            console.error("Error generating alert:", error);
            addStatus("Error generating alert: " + error.message, "ERROR");
            throw error;
        });

        var elapsedMs = performance.now() - startTime;
        var minutes = Math.floor(elapsedMs / 60000);
        var seconds = Math.floor((elapsedMs % 60000) / 1000);
        var hundredths = Math.floor((elapsedMs % 1000) / 10);
        var timeTaken = ", Time taken to generate: " + (minutes.toString().padStart(2, "0") === "00" ? "" : minutes.toString().padStart(2, "0") + ":") + seconds.toString().padStart(2, "0") + "." + hundredths.toString().padStart(2, "0") + (minutes.toString().padStart(2, "0") !== "00" ? "m" : "s");

        saveb.style.display = "inline-block";
        lastSpeech = { text: window.ttsText || "", voice: window.ttsVoice || "", announcementType: window.announcementType || "" };
        ensureSendMenu().setVisible(true);
        addStatus("EAS Generated! Samples: " + samples.length.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (showTime ? timeTaken : ""));
        addStatus("Generated header: <br class=\"mobileBreak\"><pre class=\"generatedHeader\">" + (usesCustomHeader ? customHeaderValue : header) + "</pre>");

        const playbackElement = audioPlayback ?? (() => {
            const el = document.createElement("audio");
            el.id = "audioPlayback";
            document.querySelector(".control-panel")?.appendChild(el);
            return el;
        })();

        if (playbackElement.dataset.objectUrl) {
            URL.revokeObjectURL(playbackElement.dataset.objectUrl);
        }

        wav.fromScratch(1, SAMPLE_RATE, '32', samples.map(sampleToInt32));
        const wavBuffer = wav.toBuffer().buffer;
        const wavBlob = new Blob([new DataView(wavBuffer)], { type: 'audio/wav' });
        lastWavBlob = wavBlob;
        decoderHandoffBlob = null;
        const wavUrl = URL.createObjectURL(wavBlob);
        playbackElement.dataset.objectUrl = wavUrl;
        playbackElement.setAttribute("src", wavUrl);
        playbackElement.src = wavUrl;
        playbackElement.style.display = "block";
        playbackElement.style.visibility = "visible";
        playbackElement.controls = true;
        playbackElement.autoplay = false;
        playbackElement.load();
    }

    function addStatus(stat, type = "LOG") {
        var new_status = document.createElement("div");
        var d = new Date();
        new_status.innerHTML = zero_pad_int(d.getHours().toString() % 12 || 12, 2) + ":" + zero_pad_int(d.getMinutes().toString(), 2) + ":" + zero_pad_int(d.getSeconds().toString(), 2) + " " + (d.getHours() >= 12 ? "PM" : "AM") + " [" + type + "]: " + stat;
        statuselem.appendChild(new_status);
        clr.style.display = "inline-block";
    }

    function resetStatus() {
        statuselem.innerHTML = "";
        clr.disabled = true;
    }

    let __voiceDownloadUI = null;
    let __voiceDownloadPct = -1;
    function ensureVoiceDownloadUI() {
        if (__voiceDownloadUI || !statuselem) return __voiceDownloadUI;
        const wrap = document.createElement("div");
        wrap.style.cssText = "display:none;margin:4px 0";
        const label = document.createElement("div");
        label.style.cssText = "font-size:0.9em;opacity:0.85;margin-bottom:2px";
        const track = document.createElement("div");
        track.style.cssText = "height:6px;background:#333;border-radius:3px;overflow:hidden";
        track.setAttribute("role", "progressbar");
        track.setAttribute("aria-label", "Voice download progress");
        track.setAttribute("aria-valuemin", "0");
        track.setAttribute("aria-valuemax", "100");
        track.setAttribute("aria-valuenow", "0");
        track.setAttribute("aria-valuetext", "0%");
        const bar = document.createElement("div");
        bar.style.cssText = "height:100%;width:0%;background:#7ae37a;transition:width .1s linear";
        track.appendChild(bar);
        wrap.appendChild(label);
        wrap.appendChild(track);
        statuselem.appendChild(wrap);
        __voiceDownloadUI = { wrap, label, track, bar };
        return __voiceDownloadUI;
    }

    function setVoiceDownloadProgress(progress) {
        const ui = ensureVoiceDownloadUI();
        if (!ui) return;
        if (!progress) {
            ui.wrap.style.display = "none";
            __voiceDownloadPct = -1;
            return;
        }
        if (statuselem.lastChild !== ui.wrap) statuselem.appendChild(ui.wrap);
        const mb = (n) => (n / 1048576).toFixed(1);
        const frac = progress.total ? Math.min(1, progress.loaded / progress.total) : 0;
        const pct = Math.round(frac * 100);
        ui.wrap.style.display = "block";
        ui.bar.style.width = pct + "%";
        ui.label.textContent = progress.total
            ? `Downloading ${progress.label} (${mb(progress.loaded)} / ${mb(progress.total)} MB)`
            : `Downloading ${progress.label}...`;
        if (pct !== __voiceDownloadPct) {
            __voiceDownloadPct = pct;
            ui.track.setAttribute("aria-valuenow", String(pct));
            ui.track.setAttribute("aria-valuetext", pct + "%");
        }
        clr.style.display = "inline-block";
    }

    function normalizeFipsCode(code, fallbackSubdiv) {
        if (!code) return "";
        const digits = code.toString().replace(/\D/g, "");

        if (fipsModeSelect && fipsModeSelect.value === "ca") {
            let subdiv, caCode;
            if (digits.length === 6) {
                subdiv = digits.charAt(0);
                caCode = digits.slice(1);
            } else if (digits.length === 5) {
                subdiv = fallbackSubdiv;
                caCode = digits;
            } else {
                return "";
            }
            if (!/^\d$/.test(subdiv || "")) return "";
            return subdiv + caCode;
        }

        let subdiv = "";
        let st = "";
        let co = "";

        if (digits.length === 6) {
            subdiv = digits.charAt(0);
            st = digits.slice(1, 3);
            co = digits.slice(3, 6);
        } else if (digits.length === 5) {
            subdiv = fallbackSubdiv;
            st = digits.slice(0, 2);
            co = digits.slice(2, 5);
        } else {
            return "";
        }

        if (!/^\d$/.test(subdiv || "")) return "";
        return subdiv + st + co;
    }

    function isKnownFips(code) {
        if (rgn[code.charAt(0)] === undefined) return false;
        if (fipsModeSelect && fipsModeSelect.value === "ca") return !!canadaCounty[code.slice(1)];
        const countyForState = county[code.slice(1, 3)];
        return !!countyForState && countyForState[code.slice(3, 6)] !== undefined;
    }

    function currentFallbackSubdiv() {
        return (regionselect?.value || "0").toString().charAt(0) || "0";
    }

    function addLocationCodes(rawCodes, fallbackSubdiv) {
        const existing = new Set(locations);
        const invalid = [];
        const added = [];
        const duplicates = [];
        const custom = [];

        for (let i = 0; i < rawCodes.length; i++) {
            const normalized = normalizeFipsCode(rawCodes[i], fallbackSubdiv);
            if (!normalized) {
                invalid.push(rawCodes[i]);
                continue;
            }
            if (existing.has(normalized)) {
                duplicates.push(normalized);
                continue;
            }
            existing.add(normalized);
            locations.push(normalized);
            added.push(normalized);
            if (!isKnownFips(normalized)) custom.push(normalized);
        }

        if (added.length > 0) {
            updateTable();
        }
        return { added, duplicates, invalid, custom };
    }

    function addLoc() {
        const fallbackSubdiv = currentFallbackSubdiv();
        const manualInput = (fipsinput?.value || "").trim();
        const rawCodes = manualInput
            ? manualInput.split("-").map(code => code.trim()).filter(Boolean)
            : [(regionselect.value || "").toString() + (stateselect.value || "").toString() + (countyselect.value || "").toString()];
        const result = addLocationCodes(rawCodes, fallbackSubdiv);
        const invalid = result.invalid;
        const addedCount = result.added.length;
        const duplicateCount = result.duplicates.length;

        if (addedCount === 1) {
            encoderAnnounce("Added " + spokenLocation(result.added[0]) + ". " + locationCountText() + ".");
        } else if (addedCount > 1) {
            encoderAnnounce("Added " + addedCount + " locations. " + locationCountText() + ".");
        }

        if (addedCount === 0 && duplicateCount > 0 && invalid.length === 0) {
            addStatus("You can't add the same location code twice!");
            encoderAnnounce("That location is already in the list.");
            return;
        }

        if (invalid.length) {
            addStatus("Skipped malformed FIPS code(s), which need 6 digits (or 5 plus the Region above): " + invalid.join(", "), "ERROR");
        }

        const named = result.custom.filter((code) => customLocationName(code));
        const unnamed = result.custom.filter((code) => !customLocationName(code));
        if (named.length) {
            addStatus("Added your saved custom location code(s): " + named.map((code) => code + " (" + customLocationName(code) + ")").join(", ") + ".");
        }
        if (unnamed.length) {
            addStatus("Added custom FIPS code(s) that are not in the location tables: " + unnamed.join(", ") + ". They go into the header as-is; save a name for them under \"Custom location codes\" so the Decoder and Text Crawl can show it.", "WARN");
        }

        if (duplicateCount > 0 && addedCount > 0) {
            addStatus("Skipped duplicate FIPS code(s): " + duplicateCount.toString(), "WARN");
        }
    }

    function describeLocation(code) {
        const isCA = fipsModeSelect && fipsModeSelect.value === "ca";
        const re = code.charAt(0);
        const region = rgn[re] || re;
        if (isCA) {
            const caCode = code.slice(1);
            return { name: canadaCounty[caCode] || customLocationName(code) || "Custom code", area: caProvinces[caCode.charAt(0)] || "Unknown", region };
        }
        const st = code.slice(1, 3);
        const co = code.slice(3, 6);
        let name = (county[st] && county[st][co]) || customLocationName(code) || "Custom code";
        if (co == "000" && st !== "00") { name = "Entire State"; }
        return { name, area: state[st] || st, region };
    }

    function spokenLocation(code) {
        const d = describeLocation(code);
        let text = d.name === "Entire State" ? "all of " + d.area : d.name;
        if (d.name !== "Entire State" && d.area && d.area !== "Unknown" && d.name.indexOf(d.area) === -1) {
            text += ", " + d.area;
        }
        if (d.region && d.region !== "0") {
            text += " (" + d.region + ")";
        }
        return text;
    }

    function locationCountText() {
        return locations.length + (locations.length === 1 ? " location" : " locations") + " in the list";
    }

    function removeLocationAt(index, restoreFocus) {
        if (!Number.isInteger(index) || index < 0 || index >= locations.length) return;
        const code = locations[index];
        const spoken = spokenLocation(code);
        locations.splice(index, 1);
        updateTable();
        encoderAnnounce("Removed " + spoken + ". " + locationCountText() + ".");
        if (!restoreFocus) return;
        const buttons = document.querySelectorAll("#container .loc-remove");
        const target = buttons[Math.min(index, buttons.length - 1)]
            || document.getElementById("locSearch")
            || document.querySelector("[data-encoder-add-loc]");
        if (target) target.focus();
    }

    function updateTable() {
        var fcont = document.getElementById("container");
        locations = window.locations;
        fcont.innerHTML = "";
        for (var i = 0; i < locations.length; i++) {
            const d = describeLocation(locations[i]);
            var tr = document.createElement("tr");
            var c = document.createElement("td");
            var s = document.createElement("td");
            var l = document.createElement("td");
            var r = document.createElement("td");
            var x = document.createElement("td");
            c.innerText = locations[i];
            l.innerText = d.name;
            s.innerText = d.area;
            r.innerText = d.region;
            const removeButton = document.createElement("button");
            removeButton.type = "button";
            removeButton.className = "loc-remove";
            removeButton.textContent = "Remove";
            removeButton.setAttribute("aria-label", "Remove " + spokenLocation(locations[i]) + ", " + locations[i]);
            removeButton.setAttribute("data-val", i.toString());
            removeButton.addEventListener("click", function (e) {
                e.stopPropagation();
                removeLocationAt(parseInt(this.getAttribute("data-val"), 10), true);
            });
            x.appendChild(removeButton);
            tr.appendChild(l); tr.appendChild(s); tr.appendChild(r); tr.appendChild(c); tr.appendChild(x);
            tr.setAttribute("class", "entry");
            tr.setAttribute("data-val", i.toString());
            tr.addEventListener("click", function () { removeLocationAt(parseInt(this.getAttribute("data-val"), 10), false); });
            fcont.appendChild(tr);
        }
        if (typeof updateHeaderPreview === "function") updateHeaderPreview();
        if (typeof refreshLocationSearchMarks === "function") refreshLocationSearchMarks();
    }
    updateTable();

    const stateLabel = document.querySelector('label[for="stateselect"]');
    const countyLabel = document.querySelector('label[for="countyselect"]');
    const regionLabel = document.querySelector('label[for="rgselect"]');
    const fipsTableHeaders = document.querySelectorAll('#fips tr.title td');

    function updateCounties(stateCode) {
        countyselect.innerHTML = "";
        if (stateCode !== "00") {
            let entState = document.createElement("option");
            entState.value = "000";
            entState.innerText = "Entire State";
            countyselect.appendChild(entState);
        }
        Object.keys(county[stateCode]).sort().forEach(e => {
            var option = document.createElement("option");
            option.innerHTML = county[stateCode][e];
            option.setAttribute("value", e);
            countyselect.appendChild(option);
        });
    }

    function updateCALocations(provDigit) {
        countyselect.innerHTML = "";
        const locs = caLocationsByProvince[provDigit] || {};
        if (locs["0000"]) {
            let entProv = document.createElement("option");
            entProv.value = "0000";
            entProv.innerText = "Entire Province";
            countyselect.appendChild(entProv);
        }
        Object.keys(locs).sort().forEach(e => {
            if (e === "0000") return;
            var option = document.createElement("option");
            option.innerHTML = locs[e];
            option.setAttribute("value", e);
            countyselect.appendChild(option);
        });
    }

    function populateUSSelectors() {
        stateselect.innerHTML = "";
        Object.keys(state).sort().forEach(e => {
            var option = document.createElement("option");
            option.innerHTML = state[e];
            option.setAttribute("value", e);
            stateselect.appendChild(option);
        });
        updateCounties("00");

        regionselect.innerHTML = "";
        Object.keys(rgn).sort().forEach(e => {
            var option = document.createElement("option");
            option.innerHTML = rgn[e];
            option.setAttribute("value", e);
            regionselect.appendChild(option);
        });
        if (stateLabel) stateLabel.textContent = "State:\u00a0";
        if (countyLabel) countyLabel.textContent = "County:";
        if (fipsTableHeaders.length >= 2) {
            fipsTableHeaders[0].textContent = "County";
            fipsTableHeaders[1].textContent = "State";
        }
    }

    function populateCASelectors() {
        stateselect.innerHTML = "";
        Object.keys(caProvinces).sort().forEach(e => {
            var option = document.createElement("option");
            option.innerHTML = caProvinces[e];
            option.setAttribute("value", e);
            stateselect.appendChild(option);
        });
        updateCALocations(Object.keys(caProvinces).sort()[0] || "0");

        if (stateLabel) stateLabel.textContent = "Province:\u00a0";
        if (countyLabel) countyLabel.textContent = "Location:";
        if (fipsTableHeaders.length >= 2) {
            fipsTableHeaders[0].textContent = "Location";
            fipsTableHeaders[1].textContent = "Province";
        }
    }

    stateselect.addEventListener("change", function () {
        if (fipsModeSelect && fipsModeSelect.value === "ca") {
            updateCALocations(stateselect.value);
        } else {
            updateCounties(stateselect.value);
        }
    });

    if (fipsModeSelect) {
        const wxrOption = originators ? originators.querySelector('option[value="WXR"]') : null;
        fipsModeSelect.addEventListener("change", function () {
            locations.length = 0;
            updateTable();
            if (fipsModeSelect.value === "ca") {
                populateCASelectors();
                if (wxrOption) wxrOption.textContent = "Environment Canada";
            } else {
                populateUSSelectors();
                if (wxrOption) wxrOption.textContent = "National Weather Service";
            }
            resetLocationSearch();
        });
    }

    populateUSSelectors();

    async function ensureSearchableSelect() {
        if (!document.querySelector('link[href$="searchable-select.css"]')) {
            const link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = new URL('../css/searchable-select.css', import.meta.url).href;
            document.head.appendChild(link);
        }
        if (!window.EASSearchableSelect) {
            try {
                await import('./searchable-select.js');
            } catch (error) {
                console.error("Unable to load the searchable select component.", error);
            }
        }
        return window.EASSearchableSelect || null;
    }

    const searchableSelect = await ensureSearchableSelect();
    if (searchableSelect) {
        for (const select of [stateselect, countyselect]) {
            searchableSelect.enhance(select, {
                placeholder: "Type to filter...",
                emptyText: "No matches.",
                className: "encoder-loc-combo"
            });
        }
    }

    const LOCATION_SEARCH_MAX_RESULTS = 100;
    var locationSearch = null;

    function buildLocationSearchIndex(mode = (fipsModeSelect && fipsModeSelect.value) || "us") {
        const entries = [];
        if (mode === "ca") {
            Object.keys(canadaCounty).forEach((code) => {
                const name = canadaCounty[code];
                const province = caProvinces[code.charAt(0)] || "";
                const isWhole = code.slice(1) === "0000";
                const label = (!isWhole && province) ? name + ", " + province : name;
                entries.push({ code, label, hay: (label + " " + code + (isWhole ? " entire all province" : "")).toLowerCase() });
            });
        } else {
            const fullNames = {};
            Object.entries(window.abbrvs || {}).forEach(([full, abbr]) => { fullNames[abbr] = full; });
            Object.keys(county).forEach((st) => {
                const abbr = state[st] || "";
                const full = fullNames[abbr] || "";
                Object.keys(county[st]).forEach((co) => {
                    const name = county[st][co];
                    let label = name;
                    if (co !== "000" && abbr.length === 2 && !/,\s*[A-Z]{2}$/.test(name)) {
                        label = name + ", " + abbr;
                    }
                    const extra = co === "000" ? " entire state all" : "";
                    entries.push({ code: st + co, label, hay: (label + " " + abbr + " " + full + " " + st + co + extra).toLowerCase() });
                });
            });
        }
        const listed = new Set(entries.map((entry) => entry.code));
        Object.entries(readCustomLocations()).forEach(([code, name]) => {
            if (listed.has(code)) return;
            entries.push({ code, label: name + " (custom)", hay: (name + " " + code + " custom").toLowerCase() });
        });
        entries.sort((a, b) => a.label.localeCompare(b.label));
        return entries;
    }

    function resetLocationSearch() {
        if (!locationSearch) return;
        locationSearch.index = null;
        locationSearch.input.value = "";
        locationSearch.close();
    }

    function refreshLocationSearchMarks() {
        if (locationSearch && locationSearch.isOpen()) locationSearch.render(false);
    }

    function initLocationSearch() {
        const input = document.getElementById("locSearch");
        const list = document.getElementById("locSearchList");
        if (!input || !list) return null;
        const countRegion = document.getElementById("locSearchCount");
        const ls = { input, list, index: null, results: [], active: -1, open: false };

        const ensureIndex = () => {
            if (!ls.index) ls.index = buildLocationSearchIndex();
            return ls.index;
        };

        const filter = (query) => {
            const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
            const index = ensureIndex();
            if (!terms.length) return index.slice();
            const first = terms[0];
            const scored = [];
            for (let i = 0; i < index.length; i++) {
                const entry = index[i];
                let ok = true;
                for (let t = 0; t < terms.length; t++) {
                    if (entry.hay.indexOf(terms[t]) === -1) {
                        ok = false;
                        break;
                    }
                }
                if (!ok) continue;
                const label = entry.label.toLowerCase();
                let score = 2;
                if (label.startsWith(first)) score = 0;
                else if (label.indexOf(" " + first) !== -1) score = 1;
                scored.push({ entry, score, i });
            }
            scored.sort((a, b) => (a.score - b.score) || (a.i - b.i));
            return scored.map((s) => s.entry);
        };

        const optionId = (i) => "locSearchOpt-" + i;

        const setActive = (i) => {
            const prev = ls.active >= 0 ? document.getElementById(optionId(ls.active)) : null;
            if (prev) {
                prev.classList.remove("is-active");
                prev.setAttribute("aria-selected", "false");
            }
            ls.active = i;
            const li = i >= 0 ? document.getElementById(optionId(i)) : null;
            if (li) {
                li.classList.add("is-active");
                li.setAttribute("aria-selected", "true");
                input.setAttribute("aria-activedescendant", li.id);
                const lr = list.getBoundingClientRect();
                const ir = li.getBoundingClientRect();
                if (ir.top < lr.top) list.scrollTop -= (lr.top - ir.top);
                else if (ir.bottom > lr.bottom) list.scrollTop += (ir.bottom - lr.bottom);
            } else {
                input.removeAttribute("aria-activedescendant");
            }
        };

        const render = (announceCount) => {
            const subdiv = currentFallbackSubdiv();
            const added = new Set(locations);
            const shown = Math.min(ls.results.length, LOCATION_SEARCH_MAX_RESULTS);
            const frag = document.createDocumentFragment();
            for (let i = 0; i < shown; i++) {
                const entry = ls.results[i];
                const fullCode = subdiv + entry.code;
                const isAdded = added.has(fullCode);
                const li = document.createElement("li");
                li.id = optionId(i);
                li.className = "loc-search__opt" + (isAdded ? " is-added" : "");
                li.setAttribute("role", "option");
                li.setAttribute("aria-selected", "false");
                li.setAttribute("aria-label", entry.label + ", " + fullCode + (isAdded ? ", already added" : ""));
                li.dataset.index = String(i);
                const name = document.createElement("span");
                name.className = "loc-search__name";
                name.textContent = entry.label;
                const code = document.createElement("span");
                code.className = "loc-search__code";
                code.textContent = isAdded ? fullCode + " ✓" : fullCode;
                li.appendChild(name);
                li.appendChild(code);
                frag.appendChild(li);
            }
            if (!ls.results.length) {
                const empty = document.createElement("li");
                empty.className = "loc-search__note";
                empty.setAttribute("role", "presentation");
                empty.textContent = "No matching locations.";
                frag.appendChild(empty);
            } else if (ls.results.length > shown) {
                const note = document.createElement("li");
                note.className = "loc-search__note";
                note.setAttribute("role", "presentation");
                note.textContent = "Showing the first " + shown + " of " + ls.results.length + " matches. Keep typing to narrow the list.";
                frag.appendChild(note);
            }
            list.replaceChildren(frag);
            const active = Math.min(ls.active, shown - 1);
            ls.active = -1;
            setActive(active);
            if (announceCount && countRegion) {
                countRegion.textContent = !ls.results.length
                    ? "No matching locations."
                    : ls.results.length + (ls.results.length === 1 ? " match" : " matches")
                    + (ls.results.length > shown ? ", showing the first " + shown : "") + ". Use the arrow keys and Enter to add.";
            }
        };

        const openList = () => {
            if (ls.open) return;
            ls.open = true;
            list.hidden = false;
            input.setAttribute("aria-expanded", "true");
        };

        const close = () => {
            ls.open = false;
            list.hidden = true;
            input.setAttribute("aria-expanded", "false");
            input.removeAttribute("aria-activedescendant");
            ls.active = -1;
        };

        const search = () => {
            const query = input.value.trim();
            if (!query) {
                close();
                ls.results = [];
                if (countRegion) countRegion.textContent = "";
                return;
            }
            ls.results = filter(query);
            ls.active = ls.results.length ? 0 : -1;
            openList();
            list.scrollTop = 0;
            render(true);
        };

        const pick = (i) => {
            const entry = ls.results[i];
            if (!entry) return;
            const result = addLocationCodes([entry.code], currentFallbackSubdiv());
            if (result.added.length) {
                encoderAnnounce("Added " + spokenLocation(result.added[0]) + ". " + locationCountText() + ".");
            } else if (result.duplicates.length) {
                encoderAnnounce(spokenLocation(result.duplicates[0]) + " is already in the list.");
            } else {
                encoderAnnounce("Could not add " + entry.label + ".");
            }
            if (ls.open) render(false);
            input.focus();
        };

        input.addEventListener("input", search);
        input.addEventListener("keydown", (e) => {
            const shown = Math.min(ls.results.length, LOCATION_SEARCH_MAX_RESULTS);
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (!ls.open) {
                    ls.results = filter(input.value.trim());
                    ls.active = ls.results.length ? 0 : -1;
                    openList();
                    render(true);
                    return;
                }
                if (!shown) return;
                let next = ls.active + (e.key === "ArrowDown" ? 1 : -1);
                if (next < 0) next = shown - 1;
                if (next >= shown) next = 0;
                setActive(next);
            } else if (e.key === "Enter") {
                if (ls.open && ls.active >= 0) {
                    e.preventDefault();
                    pick(ls.active);
                }
            } else if (e.key === "Escape") {
                if (ls.open) {
                    e.preventDefault();
                    e.stopPropagation();
                    close();
                } else if (input.value) {
                    e.preventDefault();
                    input.value = "";
                    if (countRegion) countRegion.textContent = "";
                }
            } else if (e.key === "Tab") {
                close();
            }
        });
        input.addEventListener("blur", () => close());
        list.addEventListener("mousedown", (e) => e.preventDefault());
        list.addEventListener("click", (e) => {
            const li = e.target.closest(".loc-search__opt");
            if (!li) return;
            pick(parseInt(li.dataset.index, 10));
        });
        if (regionselect) regionselect.addEventListener("change", refreshLocationSearchMarks);

        return {
            input,
            get index() { return ls.index; },
            set index(v) { ls.index = v; },
            isOpen: () => ls.open,
            render,
            close
        };
    }

    locationSearch = initLocationSearch();

    function isStandardLocationKey(key) {
        const usCounty = county[key.slice(0, 2)];
        return (!!usCounty && usCounty[key.slice(2)] !== undefined) || !!canadaCounty[key];
    }

    function refreshCustomLocationViews() {
        updateTable();
        if (locationSearch) locationSearch.index = null;
        refreshLocationSearchMarks();
    }

    function mountCustomLocationEditor() {
        const anchor = document.getElementById("locSearchCount");
        if (!anchor || document.getElementById("customLocationsEditor")) return;
        const details = document.createElement("details");
        details.id = "customLocationsEditor";
        details.className = "custom-events";
        details.innerHTML =
            '<summary>Custom location codes</summary>' +
            '<p class="custom-events__hint">Codes saved here stay in this browser. Use 2 digits for the state and 3 for the county (the Region above still sets the first header digit). The Encoder can put them in a header, and the Decoder and Text Crawl show their names instead of "FIPS Code".</p>' +
            '<div class="custom-events__form">' +
            '<label for="customLocationCode">Code</label> ' +
            '<input id="customLocationCode" maxlength="6" size="7" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="17999"> ' +
            '<label for="customLocationName">Name</label> ' +
            '<input id="customLocationName" maxlength="60" autocomplete="off" placeholder="e.g. Springfield Township, IL"> ' +
            '<button type="button" id="customLocationSave">Save code</button>' +
            '</div>' +
            '<p id="customLocationMessage" class="custom-events__message" role="status" aria-live="polite"></p>' +
            '<ul id="customLocationList" class="custom-events__list" aria-label="Saved custom location codes"></ul>';
        anchor.after(details);

        const codeInput = details.querySelector("#customLocationCode");
        const nameInput = details.querySelector("#customLocationName");
        const message = details.querySelector("#customLocationMessage");
        const list = details.querySelector("#customLocationList");

        const render = () => {
            const custom = readCustomLocations();
            list.innerHTML = "";
            const codes = Object.keys(custom);
            if (!codes.length) {
                const empty = document.createElement("li");
                empty.className = "custom-events__empty";
                empty.textContent = "No custom location codes yet.";
                list.appendChild(empty);
                return;
            }
            codes.forEach((code) => {
                const item = document.createElement("li");
                const codeEl = document.createElement("code");
                codeEl.textContent = code;
                const add = document.createElement("button");
                add.type = "button";
                add.textContent = "Add";
                add.setAttribute("aria-label", "Add custom location " + code + ", " + custom[code] + " to the alert");
                add.addEventListener("click", () => {
                    const result = addLocationCodes([code], currentFallbackSubdiv());
                    message.textContent = result.added.length
                        ? "Added " + result.added[0] + " (" + custom[code] + "). " + locationCountText() + "."
                        : "That location is already in the list.";
                });
                const remove = document.createElement("button");
                remove.type = "button";
                remove.className = "custom-events__remove";
                remove.textContent = "Remove";
                remove.setAttribute("aria-label", "Remove custom location code " + code + ", " + custom[code]);
                remove.addEventListener("click", () => {
                    removeCustomLocation(code);
                    message.textContent = "Removed " + code + ".";
                    (list.querySelector(".custom-events__remove") || codeInput).focus();
                });
                item.append(codeEl, " " + custom[code] + " ", add, " ", remove);
                list.appendChild(item);
            });
        };

        const save = () => {
            const result = addCustomLocation(codeInput.value, nameInput.value, { isReserved: isStandardLocationKey });
            if (!result.ok) {
                message.textContent = result.error;
                return;
            }
            message.textContent = (result.replaced ? "Updated " : "Saved ") + result.code + " (" + result.name + "). Use its Add button, the search box or the FIPS code box to put it in the alert.";
            codeInput.value = "";
            nameInput.value = "";
            codeInput.focus();
        };

        details.querySelector("#customLocationSave").addEventListener("click", save);
        [codeInput, nameInput].forEach((input) => input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                save();
            }
        }));
        codeInput.addEventListener("input", () => {
            const digits = codeInput.value.replace(/\D/g, "");
            if (digits !== codeInput.value) codeInput.value = digits;
        });

        render();
        onCustomLocationsChange(() => {
            refreshCustomLocationViews();
            render();
        });
    }

    mountCustomLocationEditor();

    function parseSameHeaderParam(rawHeader) {
        if (!rawHeader) {
            return null;
        }

        const sanitized = rawHeader.replace(/[ -]/g, '').toUpperCase();

        const match = sanitized.match(/ZCZC-[^\s]*/);

        if (!match) {
            return null;
        }

        const line = match[0];
        const segments = line.split('-').filter(Boolean);

        if (segments.length < 5) {
            return null;
        }

        const origin = segments[1];
        const eventCode = segments[2];
        const locationsList = [];
        let durationText = null;
        let index = 3;

        for (; index < segments.length; index++) {
            const segment = segments[index];
            if (!segment) {
                continue;
            }

            if (segment.startsWith('+')) {
                durationText = segment.slice(1);
                break;
            }

            if (segment.includes('+')) {
                const parts = segment.split('+');
                if (parts[0]) {
                    locationsList.push(parts[0]);
                }
                durationText = parts[1] || '';
                break;
            }

            locationsList.push(segment);
        }

        if (durationText == null) {
            return null;
        }

        const issue = segments[index + 1] || '';
        const station = segments[index + 2] || '';

        return {
            origin,
            event: eventCode,
            locations: locationsList,
            duration: durationText,
            issue,
            station
        };
    }

    function applyHeaderDetails(parsed) {
        if (!parsed) {
            return;
        }

        const { origin, event: eventCode, locations: locationList, duration, issue, station } = parsed;

        if (originators && origin) {
            const originOption = Array.from(originators.options || []).find(opt => opt.value === origin);
            if (originOption) {
                originators.value = origin;
            }
        }

        if (events && eventCode) {
            const eventOption = Array.from(events.options || []).find(opt => opt.value === eventCode);
            if (eventOption) {
                events.value = eventCode;
            }
        }

        if (Array.isArray(locationList) && locationList.length) {
            const validLocations = locationList.filter(code => /^\d{6}$/.test(code));
            if (validLocations.length) {
                locations.length = 0;
                validLocations.forEach(code => locations.push(code));
                updateTable();
            }
        }

        if (typeof duration === 'string' && /^\d{4}$/.test(duration) && hrselect && minselect) {
            let hours = parseInt(duration.slice(0, 2), 10);
            let mins = parseInt(duration.slice(2, 4), 10);
            if (Number.isFinite(hours) && Number.isFinite(mins)) {
                const hrValues = Array.from(hrselect.options || []).map(opt => parseInt(opt.value, 10)).filter(num => !Number.isNaN(num));
                if (hrValues.length) {
                    const maxHr = Math.max.apply(null, hrValues);
                    hours = Math.min(Math.max(hours, 0), maxHr);
                    hr = hours;
                    setSelectNumericValue(hrselect, hours);
                    hrselect.dispatchEvent(new Event('change'));
                    const validMins = Array.from(minselect.options || []).map(opt => parseInt(opt.value, 10)).filter(num => !Number.isNaN(num));
                    if (validMins.length) {
                        let closest = validMins[0];
                        for (const vm of validMins) {
                            if (Math.abs(vm - mins) < Math.abs(closest - mins)) {
                                closest = vm;
                            }
                        }
                        setSelectNumericValue(minselect, closest);
                    }
                }
            }
        }

        if (issue && /^\d{7}$/.test(issue) && timeselect) {
            const dayOfYear = parseInt(issue.slice(0, 3), 10);
            const hour = parseInt(issue.slice(3, 5), 10);
            const minute = parseInt(issue.slice(5, 7), 10);
            if (dayOfYear >= 1 && dayOfYear <= 366 && hour < 24 && minute < 60) {
                const currentUTCYear = new Date().getUTCFullYear();
                const base = new Date(Date.UTC(currentUTCYear, 0, 1, 0, 0, 0));
                base.setUTCDate(dayOfYear);
                base.setUTCHours(hour, minute, 0, 0);
                timeselect.value = getLocalDT(base);
                lastValidTimeselectValue = timeselect.value;
                updateHeaderPreview();
            }
        }

        if (station && parinput) {
            const cleanedStation = station.toUpperCase();
            if (cleanedStation.length === 8) {
                parinput.value = cleanedStation;
            }
            else {
                parinput.value = cleanedStation.padEnd(8, " ");
            }
        }
    }

    const params = new URLSearchParams(window.location.search);
    const headerParam = params.get("header");
    if (headerParam) {
        const trimmedHeader = headerParam.trim();
        const encoderModeSelect = document.getElementById("encoderMode");

        if (encoderModeSelect) {
            encoderModeSelect.value = "header";
        }

        window.useCustom = true;
        const headerField = document.querySelector("#cheader");

        if (headerField) {
            headerField.value = trimmedHeader;
        }

        const parsedHeader = parseSameHeaderParam(trimmedHeader);
        if (parsedHeader) {
            applyHeaderDetails(parsedHeader);
        }

        else {
            addStatus("Unable to parse SAME header from query string.", "WARN");
        }
    }

    const nowButton = document.querySelector('[data-encoder-now]');
    if (nowButton) {
        nowButton.addEventListener('click', () => stime());
    }

    const addLocButton = document.querySelector('[data-encoder-add-loc]');
    if (addLocButton) {
        addLocButton.addEventListener('click', () => addLoc());
    }

    const generateButton = document.querySelector('[data-encoder-generate]');
    if (generateButton) {
        generateButton.addEventListener('click', () => generateEas());
    }

    const clearButton = document.querySelector('[data-encoder-clear]');
    if (clearButton) {
        clearButton.addEventListener('click', () => resetStatus());
    }

    const voiceSelect = document.getElementById('ttsVoice');
    if (voiceSelect) {
        voiceSelect.addEventListener('change', (event) => updateVoiceOptions(event.target));
    }

    nwrPronControls = mountPronunciationControls({
        anchor: document.getElementById('ttsRatePitchControls'),
        getText: () => window.ttsText || '',
        getProsody: () => readTtsProsodyControls(''),
    });
    if (voiceSelect) nwrPronControls?.setVoice(voiceSelect.value, resolveVoiceBackend(voiceBackendMap, voiceSelect.value));

    const ttsTextInput = document.getElementById('ttsText');
    if (ttsTextInput) {
        ttsTextInput.addEventListener('change', (event) => window.ttsText = event.target.value.trim());
    }

    const encoderModeSelect = document.getElementById("encoderMode");
    const announcementTypeSelect = document.getElementById("announcementType");
    const customHeader = document.getElementById("customEncoder");
    const stringEncoder = document.getElementById("stringEncoder");
    const ttsOuterDiv = document.getElementById("tts");
    const customAnnouncementDiv = document.getElementById("customAudioDiv");
    const transferButton = document.querySelector('[data-encoder-transfer]');

    if (transferButton) {
        transferButton.addEventListener('click', () => {
            const resolved = resolveHeaderInput(document.getElementById("cheader").value);
            if (!resolved.ok) {
                addStatus(resolved.error, "ERROR");
                return;
            }
            const parsedHeader = parseSameHeaderParam(resolved.header);
            if (!parsedHeader) {
                addStatus("Could not transfer header: " + resolved.header, "ERROR");
                return;
            }
            applyHeaderDetails(parsedHeader);
            if (resolved.notes) {
                resolved.notes.forEach(function (n, i) { addStatus(n, i ? "ERROR" : undefined); });
            }
            encoderModeSelect.value = "builder";
            encoderModeSelect.dispatchEvent(new Event('change'));
        });
    }

    await getVoiceList();

    const restoredSettingIds = new Set();

    if (!headerParam) {
        localStorage.getItem("eas-tools-encoder-settings") && (() => {
            try {
                const savedSettings = JSON.parse(localStorage.getItem("eas-tools-encoder-settings"));
                for (const [key, value] of Object.entries(savedSettings)) {
                    restoredSettingIds.add(key);
                    if (key === 'locs' && Array.isArray(value)) {
                        locations.length = 0;
                        value.forEach(loc => locations.push(loc));
                        updateTable();
                        continue;
                    }
                    else {
                        const element = document.getElementById(key);
                        if (element) {
                            if (element.tagName === "SELECT") {
                                const stringValue = String(value);
                                if (selectHasValue(element, stringValue)) {
                                    element.value = stringValue;
                                } else {
                                    setSelectNumericValue(element, stringValue);
                                }
                            } else if (element.tagName === "INPUT") {
                                if (element.type === "checkbox") {
                                    element.checked = value;
                                } else {
                                    element.value = value;
                                }
                            } else if (element.tagName === "TEXTAREA") {
                                element.value = value;
                            }
                        }
                    }
                }
            } catch (error) {
                console.error("Failed to load encoder settings:", error);
            }
        })();

        addStatus("Loaded saved encoder settings!");
        syncDasdecLanguageUi();
        spfyVariantToggles?.sync();
    }

    applyProfileSilenceDefaults(
        document.getElementById("overallEndecMode").value, restoredSettingIds);

    let savedPrePostSettings = null;
    if (!headerParam) {
        try {
            savedPrePostSettings = JSON.parse(localStorage.getItem("eas-tools-encoder-settings") || "null");
        } catch (error) {
            savedPrePostSettings = null;
        }
    }
    initPrePostAudio(savedPrePostSettings);

    encoderModeSelect.addEventListener("change", function () {
        window.mode = encoderModeSelect.value;

        if (window.mode === "builder") {
            customHeader.style.display = "block";
            stringEncoder.style.display = "none";
            window.useCustom = false;
        }

        else {
            customHeader.style.display = "none";
            stringEncoder.style.display = "block";
            window.useCustom = true;
        }
        updateHeaderPreview();
    });

    if (encoderModeSelect.value === "header") {
        encoderModeSelect.dispatchEvent(new Event("change"));
    }

    const announcementLevelDiv = document.getElementById("announcementLevelDiv");
    const announcementAutoLevelRow = document.getElementById("announcementAutoLevelRow");

    announcementTypeSelect.addEventListener("change", function () {
        window.announcementType = announcementTypeSelect.value;

        if (announcementLevelDiv) {
            announcementLevelDiv.style.display = (window.announcementType === "tts" || window.announcementType === "custom") ? "block" : "none";
        }
        if (announcementAutoLevelRow) {
            announcementAutoLevelRow.hidden = window.announcementType !== "tts";
        }

        if (window.announcementType === "tts") {
            ttsOuterDiv.style.display = "block";
            customAnnouncementDiv.style.display = "none";
        }

        else if (window.announcementType === "custom") {
            ttsOuterDiv.style.display = "none";
            customAnnouncementDiv.style.display = "block";
        }

        else {
            ttsOuterDiv.style.display = "none";
            customAnnouncementDiv.style.display = "none";
        }
    });

    function loadIncomingHeader(raw) {
        const value = String(raw || "").trim();
        if (!value) return;
        rawinput.value = value;
        encoderModeSelect.value = "header";
        encoderModeSelect.dispatchEvent(new Event("change"));
        const resolved = resolveHeaderInput(value);
        if (!resolved.ok) {
            addStatus(resolved.error, "ERROR");
            return;
        }
        const parsedHeader = parseSameHeaderParam(resolved.header);
        if (parsedHeader) {
            applyHeaderDetails(parsedHeader);
        }
        if (resolved.notes) {
            resolved.notes.forEach(function (n, i) { addStatus(n, i ? "ERROR" : undefined); });
        }
        updateHeaderPreview();
        addStatus("Loaded a header from another tool.");
        fillTtsFromProduct(value);
    }

    let normalizerLoad = null;

    function loadNormalizer() {
        if (!normalizerLoad) {
            normalizerLoad = import("./normalizer-core.js")
                .then(() => typeof window.normalizeNwsBulletin === "function")
                .catch((error) => {
                    console.error("Could not load the Product Normalizer.", error);
                    normalizerLoad = null;
                    return false;
                });
        }
        return normalizerLoad;
    }

    function isAwipsProductInput(raw) {
        const text = String(raw || "").trim();
        if (!text || /^ZCZC/i.test(text)) return false;
        try {
            return parseAwipsProduct(text).ok === true;
        } catch (error) {
            return false;
        }
    }

    async function normalizedProductText(raw) {
        if (!isAwipsProductInput(raw)) return "";
        if (!(await loadNormalizer())) return "";
        return String(window.normalizeNwsBulletin(String(raw).trim()) || "").trim();
    }

    async function fillTtsFromProduct(raw) {
        if (!document.getElementById("productToTts")?.checked) return false;
        const text = await normalizedProductText(raw);
        if (!text) return false;
        setTtsText(text);
        addStatus("Put the product's normalized text in the TTS message.");
        return true;
    }

    rawinput?.addEventListener("change", () => {
        if (window.mode === "header") fillTtsFromProduct(rawinput.value);
    });

    const ENDEC_TTS_VOICES = { DEFAULT: "nanotts", NWS: "paul", NWS_BMH: "paul", NWS_CRS: "Speechify Tom", DASDEC: "FestvoxKal", SAGE_DIGITAL_3644: "Loquendo Dave", DIGITAL_LEGACY: "Loquendo Dave" };
    const ENDEC_TEXT_STYLES = { TFT: "TFT", DASDEC: "DAS2PLUS", SAGE_DIGITAL_3644: "SAGE", SAGE_ANALOG_1822: "SAGE", DIGITAL_LEGACY: "SAGE", TRILITHIC: "TRILITHIC8PLUS", TRILITHIC_POP: "TRILITHIC8PLUS", HOLLYANNE: "HOLLYANNE" };

    function suggestedTtsVoice(mode, originator) {
        return ENDEC_TTS_VOICES[mode] || (originator === "WXR" ? "paul" : "FestvoxKal");
    }

    function matchTtsVoiceToEndec() {
        if (!document.getElementById("ttsMatchEndec")?.checked) return;
        const select = document.getElementById("ttsVoice");
        const voice = suggestedTtsVoice(getOverallEndecMode(), originators.value);
        const option = select && Array.from(select.options).find((opt) => opt.value === voice && !opt.disabled);
        if (!option || select.value === voice) return;
        select.value = voice;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        encoderAnnounce("Voice set to " + option.textContent.trim() + " to match the ENDEC.");
    }

    async function fillTtsFromAlert() {
        updateHeaderPreview();
        const header = (document.getElementById("headerPreview")?.textContent || "").trim();
        if (!header) {
            addStatus("Add at least one location (or enter a header) first, so there is an alert to read.", "ERROR");
            return;
        }
        try {
            const { text, style } = await alertTextFor(header, getOverallEndecMode(), fipsModeSelect?.value === "ca");
            setTtsText(text);
            addStatus("Filled the message with the alert's text" + (style ? " in " + style + " wording." : "."));
        } catch (error) {
            addStatus("Could not turn this header into text.", "ERROR");
        }
    }

    async function alertTextFor(header, mode, canadian) {
        const e2t = await import("../E2T/EAS2Text-NG.js");
        await e2t.resourcesReady;
        const style = ENDEC_TEXT_STYLES[normalizeEndecMode(mode)] || ENDEC_TEXT_STYLES[mode] || null;
        const text = e2t.E2T(header, style, !!canadian);
        if (!text) throw new Error("no text");
        return { text, style };
    }

    function setTtsText(text) {
        if (window.encoderEditor) {
            window.encoderEditor.setValue(text);
        } else {
            const field = document.getElementById("ttsText");
            if (field) field.value = text;
        }
        window.ttsText = text.trim();
        requestAnimationFrame(() => window.__ensureTextEditorsRefreshed?.("encoder"));
    }

    document.getElementById("overallEndecMode")?.addEventListener("change", matchTtsVoiceToEndec);
    originators?.addEventListener("change", matchTtsVoiceToEndec);
    document.getElementById("ttsMatchEndec")?.addEventListener("change", matchTtsVoiceToEndec);
    document.getElementById("ttsFillFromAlert")?.addEventListener("click", fillTtsFromAlert);

    function isDasdecLanguage(value) {
        return value === "en" || value === "en-es" || value === "es";
    }

    function dasdecAlertLanguage(mode) {
        if (mode !== "DASDEC") return "en";
        const value = document.getElementById("dasdecLanguage")?.value;
        return isDasdecLanguage(value) ? value : "en";
    }

    function spanishVoiceChoices() {
        const select = document.getElementById("ttsVoice");
        if (!select) return [];
        return Array.from(select.options)
            .filter((opt) => !opt.disabled && !opt.hidden && opt.value && (/spanish/i.test(opt.textContent) || /^espeak:es\b/i.test(opt.value)))
            .map((opt) => ({ id: opt.value, label: opt.textContent.trim(), source: opt }));
    }

    function savedSpanishVoice() {
        try {
            return JSON.parse(localStorage.getItem("eas-tools-encoder-settings") || "{}").dasdecSpanishVoicePick || "";
        } catch (error) {
            return "";
        }
    }

    function refreshSpanishVoices() {
        const select = document.getElementById("dasdecSpanishVoice");
        if (!select) return;
        const choices = spanishVoiceChoices();
        const wanted = select.dataset.wanted || select.value || savedSpanishVoice();
        const current = Array.from(select.options).map((opt) => opt.value).join("|");
        if (current !== choices.map((c) => c.id).join("|")) {
            select.replaceChildren(...choices.map((c) => copyTtsVoiceGroup(c.source, new Option(c.label, c.id))));
            organizeTtsVoiceSelect(select);
            enhanceTtsVoiceSelect(select);
        }
        const pick = choices.find((c) => c.id === wanted)
            || ["espeak:es-419", "VW Violeta", "Speechify Javier", "Speechify Paulina"].map((id) => choices.find((c) => c.id === id)).find(Boolean)
            || choices[0];
        if (pick) select.value = pick.id;
        if (pick && pick.id === wanted) delete select.dataset.wanted;
    }

    function dasdecSpanishVoice() {
        const select = document.getElementById("dasdecSpanishVoice");
        return (select && (select.value || select.dataset.wanted)) || "";
    }

    function syncDasdecLanguageUi() {
        const container = document.getElementById("dasdecLanguageContainer");
        if (!container) return;
        const dasdec = getOverallEndecMode() === "DASDEC";
        container.hidden = !dasdec;
        if (dasdec) refreshSpanishVoices();
        const voiceRow = document.getElementById("dasdecSpanishVoiceRow");
        if (voiceRow) voiceRow.hidden = dasdecAlertLanguage(getOverallEndecMode()) === "en";
    }

    async function dasdecSpanishText(header) {
        const { translate } = await import("./dasdec-translate.js");
        return translate(header, { lang: "es", context: "originated" }).text;
    }

    async function synthesizeVoicePcm(voice, text) {
        const espeakVoice = parseEspeakVoiceId(voice.toLowerCase());
        if (espeakVoice !== null) {
            const result = await getEspeakEngine().synth(text, { reportStatus: piperReportStatus, onProgress: setVoiceDownloadProgress, voice: espeakVoice });
            return result?.pcm?.length ? resamplePcmSinc(result.pcm, result.sampleRate, SAMPLE_RATE) : null;
        }
        const result = await fetchRemoteTtsAudio({ text, voice, backend: resolveVoiceBackend(voiceBackendMap, voice), pronunciation: false });
        return result?.pcm?.length ? resamplePcm(result.pcm, result.sampleRate, SAMPLE_RATE) : null;
    }

    async function appendDasdecSpanishPart(header, { afterEnglish }) {
        refreshSpanishVoices();
        const voice = dasdecSpanishVoice();
        if (!voice) {
            addStatus("No Spanish voice is available, so the DASDEC Spanish part was skipped.", "ERROR");
            return false;
        }
        let text;
        try {
            text = await dasdecSpanishText(header);
        } catch (error) {
            console.error(error);
            addStatus("This header could not be worded in Spanish, so the DASDEC Spanish part was skipped.", "ERROR");
            return false;
        }
        const label = spanishVoiceChoices().find((c) => c.id === voice)?.label || voice;
        addStatus("Generating the DASDEC Spanish part with " + label + "...");
        try {
            const pcm = await synthesizeVoicePcm(voice, text);
            if (!pcm) throw new Error("the voice returned no audio");
            generate_silence(afterEnglish
                ? SAMPLE_RATE
                : silenceSamples("attentionToMessage"));
            appendAnnouncementPcm(levelTtsPcm(pcm, { targetDb: TTS_TARGET_DB, maxGainDb: 24, softClip: cl, softClipK: 1.6 }));
            addStatus("Added the DASDEC Spanish part.");
            return true;
        } catch (error) {
            console.error(error);
            addStatus("The Spanish voice failed (" + (error?.message || error) + "), so the DASDEC Spanish part was skipped.", "ERROR");
            return false;
        }
    }

    document.getElementById("overallEndecMode")?.addEventListener("change", syncDasdecLanguageUi);
    document.getElementById("dasdecLanguage")?.addEventListener("change", syncDasdecLanguageUi);
    if (document.getElementById("ttsVoice") && typeof MutationObserver === "function") {
        new MutationObserver(() => {
            if (!document.getElementById("dasdecLanguageContainer")?.hidden) refreshSpanishVoices();
        }).observe(document.getElementById("ttsVoice"), { childList: true, subtree: true });
    }
    syncDasdecLanguageUi();

    function loadIncomingText(text) {
        announcementTypeSelect.value = "tts";
        announcementTypeSelect.dispatchEvent(new Event("change"));
        if (window.encoderEditor) {
            window.encoderEditor.setValue(text);
        } else {
            const field = document.getElementById("ttsText");
            if (field) field.value = text;
        }
        window.ttsText = text.trim();
        requestAnimationFrame(() => window.__ensureTextEditorsRefreshed?.("encoder"));
        addStatus("Loaded TTS text from another tool.");
    }

    receive("encoder", (payload) => {
        if (typeof payload.office === "string") nwrPronControls?.adoptOffice(payload.office);
        if (payload.header) loadIncomingHeader(payload.header);
        if (typeof payload.text === "string") loadIncomingText(payload.text);
    });

    const enableVmifyCustomCheckbox = document.getElementById("enable-vmify-custom");
    const vmifyCustomOptions = document.getElementById("vmifyCustomOptions");
    const vmifyCustomIntensityInput = document.getElementById("vmify-custom-intensity");

    const syncVmifyCustomUi = () => {
        if (!enableVmifyCustomCheckbox || !vmifyCustomOptions) return;
        vmifyCustomOptions.style.display = enableVmifyCustomCheckbox.checked ? "block" : "none";
    };

    if (enableVmifyCustomCheckbox) {
        syncVmifyCustomUi();
        enableVmifyCustomCheckbox.addEventListener("change", syncVmifyCustomUi);
    }

    if (vmifyCustomIntensityInput) {
        vmifyCustomIntensityInput.addEventListener("change", () => {
            const intensity = parseFloat(vmifyCustomIntensityInput.value);
            if (Number.isNaN(intensity) || intensity < 0 || intensity > 3) {
                vmifyCustomIntensityInput.value = "1";
            }
        });
    }

    bindSliderNumberPair({ sliderId: "ttsRate", numberId: "ttsRateNumber", resetId: "ttsRateReset" });
    bindSliderNumberPair({ sliderId: "ttsPitch", numberId: "ttsPitchNumber", resetId: "ttsPitchReset" });
    bindSliderNumberPair({ sliderId: "ttsVolume", numberId: "ttsVolumeNumber", resetId: "ttsVolumeReset" });
    bindSliderNumberPair({ sliderId: "announcementGain", numberId: "announcementGainNumber", resetId: "announcementGainReset" });

    const attentionToneDiv = document.getElementById("tlenContainer");
    const currentAttentionTone = document.getElementById("att");
    const attentionToneDurationSettable = ["0", "1", "5", "6"];

    currentAttentionTone.addEventListener("change", function () {
        if (currentAttentionTone.value && attentionToneDurationSettable.includes(currentAttentionTone.value)) {
            attentionToneDiv.style.display = "inline";
        } else {
            attentionToneDiv.style.display = "none";
        }
    });

    const silenceUniformToggle = document.getElementById("silenceUniform");

    function silenceInput(key) {
        return document.getElementById(SILENCE_GAP_FIELDS[key].input);
    }

    function syncSilenceUniformUi() {
        const uniform = isUniformSilenceEnabled();
        for (let i = 1; i < SILENCE_GAP_KEYS.length; i++) {
            const input = silenceInput(SILENCE_GAP_KEYS[i]);
            if (!input) continue;
            input.disabled = uniform;
            const label = document.querySelector('label[for="' + input.id + '"]');
            if (label) label.classList.toggle("disabled", uniform);
        }
    }

    function applyProfileSilenceDefaults(mode, skipKeys) {
        const profile = getEndecModeProfile(mode);
        for (let i = 0; i < SILENCE_GAP_KEYS.length; i++) {
            const key = SILENCE_GAP_KEYS[i];
            const input = silenceInput(key);
            if (!input || (skipKeys && skipKeys.has(input.id))) continue;
            input.value = profileSilenceMs(profile, key).toString();
        }
    }

    for (let i = 0; i < SILENCE_GAP_KEYS.length; i++) {
        const input = silenceInput(SILENCE_GAP_KEYS[i]);
        if (!input) continue;
        input.addEventListener("change", () => {
            const raw = parseFloat(input.value);
            if (!Number.isFinite(raw) || raw < 0) {
                input.value = "0";
            } else if (raw > SILENCE_GAP_MAX_MILLISECONDS) {
                input.value = SILENCE_GAP_MAX_MILLISECONDS.toString();
            }
        });
    }

    if (silenceUniformToggle) {
        silenceUniformToggle.addEventListener("change", syncSilenceUniformUi);
        syncSilenceUniformUi();
    }

    const endecModeSelect = document.getElementById("overallEndecMode");

    let endecModeInitializing = true;

    endecModeSelect.addEventListener("change", function () {
        if (!endecModeInitializing) {
            applyProfileSilenceDefaults(endecModeSelect.value);
        }

        if (endecModeSelect.value.includes("NWS")) {
            tone = 1;

            if (!endecModeInitializing && currentAttentionTone) {
                currentAttentionTone.value = "1";
            }
        }

        else {
            tone = 0;

            if (!endecModeInitializing && currentAttentionTone) {
                currentAttentionTone.value = "0";
            }
        }
    });

    const changeEvent = new Event('change');

    currentAttentionTone.dispatchEvent(changeEvent);
    endecModeSelect.dispatchEvent(changeEvent);
    endecModeInitializing = false;
    currentAttentionTone.dispatchEvent(changeEvent);
    encoderModeSelect.dispatchEvent(changeEvent);
    announcementTypeSelect.dispatchEvent(changeEvent);
    ttsTextInput.dispatchEvent(changeEvent);
    voiceSelect.dispatchEvent(changeEvent);
    ttsRate.dispatchEvent(changeEvent);
    ttsPitch.dispatchEvent(changeEvent);
    hrselect.dispatchEvent(changeEvent);

    const clearAllLocationsButton = document.querySelector('[data-encoder-clear-locs]');
    if (clearAllLocationsButton) {
        clearAllLocationsButton.addEventListener('click', () => {
            if (confirm("Are you sure you want to clear all location codes?")) {
                locations.length = 0;
                updateTable();
            }
        });
    }

    function updateHeaderPreview() {
        const headerPreviewElem = document.getElementById("headerPreview");
        if (!headerPreviewElem) return;
        if (window.mode === "header") {
            let resolved = null;
            try {
                resolved = resolveHeaderInput(rawinput.value);
            } catch (err) {
                resolved = null;
            }
            headerPreviewElem.textContent = (resolved && resolved.ok) ? resolved.header : "";
            return;
        }
        if (locations.length < 1) {
            headerPreviewElem.textContent = "";
            return;
        }
        if (!isTimeselectValueValid(timeselect.value)) {
            headerPreviewElem.textContent = "";
            return;
        }
        var par = parinput.value;
        if (par.length < 8) {
            par += " ".repeat(8 - par.length);
        }
        var l = getDurationCode();
        var time = new Date(timeselect.value);
        headerPreviewElem.textContent = create_header_string(originators.value, events.value, locations, l, time, par);
    }

    minselect.addEventListener("change", function () {
        if (!Number.isFinite(parseInt(minselect.value, 10)) && minselect.options.length) {
            minselect.value = minselect.options[0].value;
        }
    });

    events.addEventListener("change", updateHeaderPreview);
    originators.addEventListener("change", updateHeaderPreview);
    minselect.addEventListener("change", updateHeaderPreview);
    parinput.addEventListener("input", updateHeaderPreview);
    rawinput.addEventListener("input", updateHeaderPreview);
    timeselect.addEventListener("change", updateHeaderPreview);
    hrselect.addEventListener("change", updateHeaderPreview);

    updateHeaderPreview();

    const noaaProductToFips = function (noaaProduct) {
        const regex = /([A-Z]{3}\d{3}-)(\d{3}-)*/g;
        const matches = noaaProduct.matchAll(regex);
        const locationsToPropagate = [];
        for (const match of matches) {
            try {
                if (match[0] && match[1]) {
                    const stateCode = match[1];
                    const countyCodes = [];
                    countyCodes.push(match[1].slice(3, 6));
                    countyCodes.push(...match[0].slice(stateCode.length).split('-').filter(Boolean));
                    const stateAbbr = stateCode.slice(0, 2).replace(/[C-]/, '').toUpperCase();
                    const stateFips = Object.keys(state).find(key => state[key].toUpperCase() === stateAbbr);
                    if (stateFips) {
                        const countyFips = countyCodes.map(countyCode => {
                            const countyAbbr = countyCode.padStart(3, '0');
                            const county = window.county || {};
                            const countyFipsKey = Object.keys(county[stateFips] || {}).find(key => key === countyAbbr);
                            const countyName = countyFipsKey ? county[stateFips][countyFipsKey] : null;
                            return countyName ? { fips: `0${stateFips}${countyFipsKey}`, name: countyName } : null;
                        });
                        locationsToPropagate.push(...countyFips.filter(c => c !== null));
                    }
                }
            } catch (error) {
                console.error("Failed to convert NOAA product to FIPS:", error);
                return 0;
            }
        }
        console.log("Converted NOAA product to FIPS:", locationsToPropagate);
        window.locations = locationsToPropagate.map(c => c.fips);
        updateTable();
        return 1;
    };

    window.noaaProductToFips = noaaProductToFips;

    const VTEC_RE = /\/([OTEX])\.(NEW|CON|EXT|EXA|EXB|UPG|CAN|EXP|COR|ROU)\.([A-Z]{4})\.([A-Z]{2})\.([A-Z])\.(\d{4})\.(\d{6}T\d{4}Z)-(\d{6}T\d{4}Z)\//;

    function vtecTime(s) {
        if (!s || s === "000000T0000Z") return null;
        const m = /^(\d{2})(\d{2})(\d{2})T(\d{2})(\d{2})Z$/.exec(s);
        if (!m) return null;
        return new Date(Date.UTC(2000 + parseInt(m[1], 10), parseInt(m[2], 10) - 1,
            parseInt(m[3], 10), parseInt(m[4], 10), parseInt(m[5], 10)));
    }

    const UGC_SCAN = /[A-Z]{2}[CZ]\d{3}(?:[->]\d{3})*(?:-[A-Z]{2}[CZ]\d{3}(?:[->]\d{3})*|-\d{3}(?:>\d{3})?)*-\d{6}-/;

    function extractUgcBlock(text) {
        const lines = String(text || "").replace(/\r/g, "").split("\n");
        for (let i = 0; i < lines.length; i++) {
            const head = lines[i].trim();
            if (!/^[A-Z]{2}[CZ]\d{3}/.test(head) || head.charAt(head.length - 1) !== "-") continue;
            let block = head;
            let j = i + 1;
            while (!/\d{6}-$/.test(block) && j < lines.length && /^[\dA-Z>-]+-$/.test(lines[j].trim())) {
                block += lines[j].trim();
                j++;
            }
            if (/\d{6}-$/.test(block)) return block;
        }
        const flat = UGC_SCAN.exec(String(text || "").replace(/\s+/g, ""));
        return flat ? flat[0] : "";
    }

    function expandUgc(block) {
        const body = block.replace(/\d{6}-$/, "");
        const out = [];
        let st = null;
        let fmt = null;
        body.split("-").filter(Boolean).forEach(function (tok) {
            let t = tok;
            const head = /^([A-Z]{2})([CZ])(.*)$/.exec(t);
            if (head) { st = head[1]; fmt = head[2]; t = head[3]; }
            if (!st || !t) return;
            const range = /^(\d{3})>(\d{3})$/.exec(t);
            if (range) {
                for (let n = parseInt(range[1], 10); n <= parseInt(range[2], 10); n++) {
                    out.push({ state: st, fmt: fmt, code: String(n).padStart(3, "0") });
                }
            } else if (/^\d{3}$/.test(t)) {
                out.push({ state: st, fmt: fmt, code: t });
            }
        });
        return out;
    }

    function ugcToSameFips(entries) {
        const stateByAbbr = {};
        const stateMap = window.state || {};
        Object.keys(stateMap).forEach(function (f) {
            stateByAbbr[String(stateMap[f]).toUpperCase()] = f;
        });
        const marineSame = window.marineSame || {};
        const county = window.county || {};
        const fips = [];
        const unmapped = [];
        let marine = 0;
        entries.forEach(function (e) {
            if (e.fmt === "Z" && marineSame[e.state]) {
                const ss = marineSame[e.state];
                fips.push("0" + ss + e.code);
                marine++;
                return;
            }
            if (e.fmt === "C") {
                const sf = stateByAbbr[e.state];
                if (sf) fips.push("0" + sf + e.code);
                else unmapped.push(e.state + "C" + e.code);
                return;
            }
            const key = e.state + "Z" + e.code;
            const list = (window.zoneCounty || {})[key];
            if (list && list.length) list.forEach(function (f) { fips.push(f); });
            else unmapped.push(key);
        });
        const named = fips.filter(function (f) {
            const ss = f.slice(1, 3);
            return county[ss] && county[ss][f.slice(3)];
        });
        return {
            fips: Array.from(new Set(fips)),
            unmapped: unmapped,
            marine: marine,
            unnamed: fips.length - named.length
        };
    }

    const SAME_MAX_LOCATIONS = 31;

    function snapPurge(minutes) {
        if (!(minutes > 0)) return { hr: 0, min: 15 };
        if (minutes <= 45) return { hr: 0, min: Math.max(15, Math.ceil(minutes / 15) * 15) };
        if (minutes <= 360) {
            const step = Math.ceil(minutes / 30) * 30;
            return { hr: Math.floor(step / 60), min: step % 60 };
        }
        return { hr: Math.min(99, Math.ceil(minutes / 60)), min: 0 };
    }

    function parseAwipsProduct(text) {
        const raw = String(text || "");
        const vm = VTEC_RE.exec(raw.replace(/\s+/g, ""));
        if (!vm) return { ok: false, error: "No P-VTEC string found. Expected something like /O.NEW.KEPZ.DS.W.0001.260820T1657Z-260820T1730Z/" };

        const phenSig = vm[4] + "." + vm[5];
        const eventCode = ((window.vtecSame || {})[phenSig]) || null;
        if (!eventCode) return { ok: false, error: "No SAME event code is defined for VTEC " + phenSig + "." };

        const block = extractUgcBlock(raw);
        if (!block) return { ok: false, error: "No UGC line found above the VTEC string." };

        const resolved = ugcToSameFips(expandUgc(block));
        if (!resolved.fips.length) {
            return { ok: false, error: "Could not resolve any UGC area to a SAME FIPS code." };
        }

        const start = vtecTime(vm[7]);
        const end = vtecTime(vm[8]);
        const minutes = (start && end) ? Math.round((end.getTime() - start.getTime()) / 60000) : 0;

        return {
            ok: true,
            eventCode: eventCode,
            phenSig: phenSig,
            office: vm[3],
            productClass: vm[1],
            action: vm[2],
            etn: vm[6],
            fips: resolved.fips.slice(0, SAME_MAX_LOCATIONS),
            truncated: Math.max(0, resolved.fips.length - SAME_MAX_LOCATIONS),
            unmapped: resolved.unmapped,
            marine: resolved.marine,
            unnamed: resolved.unnamed,
            start: start,
            purge: snapPurge(minutes),
            durationMinutes: minutes,
            senderId: (vm[3] + "/NWS").slice(0, 8)
        };
    }

    function awipsToZczc(p) {
        const originator = /^[KPT]/.test(p.office) ? "WXR" : "EAS";
        const length = String(p.purge.hr).padStart(2, "0") + String(p.purge.min).padStart(2, "0");
        return create_header_string(originator, p.eventCode, p.fips, length,
            p.start || new Date(), p.senderId);
    }

    function resolveHeaderInput(raw) {
        const text = String(raw || "").trim();
        if (!text) return { ok: false, error: "Header cannot be empty!" };

        if (/^ZCZC/i.test(text)) {
            if (!checkZCZCIsValid(text)) return { ok: false, error: "Invalid ZCZC header format!" };
            return { ok: true, header: text };
        }

        const parsed = parseAwipsProduct(text);
        if (!parsed.ok) return { ok: false, error: parsed.error };

        const header = awipsToZczc(parsed);
        if (!checkZCZCIsValid(header)) {
            return { ok: false, error: "Converted header failed validation: " + header };
        }

        const notes = ["Converted " + parsed.phenSig + " from " + parsed.office
            + " to " + parsed.eventCode + " over " + parsed.fips.length + " FIPS."];
        if (parsed.truncated) {
            notes.push("Dropped " + parsed.truncated + " FIPS code(s) past the SAME limit of "
                + SAME_MAX_LOCATIONS + " locations.");
        }
        if (parsed.unmapped.length) {
            notes.push("Skipped " + parsed.unmapped.length + " unresolvable UGC area(s): "
                + parsed.unmapped.slice(0, 8).join(", "));
        }
        if (parsed.marine) {
            notes.push("Resolved " + parsed.marine + " marine zone(s) to marine SAME codes.");
        }
        if (parsed.unnamed) {
            notes.push(parsed.unnamed + " code(s) are not named in the bundled SAME table; "
                + "they follow the NWS numbering convention but were not cross-checked.");
        }
        return { ok: true, header: header, notes: notes };
    }

    window.parseAwipsProduct = parseAwipsProduct;
    window.resolveHeaderInput = resolveHeaderInput;


    if (window.EASBridge) {
        function sendEventsData() {
            const eventsArr = [];
            const eventGroupsArr = [];
            const eventsEl = document.getElementById('events');
            if (eventsEl) {
                for (const og of eventsEl.querySelectorAll('optgroup')) {
                    const group = og.getAttribute('data-event-group') || og.label || '';
                    const options = og.querySelectorAll('option');
                    if (options.length || og.getAttribute('data-event-group') !== 'custom') eventGroupsArr.push({ key: og.getAttribute('data-event-group') || '', label: og.label || '' });
                    for (const opt of options) {
                        eventsArr.push({ code: opt.value, label: opt.textContent, group: group });
                    }
                }
            }
            window.EASBridge.send('encoder:eventsData', { events: eventsArr });
            window.EASBridge.send('encoder:eventGroupsData', { groups: eventGroupsArr });
            window.EASBridge.send('encoder:customEventsData', { events: readCustomEvents() });
        }

        function sendEncoderData() {
            sendEventsData();

            const statesArr = [];
            if (window.state) {
                for (const [code, abbr] of Object.entries(window.state)) {
                    statesArr.push({ code: code, name: abbr });
                }
                statesArr.sort((a, b) => a.code.localeCompare(b.code));
            }
            window.EASBridge.send('encoder:statesData', { states: statesArr });

            const canadaArr = [];
            if (window.canadaCounty) {
                for (const [code, name] of Object.entries(window.canadaCounty)) {
                    canadaArr.push({ code: code, name: name });
                }
                canadaArr.sort((a, b) => a.code.localeCompare(b.code));
            }
            window.EASBridge.send('encoder:canadaFipsData', { entries: canadaArr });

            const voicesArr = ttsVoiceBridgeEntries(document.getElementById('ttsVoice'));
            window.EASBridge.send('encoder:voicesData', { voices: voicesArr });
            sendNwrPronunciationData();

            const modesArr = [];
            const modeEl = document.getElementById('overallEndecMode');
            if (modeEl) {
                for (const opt of modeEl.options) {
                    const profile = getEndecModeProfile(opt.value);
                    const gaps = {};
                    for (let i = 0; i < SILENCE_GAP_KEYS.length; i++) {
                        gaps[SILENCE_GAP_KEYS[i]] = profileSilenceMs(profile, SILENCE_GAP_KEYS[i]);
                    }
                    modesArr.push({ value: opt.value, label: opt.textContent, silenceGaps: gaps });
                }
            }
            window.EASBridge.send('encoder:endecModesData', { modes: modesArr });

            const originatorsArr = [];
            const originatorsEl = document.getElementById('originators');
            if (originatorsEl) {
                for (const opt of originatorsEl.options) {
                    originatorsArr.push({ value: opt.value, label: opt.textContent });
                }
            }
            window.EASBridge.send('encoder:originatorsData', { options: originatorsArr });

            const attentionTonesArr = [];
            const attEl = document.getElementById('att');
            if (attEl) {
                for (const opt of attEl.options) {
                    attentionTonesArr.push({ value: opt.value, label: opt.textContent });
                }
            }
            window.EASBridge.send('encoder:attentionTonesData', { options: attentionTonesArr });

            const announcementTypesArr = [];
            const announcementTypeEl = document.getElementById('announcementType');
            if (announcementTypeEl) {
                for (const opt of announcementTypeEl.options) {
                    announcementTypesArr.push({ value: opt.value, label: opt.textContent });
                }
            }
            window.EASBridge.send('encoder:announcementTypesData', { options: announcementTypesArr });

            const regionsArr = [];
            if (window.rgn) {
                for (const code of Object.keys(window.rgn).sort()) {
                    regionsArr.push({ value: code, label: window.rgn[code] });
                }
            }
            window.EASBridge.send('encoder:regionsData', { options: regionsArr });

            const overrideTzEl = document.getElementById('useOverrideTZ');
            window.EASBridge.send('encoder:overrideTimezonesData', {
                options: overrideTzEl ? Array.from(overrideTzEl.options, (opt) => ({ value: opt.value, label: opt.textContent })) : [],
            });

            loadPrePostManifest().then((presets) => {
                window.EASBridge.send('encoder:prePostAudioData', {
                    presets: presets.map((p) => ({ id: p.id, label: p.label, slot: p.slot, pair: p.pair, available: p.available }))
                });
            });
        }

        window.EASBridge.on('encoder:requestData', () => {
            sendEncoderData();
        });

        window.EASBridge.on('encoder:requestLocationIndex', (params) => {
            const mode = params?.mode === 'ca' ? 'ca' : 'us';
            const entries = buildLocationSearchIndex(mode).map((entry) => ({ code: entry.code, label: entry.label, hay: entry.hay }));
            window.EASBridge.send('encoder:locationIndex', { mode, entries });
        });

        const sendNwrPronunciationData = () => {
            window.EASBridge.send('encoder:nwrPronunciationData', { voices: ['paul'], selection: readPronunciationSelection() });
        };

        window.EASBridge.on('encoder:requestNwrSources', async () => {
            const sources = await getPronunciationRepository().listSources().catch(() => ({ offices: [], transmitters: [], voices: ['paul'] }));
            window.EASBridge.send('encoder:nwrSources', {
                voices: sources.voices,
                offices: sources.offices.map((o) => ({ source: o.source, id: o.id, label: o.label, entries: o.set ? o.set.entries : 0 })),
                transmitters: sources.transmitters.map((t) => ({ source: t.source, id: t.id, wfo: t.wfo, site: t.site, state: t.state, freq: t.freq, status: t.status, local: !!t.set })),
            });
        });

        window.EASBridge.on('encoder:adoptNwrOffice', (params) => {
            nwrPronControls?.adoptOffice(params?.office);
        });

        window.EASBridge.on('encoder:setNwrPronunciation', (params) => {
            writePronunciationSelection({ enabled: params?.enabled, source: params?.source, ttsReady: params?.ttsReady });
        });

        let nwrEditorContext = null;
        let nwrEditorQuery = '';
        const nwrEditorResult = (op, result) => {
            window.EASBridge.send('encoder:nwrEditorResult', { op, ok: !!result.ok, message: result.message || '', error: result.error || '' });
        };
        const loadNwrEditorContext = async () => {
            nwrEditorContext = await loadEditorContext(getPronunciationRepository(), readPronunciationSelection());
            return nwrEditorContext;
        };
        const sendNwrEditor = async () => {
            try {
                const context = await loadNwrEditorContext();
                window.EASBridge.send('encoder:nwrEditor', editorSnapshot(context, {
                    personal: readPersonalPronunciations(),
                    submissions: readPronunciationSubmissions(),
                    canSubmit: !!getRemoteTtsFeatures()?.pronunciation?.submit,
                    features: getRemoteTtsFeatures(),
                    query: nwrEditorQuery,
                }));
            } catch (error) {
                nwrEditorResult('load', { ok: false, error: 'Could not load the pronunciation dictionary: ' + error.message });
            }
        };

        window.EASBridge.on('encoder:requestNwrEditor', (params) => {
            nwrEditorQuery = String(params?.query || '');
            sendNwrEditor();
        });

        window.EASBridge.on('encoder:nwrEditorSave', (params) => {
            const editing = params?.editingId ? { id: String(params.editingId), scope: String(params.editingScope || '') } : null;
            const result = savePersonalDraft({
                match: params?.match, kind: params?.kind, value: params?.value, caseSensitive: !!params?.caseSensitive, scope: params?.scope,
            }, editing);
            nwrEditorResult('save', result);
            if (result.ok) sendNwrEditor();
        });

        window.EASBridge.on('encoder:nwrEditorRemove', (params) => {
            const result = removePersonalByKey(String(params?.id || ''), String(params?.scope || ''));
            nwrEditorResult('remove', result);
            sendNwrEditor();
        });

        window.EASBridge.on('encoder:nwrEditorTurnOff', async (params) => {
            const context = nwrEditorContext || await loadNwrEditorContext();
            const item = context.inherited.find((i) => entryKey(i.entry) === params?.key);
            const result = item ? turnOffShared(item.entry, String(params?.scope || '')) : { ok: false, error: 'That shared pronunciation is no longer in the list.' };
            nwrEditorResult('turnOff', result);
            sendNwrEditor();
        });

        window.EASBridge.on('encoder:nwrEditorTest', async (params) => {
            const { testDraftWithPaul } = await import('./nwr-pronunciation-editor.js');
            const draft = draftPronunciation({ match: params?.match, kind: params?.kind, value: params?.value, caseSensitive: !!params?.caseSensitive, scope: 'all' });
            nwrEditorResult('test', await testDraftWithPaul(draft, String(params?.voice || 'paul')));
        });

        window.EASBridge.on('encoder:nwrEditorSubmit', async (params) => {
            const context = nwrEditorContext || await loadNwrEditorContext();
            const wanted = new Set((Array.isArray(params?.entries) ? params.entries : []).map((e) => String(e?.scope) + '|' + String(e?.id)));
            const chosen = readPersonalPronunciations().filter((e) => wanted.has(e.scope + '|' + e.id));
            const target = String(params?.target || '');
            const plan = planSubmissions({
                chosen,
                target,
                sets: context.sets,
                prosody: { speed: params?.speed, comma: params?.comma, period: params?.period },
                notes: params?.notes,
                links: params?.links,
                client: { app: /iphone|ipad/i.test(navigator.userAgent) ? 'ios' : 'android', version: '' },
            });
            if (!plan.ok) {
                nwrEditorResult('submit', plan);
                return;
            }
            const sent = await sendSubmissions(plan.requests, { apiUrl: TTS_BACKEND_URL, target });
            nwrEditorResult('submit', { ok: !sent.error, message: sent.message, error: sent.error });
            sendNwrEditor();
        });

        window.EASBridge.on('encoder:nwrEditorCheck', async (params) => {
            const result = await checkSubmission(String(params?.id || ''), { apiUrl: TTS_BACKEND_URL });
            if (result.newlyApproved) getPronunciationRepository().invalidate();
            nwrEditorResult('check', result.ok ? { ok: true, message: 'Status: ' + (PRONUNCIATION_STATUS_LABELS[result.status] || result.status) + '.' } : result);
            sendNwrEditor();
        });

        window.EASBridge.on('encoder:nwrEditorExport', () => {
            window.EASBridge.send('encoder:nwrEditorExportData', exportPersonalPronunciationText());
        });

        window.EASBridge.on('encoder:nwrEditorImport', (params) => {
            nwrEditorResult('import', importPersonalPronunciationText(params?.text));
            sendNwrEditor();
        });

        window.EASBridge.on('encoder:nwrEditorWithdraw', async (params) => {
            const result = await withdrawSubmission(String(params?.id || ''), { apiUrl: TTS_BACKEND_URL });
            nwrEditorResult('withdraw', result.ok ? { ok: true, message: 'Withdrawn.' } : result);
            sendNwrEditor();
        });

        onPronunciationSelectionChange(() => sendNwrPronunciationData());

        window.EASBridge.on('encoder:requestCustomEvents', () => {
            window.EASBridge.send('encoder:customEventsData', { events: readCustomEvents() });
        });

        window.EASBridge.on('encoder:saveCustomEvent', (params) => {
            const reserved = new Set(Object.keys(window.sameEvents || {}));
            const result = addCustomEvent(params?.code, params?.name, { reserved });
            window.EASBridge.send('encoder:customEventResult', result.ok
                ? { ok: true, action: result.replaced ? 'updated' : 'saved', code: result.code, name: result.name }
                : { ok: false, error: result.error });
        });

        window.EASBridge.on('encoder:removeCustomEvent', (params) => {
            const result = removeCustomEvent(params?.code);
            window.EASBridge.send('encoder:customEventResult', { ok: result.ok, action: 'removed', code: result.code || String(params?.code || '') });
        });

        onCustomEventsChange(() => sendEventsData());

        window.EASBridge.on('encoder:suggestVoice', (params) => {
            const voice = suggestedTtsVoice(String(params?.endecMode || 'DEFAULT'), String(params?.originator || ''));
            window.EASBridge.send('encoder:suggestedVoice', { voice, endecMode: params?.endecMode || '', originator: params?.originator || '' });
        });

        window.EASBridge.on('encoder:requestAlertText', async (params) => {
            const header = String(params?.header || '').trim();
            if (!header) {
                window.EASBridge.send('encoder:alertText', { ok: false, error: 'Add at least one location first, so there is an alert to read.' });
                return;
            }
            try {
                const { text, style } = await alertTextFor(header, String(params?.endecMode || 'DEFAULT'), params?.fipsMode === 'ca');
                window.EASBridge.send('encoder:alertText', { ok: true, text, style: style || '' });
            } catch (error) {
                window.EASBridge.send('encoder:alertText', { ok: false, error: 'Could not turn this header into text.' });
            }
        });

        const sendCustomLocationsData = () => {
            window.EASBridge.send('encoder:customLocationsData', { locations: readCustomLocations() });
        };

        window.EASBridge.on('encoder:requestCustomLocations', sendCustomLocationsData);

        window.EASBridge.on('encoder:saveCustomLocation', (params) => {
            const result = addCustomLocation(params?.code, params?.name, { isReserved: isStandardLocationKey });
            window.EASBridge.send('encoder:customLocationResult', result.ok
                ? { ok: true, action: result.replaced ? 'updated' : 'saved', code: result.code, name: result.name }
                : { ok: false, error: result.error });
        });

        window.EASBridge.on('encoder:removeCustomLocation', (params) => {
            const result = removeCustomLocation(params?.code);
            window.EASBridge.send('encoder:customLocationResult', { ok: result.ok, action: 'removed', code: result.code || String(params?.code || '') });
        });

        onCustomLocationsChange(() => sendCustomLocationsData());

        window.EASBridge.on('encoder:requestCounties', (params) => {
            const stateCode = params?.state;
            if (!stateCode || !window.county || !window.county[stateCode]) {
                window.EASBridge.send('encoder:countiesData', { counties: [] });
                return;
            }
            const countiesArr = [];
            for (const [code, name] of Object.entries(window.county[stateCode])) {
                countiesArr.push({ code: code, name: name });
            }
            countiesArr.sort((a, b) => a.code.localeCompare(b.code));
            window.EASBridge.send('encoder:countiesData', { counties: countiesArr });
        });

        window.EASBridge.on('encoder:generate', async (params) => {
            try {
                window.EASBridge.send('encoder:generateState', { active: true });
                const el = (id) => document.getElementById(id);
                if (params.originator && el('originators')) el('originators').value = params.originator;
                if (params.event && el('events')) el('events').value = params.event;
                if (params.hours != null && el('hr')) { setSelectNumericValue(el('hr'), params.hours); el('hr').dispatchEvent(new Event('change')); }
                if (params.minutes != null && el('min')) setSelectNumericValue(el('min'), params.minutes);
                if (params.sender && el('par')) el('par').value = params.sender;
                if (params.attentionTone != null && el('att')) { el('att').value = params.attentionTone.toString(); el('att').dispatchEvent(new Event('change')); }
                if (params.toneDuration != null && el('tlen')) el('tlen').value = params.toneDuration.toString();
                if (params.endecMode && el('overallEndecMode')) el('overallEndecMode').value = params.endecMode;
                if (params.clip != null && el('clip')) el('clip').checked = params.clip;
                if (params.endecResample != null && el('endecResample')) el('endecResample').checked = params.endecResample;
                if (params.announcementType && el('announcementType')) { el('announcementType').value = params.announcementType; el('announcementType').dispatchEvent(new Event('change')); }
                if (params.nwrPronunciation && typeof params.nwrPronunciation === 'object') writePronunciationSelection({ enabled: params.nwrPronunciation.enabled, source: params.nwrPronunciation.source, ttsReady: params.nwrPronunciation.ttsReady });
                if (params.ttsText != null) { window.ttsText = params.ttsText; if (el('ttsText')) el('ttsText').value = params.ttsText; }
                if (params.ttsVoice) {
                    if (el('ttsVoice')) {
                        el('ttsVoice').value = params.ttsVoice;
                        if (el('ttsVoice').value === params.ttsVoice) {
                            el('ttsVoice').dispatchEvent(new Event('change'));
                        }
                    }
                    window.ttsVoice = params.ttsVoice;
                }
                if (params.nativeTtsRate != null) window._nativeTtsRate = params.nativeTtsRate;
                if (params.nativeTtsPitch != null) window._nativeTtsPitch = params.nativeTtsPitch;
                if (params.ttsRate != null && el('ttsRate')) { el('ttsRate').value = params.ttsRate.toString(); el('ttsRate').dispatchEvent(new Event('input')); }
                if (params.ttsPitch != null && el('ttsPitch')) { el('ttsPitch').value = params.ttsPitch.toString(); el('ttsPitch').dispatchEvent(new Event('input')); }
                if (params.ttsVolume != null && el('ttsVolume')) { el('ttsVolume').value = params.ttsVolume.toString(); el('ttsVolume').dispatchEvent(new Event('input')); }
                if (params.bitcrushSpeechify != null && el('shouldBitcrushSpeechify')) el('shouldBitcrushSpeechify').checked = params.bitcrushSpeechify;
                if (params.overrideTZ && el('useOverrideTZ') && selectHasValue(el('useOverrideTZ'), String(params.overrideTZ))) el('useOverrideTZ').value = String(params.overrideTZ);
                if (params.vmifyCustom != null && el('enable-vmify-custom')) { el('enable-vmify-custom').checked = params.vmifyCustom; el('enable-vmify-custom').dispatchEvent(new Event('change')); }
                if (params.vmifyCustomIntensity != null && el('vmify-custom-intensity')) el('vmify-custom-intensity').value = params.vmifyCustomIntensity.toString();
                if (params.announcementAutoLevel != null && el('announcementAutoLevel')) el('announcementAutoLevel').checked = params.announcementAutoLevel;
                if (params.announcementGain != null && el('announcementGain')) { el('announcementGain').value = params.announcementGain.toString(); el('announcementGain').dispatchEvent(new Event('input')); }
                if (params.eomDelay != null && el('silenceMessageToEom')) {
                    el('silenceMessageToEom').value = (1000 + Number(params.eomDelay)).toString();
                }
                if (params.silenceUniform != null && el('silenceUniform')) { el('silenceUniform').checked = params.silenceUniform; el('silenceUniform').dispatchEvent(new Event('change')); }
                for (const silenceId of ['silencePreTone', 'silenceHeadersToAttention', 'silenceAttentionToMessage', 'silenceMessageToEom', 'silenceEomToEnd']) {
                    if (params[silenceId] != null && el(silenceId)) el(silenceId).value = params[silenceId].toString();
                }
                if (params.messageLimitEnabled != null && el('messageLimitEnabled')) el('messageLimitEnabled').checked = !!params.messageLimitEnabled;
                if (params.messageLimitSeconds != null && el('messageLimitSeconds')) el('messageLimitSeconds').value = params.messageLimitSeconds.toString();
                if (typeof params.dasdecLanguage === 'string' && el('dasdecLanguage') && isDasdecLanguage(params.dasdecLanguage)) el('dasdecLanguage').value = params.dasdecLanguage;
                if (typeof params.dasdecSpanishVoice === 'string' && params.dasdecSpanishVoice && el('dasdecSpanishVoice')) el('dasdecSpanishVoice').dataset.wanted = params.dasdecSpanishVoice;
                if (params.preHeaderAudio != null || params.postEomAudio != null) {
                    await loadPrePostManifest();
                }
                for (const [slot, key] of [['pre', 'preHeaderAudio'], ['post', 'postEomAudio']]) {
                    if (params[key] == null) continue;
                    const choice = String(params[key]) || 'none';
                    prePostOverrides[slot] = choice;
                    const select = el(PRE_POST_SLOTS[slot].select);
                    if (select) {
                        select.value = choice;
                        syncPrePostUi(slot);
                    }
                }
                for (const [slot, key] of [['pre', 'silencePreHeaderToHeaders'], ['post', 'silenceEomToPostEom']]) {
                    if (params[key] == null) continue;
                    prePostOverrides[slot + 'Gap'] = params[key].toString();
                    if (el(key)) el(key).value = params[key].toString();
                }

                if (params.fipsMode && el('fipsMode')) {
                    el('fipsMode').value = params.fipsMode;
                }

                if (Array.isArray(params.locations)) {
                    window.locations.length = 0;
                    params.locations.forEach(loc => window.locations.push(loc));
                    updateTable();
                }

                if (el('encoderMode')) { el('encoderMode').value = 'builder'; el('encoderMode').dispatchEvent(new Event('change')); }

                if (params.time && isTimeselectValueValid(params.time)) {
                    timeselect.value = params.time;
                    lastValidTimeselectValue = params.time;
                    updateHeaderPreview();
                } else {
                    stime();
                }

                await generateEas();
                window.EASBridge.send('encoder:generateState', { active: false, success: true, header: alertInfo ? alertInfo.header : '' });
            } catch (err) {
                console.error('[EASBridge] Generate error:', err);
                window.EASBridge.send('encoder:status', { text: 'ERROR: ' + err.message });
                window.EASBridge.send('encoder:generateState', { active: false, success: false });
            }
        });

        window._nativeCustomAudioBuffer = null;
        window.EASBridge.on('encoder:loadCustomAudio', async (params) => {
            try {
                const base64 = params?.base64;
                if (!base64) return;
                const binaryStr = atob(base64);
                const bytes = new Uint8Array(binaryStr.length);
                for (let i = 0; i < binaryStr.length; i++) {
                    bytes[i] = binaryStr.charCodeAt(i);
                }
                window._nativeCustomAudioBuffer = bytes.buffer;
                window.EASBridge.send('encoder:status', { text: '[LOG] Custom audio loaded (' + Math.round(bytes.length / 1024) + ' KB)' });
            } catch (err) {
                console.error('[EASBridge] loadCustomAudio error:', err);
                window.EASBridge.send('encoder:status', { text: 'ERROR: Failed to load custom audio: ' + err.message });
            }
        });

        window._nativePreHeaderAudioBuffer = null;
        window._nativePostEomAudioBuffer = null;
        for (const [eventName, slot] of [['encoder:loadPreHeaderAudio', 'pre'], ['encoder:loadPostEomAudio', 'post']]) {
            const spec = PRE_POST_SLOTS[slot];
            window.EASBridge.on(eventName, async (params) => {
                try {
                    if (params?.clear) {
                        window[spec.nativeKey] = null;
                        window.EASBridge.send('encoder:status', { text: '[LOG] ' + spec.label + ' cleared' });
                        return;
                    }
                    const base64 = params?.base64;
                    if (!base64) return;
                    const binaryStr = atob(base64);
                    const bytes = new Uint8Array(binaryStr.length);
                    for (let i = 0; i < binaryStr.length; i++) {
                        bytes[i] = binaryStr.charCodeAt(i);
                    }
                    window[spec.nativeKey] = bytes.buffer;
                    window.EASBridge.send('encoder:status', { text: '[LOG] ' + spec.label + ' loaded (' + Math.round(bytes.length / 1024) + ' KB)' });
                } catch (err) {
                    console.error('[EASBridge] ' + eventName + ' error:', err);
                    window.EASBridge.send('encoder:status', { text: 'ERROR: Failed to load ' + spec.label.toLowerCase() + ': ' + err.message });
                }
            });
        }

        window.EASBridge.on('encoder:togglePlayback', () => {
            const el = document.getElementById('audioPlayback');
            if (!el || !el.src) return;
            if (el.paused) {
                el.play();
            } else {
                el.pause();
            }
        });

        window.EASBridge.on('encoder:stopPlayback', () => {
            const el = document.getElementById('audioPlayback');
            if (!el) return;
            el.pause();
            el.currentTime = 0;
        });

        window.EASBridge.on('encoder:seekPlayback', (params) => {
            const el = document.getElementById('audioPlayback');
            if (!el || !el.duration) return;
            el.currentTime = (params?.fraction || 0) * el.duration;
        });

        const _setupPlaybackReporting = () => {
            const el = document.getElementById('audioPlayback');
            if (!el) return;
            const send = () => {
                window.EASBridge.send('encoder:playbackState', {
                    playing: !el.paused,
                    currentTime: el.currentTime || 0,
                    duration: el.duration || 0,
                });
            };
            el.addEventListener('play', send);
            el.addEventListener('pause', send);
            el.addEventListener('ended', () => { el.currentTime = 0; send(); });
            el.addEventListener('timeupdate', send);
        };
        _setupPlaybackReporting();
        new MutationObserver(() => _setupPlaybackReporting())
            .observe(document.querySelector('.control-panel') || document.body, { childList: true, subtree: true });

        window.EASBridge.on('encoder:save', async (params) => {
            try {
                await saveAudioFile(params && params.export ? params.export : null);
            } catch (err) {
                console.error('[EASBridge] Save error:', err);
            }
        });

        window.EASBridge.on('encoder:requestExportChoices', async () => {
            window.EASBridge.send('encoder:exportChoices', {
                ...(await exportChoices({ originalLabel: ENCODER_ORIGINAL_RATE_LABEL })),
                prefs: encoderExportPrefs,
            });
        });

        window.EASBridge.on('encoder:requestHeaderPreview', (params) => {
            try {
                const locs = Array.isArray(params && params.locations) ? params.locations : [];
                if (locs.length < 1) {
                    window.EASBridge.send('encoder:headerPreview', { header: '' });
                    return;
                }
                const hours = String((params && params.hours) || '0').padStart(2, '0');
                const minutes = String((params && params.minutes) || '0').padStart(2, '0');
                let par = (params && params.sender) || '';
                if (par.length < 8) par += ' '.repeat(8 - par.length);
                const headerTime = (params && params.time && isTimeselectValueValid(params.time)) ? new Date(params.time) : new Date();
                const header = create_header_string(
                    (params && params.originator) || '',
                    (params && params.event) || '',
                    locs,
                    hours + minutes,
                    headerTime,
                    par
                );
                window.EASBridge.send('encoder:headerPreview', { header: header || '' });
            } catch (err) {
                window.EASBridge.send('encoder:headerPreview', { header: '' });
            }
        });

        window.EASBridge.on('encoder:setTimeToNow', () => {
            stime();
        });

        const bytesToBase64 = (bytes) => {
            let binary = '';
            const step = 0x8000;
            for (let i = 0; i < bytes.length; i += step) {
                binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
            }
            return btoa(binary);
        };

        window.EASBridge.on('encoder:parseHeader', (params) => {
            const requestId = params?.requestId ?? 0;
            const resolved = resolveHeaderInput(String(params?.header || '').trim());
            if (!resolved.ok) {
                window.EASBridge.send('encoder:headerParsed', { requestId, ok: false, error: resolved.error || 'That header could not be read.' });
                return;
            }
            const parsed = parseSameHeaderParam(resolved.header);
            if (!parsed) {
                window.EASBridge.send('encoder:headerParsed', { requestId, ok: false, error: 'That header could not be read.' });
                return;
            }
            window.EASBridge.send('encoder:headerParsed', {
                requestId,
                ok: true,
                header: resolved.header,
                origin: parsed.origin || '',
                event: parsed.event || '',
                locations: (parsed.locations || []).filter((code) => /^\d{6}$/.test(code)),
                duration: parsed.duration || '',
                issue: parsed.issue || '',
                station: parsed.station || '',
                notes: resolved.notes || []
            });
        });

        window.EASBridge.on('encoder:handoffToDecoder', () => {
            if (!lastWavBlob) {
                window.EASBridge.send('encoder:status', { text: '[WARN] Generate an alert first.' });
                return;
            }
            handIn('decoder', { audio: decoderHandoffAudio() }, { what: 'Alert audio' });
        });

        window.EASBridge.on('encoder:handoffSplicerAlert', () => {
            const payload = splicerAlertPayload();
            if (!payload) {
                window.EASBridge.send('encoder:splicerAlert', { ok: false });
                return;
            }
            const pcm = payload.alert.pcm;
            const pcm16 = new Int16Array(pcm.length);
            for (let i = 0; i < pcm.length; i++) {
                const s = Math.max(-1, Math.min(1, pcm[i]));
                pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
            }
            window.EASBridge.send('encoder:splicerAlert', {
                ok: true,
                sampleRate: payload.alert.sampleRate,
                parts: payload.alert.parts,
                info: payload.alert.info,
                pcm16: bytesToBase64(new Uint8Array(pcm16.buffer))
            });
        });

        const _origAddStatus = addStatus;
        addStatus = function(stat, type) {
            _origAddStatus(stat, type);
            if (window.EASBridge) {
                const plainText = stat.replace(/<[^>]*>/g, '');
                window.EASBridge.send('encoder:status', { text: '[' + (type || 'LOG') + '] ' + plainText });
            }
        };

        window.EASBridge.on('encoder:resolveFips', (params) => {
            const codes = params?.codes;
            if (!Array.isArray(codes)) return;
            const results = codes.map((fips) => {
                const stateCode = fips.slice(1, 3);
                const countyCode = fips.slice(3, 6);
                const countyName = window.county?.[stateCode]?.[countyCode] || '';
                const stateAbbr = window.state?.[stateCode] || '';
                const caName = window.canadaCounty?.[fips.slice(1)] || '';
                if (countyName) return { code: fips, county: countyName, state: stateAbbr };
                if (caName) return { code: fips, county: caName, state: 'CA' };
                return { code: fips, county: customLocationName(fips) || 'Custom code', state: stateAbbr };
            });
            window.EASBridge.send('encoder:fipsResolved', { results: results });
        });

        window.EASBridge.on('normalizer:run', async (params) => {
            const text = params?.text || '';
            const repeat = params?.repeat || false;
            const ready = await loadNormalizer();
            const result = ready ? window.normalizeNwsBulletin(text, { repeat }) : text;
            window.EASBridge.send('normalizer:result', { result });
        });

        window.EASBridge.on('encoder:requestProductText', async (params) => {
            const header = String(params?.header || '');
            const product = isAwipsProductInput(header);
            const text = product ? await normalizedProductText(header) : '';
            window.EASBridge.send('encoder:productText', { header, product, text });
        });

        sendEncoderData();

        console.log('[EASBridge] Encoder bridge handlers registered');
    }
})();
