// Speechify WASM voice variants.
//
// A voice in assets/wasm_tts_voices/spfy/voices/manifest.json can come with two
// add-ons: `bank16`, the same recordings at 16 kHz, and `s2m`, a model that
// picks the units the way Speechify 2 did (the NOAA Weather Radio sound). Each
// combination a voice offers is one entry in a voice list, asked of the worker
// (spfy-worker.js) as `<id>[+s2m][@16k]`.

const S2M_SUFFIX = '+s2m';
const KHZ16_SUFFIX = '@16k';
const KHZ8_SUFFIX = '@8k';

function addOnFiles(voice, name) {
    const files = voice && voice[name] && voice[name].files;
    return Array.isArray(files) ? files : [];
}

function sumBytes(files) {
    let total = 0;
    for (const file of files) total += Number(file && file.bytes) > 0 ? Number(file.bytes) : 0;
    return total;
}

/** Split `<id>[+s2m][@16k]` into its voice id, sample rate in kHz, and Speechify 2 flag. */
export function parseSpfyVariant(value) {
    let id = ('' + (value ?? '')).trim().toLowerCase();
    let khz = 8;
    let s2m = false;

    if (id.endsWith(KHZ16_SUFFIX)) {
        khz = 16;
        id = id.slice(0, -KHZ16_SUFFIX.length);
    }

    else if (id.endsWith(KHZ8_SUFFIX)) {
        id = id.slice(0, -KHZ8_SUFFIX.length);
    }

    if (id.endsWith(S2M_SUFFIX)) {
        s2m = true;
        id = id.slice(0, -S2M_SUFFIX.length);
    }

    return { id, khz, s2m };
}

/** The inverse of parseSpfyVariant; the id keeps the manifest's spelling. */
export function formatSpfyVariant({ id, khz = 8, s2m = false } = {}) {
    return ('' + (id ?? '')).trim() + (s2m ? S2M_SUFFIX : '') + (khz === 16 ? KHZ16_SUFFIX : '');
}

/** Whether a manifest voice has what a variant needs. */
export function spfyVoiceOffers(voice, { khz = 8, s2m = false } = {}) {
    if (!voice || !voice.id) return false;
    if (khz === 16 && !addOnFiles(voice, 'bank16').length) return false;
    if (s2m && !addOnFiles(voice, 's2m').length) return false;
    return khz === 8 || khz === 16;
}

/**
 * Bytes a browser downloads for a variant: at 16 kHz the 16 kHz bank replaces
 * the 8 kHz one, and Speechify 2 adds the model.
 */
export function spfyVariantBytes(voice, { khz = 8, s2m = false } = {}) {
    const base = Array.isArray(voice && voice.files) ? voice.files : [];
    const bank8 = ('' + ((voice && voice.prefix) || '')) + '8.vdb';
    let total = khz === 16
        ? sumBytes(base.filter((file) => file && file.name !== bank8)) + sumBytes(addOnFiles(voice, 'bank16'))
        : sumBytes(base);
    if (s2m) total += sumBytes(addOnFiles(voice, 's2m'));
    return total;
}

/**
 * Every variant a manifest voice offers, plainest first: 8 kHz, 16 kHz, then
 * the Speechify 2 selection at each rate.
 */
export function spfyVoiceVariants(voice) {
    const variants = [];
    if (!voice || !voice.id) return variants;

    for (const s2m of [false, true]) {
        for (const khz of [8, 16]) {
            if (!spfyVoiceOffers(voice, { khz, s2m })) continue;
            variants.push({
                id: '' + voice.id,
                khz,
                s2m,
                value: formatSpfyVariant({ id: voice.id, khz, s2m }),
                totalBytes: spfyVariantBytes(voice, { khz, s2m }),
            });
        }
    }

    return variants;
}
