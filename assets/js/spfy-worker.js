importScripts('wasm-voice-cache.js');
importScripts('spfy_wasm.js');

var BASE_URL = '../wasm_tts_voices/spfy/';
var WASM_URL = BASE_URL + 'spfy_wasm.wasm';
var MANIFEST_URL = BASE_URL + 'voices/manifest.json';
var WASM_CACHE_KEY = 'spfy/spfy_wasm.wasm';
var DEFAULT_VOICE = 'tom';
var FS_DIR = '/voice';
var WRITE_CHUNK = 8 * 1024 * 1024;
var S2M_TAG = '\\!s2m ';

var manifest = null;
var wasmBytes = null;
var mod = null;
var api = null;
// One engine instance holds one voice at one sample rate; the Speechify 2
// model is added to it the first time a request asks for that selection.
// Users know that selection as "CRS Mode", so every message says so.
var loadedVoice = null;
var loadedKhz = 0;
var modelReady = false;
var ready = false;
var booting = false;
var busy = false;
var queue = [];

function progress(msg) { postMessage({ type: 'progress', data: msg }); }

function makeDownloadSink(label) {
    return WasmVoiceCache.makeAggregateProgress(label, function (u) {
        postMessage({ type: 'download', label: u.label, loaded: u.loaded, total: u.total });
    });
}

function voicePartKey(voice, f, idx) {
    return 'spfy/voices/' + voice.dir + '/' + f.name + '@' + f.bytes + (f.sha ? '#' + f.sha : '') + '.part' + idx;
}

function addOnFiles(voice, name) {
    return (voice && voice[name] && voice[name].files) || [];
}

function currentCacheKeys() {
    var keep = [WASM_CACHE_KEY];
    var list = (manifest && manifest.voices) || [];
    for (var i = 0; i < list.length; i++) {
        var v = list[i];
        var files = (v.files || []).concat(addOnFiles(v, 'bank16'), addOnFiles(v, 's2m'));
        for (var j = 0; j < files.length; j++) {
            var f = files[j];
            var parts = f.parts || [];
            for (var k = 0; k < parts.length; k++) {
                keep.push(voicePartKey(v, f, k));
            }
        }
    }
    return keep;
}

function boot() {
    if (booting) return;
    booting = true;

    var reportDownload = makeDownloadSink('Speechify engine');
    WasmVoiceCache.resolveUrl(MANIFEST_URL).then(function (manifestUrl) {
        return fetch(manifestUrl, { cache: 'no-store' });
    }).then(function (r) {
        if (!r || !r.ok) throw new Error('Speechify voice manifest fetch failed (HTTP ' + (r ? r.status : '?') + ').');
        return r.json();
    }).then(function (m) {
        manifest = m;
        if (!manifest || !manifest.voices || !manifest.voices.length) {
            throw new Error('Speechify voice manifest is empty.');
        }
        WasmVoiceCache.pruneKeys('spfy/', currentCacheKeys());
        return WasmVoiceCache.fetchCachedBlob(WASM_URL, {
            cacheKey: WASM_CACHE_KEY,
            revalidate: true,
            onProgress: reportDownload('wasm'),
        });
    }).then(function (blob) {
        return blob.arrayBuffer();
    }).then(function (ab) {
        wasmBytes = new Uint8Array(ab);
        ready = true;
        postMessage({ type: 'ready' });
        pump();
    }).catch(function (err) {
        postMessage({ type: 'fatal', error: (err && err.message) ? err.message : ('' + err) });
    });
}

function defaultVoiceId() {
    return (manifest && manifest.default) || DEFAULT_VOICE;
}

// A voice is asked for as `<id>[+s2m][@16k]` (assets/js/spfy-voices.js builds
// and documents these): `+s2m` selects units the Speechify 2 way, `@16k` plays
// the voice's 16 kHz bank instead of the 8 kHz one.
function parseRequest(value) {
    var id = ('' + (value || defaultVoiceId())).trim().toLowerCase();
    var khz = 8;
    var s2m = false;
    if (id.slice(-4) === '@16k') { khz = 16; id = id.slice(0, -4); }
    else if (id.slice(-3) === '@8k') { id = id.slice(0, -3); }
    if (id.slice(-4) === '+s2m') { s2m = true; id = id.slice(0, -4); }
    return { id: id || defaultVoiceId(), khz: khz, s2m: s2m };
}

function findVoice(id) {
    var want = ('' + (id || defaultVoiceId())).toLowerCase();
    var list = (manifest && manifest.voices) || [];
    for (var i = 0; i < list.length; i++) {
        if (('' + list[i].id).toLowerCase() === want) return list[i];
    }
    return null;
}

function partUrl(voice, part) {
    if (/^https?:\/\//i.test(part)) return part;
    return BASE_URL + 'voices/' + voice.dir + '/' + part;
}

function createModule() {
    return createSpfyModule({
        wasmBinary: wasmBytes,
        locateFile: function (path, prefix) {
            if (path.slice(-5) === '.wasm') return WASM_URL;
            return prefix + path;
        },
        print: function () { },
        printErr: function () { },
    });
}

function writeBlobChunks(m, stream, blob, pos) {
    var offset = 0;
    function next() {
        if (offset >= blob.size) return Promise.resolve(pos);
        var slice = blob.slice(offset, Math.min(offset + WRITE_CHUNK, blob.size));
        return slice.arrayBuffer().then(function (ab) {
            var u8 = new Uint8Array(ab);
            m.FS.write(stream, u8, 0, u8.length, pos);
            pos += u8.length;
            offset += u8.length;
            return next();
        });
    }
    return next();
}

function writeVoiceFile(m, name, partBlobs) {
    var stream = m.FS.open(FS_DIR + '/' + name, 'w');
    var p = Promise.resolve(0);
    for (var i = 0; i < partBlobs.length; i++) {
        (function (blob) {
            p = p.then(function (pos) { return writeBlobChunks(m, stream, blob, pos); });
        })(partBlobs[i]);
    }
    return p.then(function () {
        m.FS.close(stream);
    }, function (err) {
        try { m.FS.close(stream); } catch (e) { }
        throw err;
    });
}

function fetchFiles(voice, files, reportDownload) {
    return Promise.all(files.map(function (f) {
        return Promise.all(f.parts.map(function (part, idx) {
            return WasmVoiceCache.fetchCachedBlob(partUrl(voice, part), {
                cacheKey: voicePartKey(voice, f, idx),
                expectedBytes: f.parts.length === 1 ? f.bytes : null,
                onProgress: reportDownload(f.name + '#' + idx),
            });
        }));
    }));
}

function writeFiles(m, files, fileParts) {
    var p = Promise.resolve();
    files.forEach(function (f, fi) {
        p = p.then(function () { return writeVoiceFile(m, f.name, fileParts[fi]); });
    });
    return p;
}

// The files an instance at `khz` needs: at 16 kHz the 16 kHz bank takes the
// place of the 8 kHz one, which is then neither fetched nor held in memory.
function instanceFiles(voice, khz) {
    if (khz !== 16) return voice.files;
    var bank8 = voice.prefix + '8.vdb';
    return voice.files.filter(function (f) { return f.name !== bank8; }).concat(addOnFiles(voice, 'bank16'));
}

function variantLabel(voice, req) {
    return voice.display + (req.khz === 16 ? ', 16 kHz' : '') + (req.s2m ? ', CRS Mode' : '');
}

function ensureVoice(voice, req) {
    if (mod && api && loadedVoice === voice.id && loadedKhz === req.khz) return Promise.resolve();

    mod = null;
    api = null;
    loadedVoice = null;
    loadedKhz = 0;
    modelReady = false;

    var label = variantLabel(voice, { khz: req.khz, s2m: false });
    var files = instanceFiles(voice, req.khz);
    var reportDownload = makeDownloadSink('Speechify voice (' + label + ')');
    progress('Downloading Speechify voice "' + label + '"...');

    return fetchFiles(voice, files, reportDownload).then(function (fileParts) {
        progress('Initializing Speechify voice "' + label + '"...');
        return createModule().then(function (m) {
            try { m.FS.mkdir(FS_DIR); } catch (e) { }
            return writeFiles(m, files, fileParts).then(function () { return m; });
        });
    }).then(function (m) {
        var extended = typeof m._spfy_wasm_init_khz === 'function' && typeof m._spfy_wasm_s2m_error === 'function';
        var voiceApi = {
            init: m.cwrap('spfy_wasm_init', 'number', ['string', 'string']),
            initKhz: extended ? m.cwrap('spfy_wasm_init_khz', 'number', ['string', 'string', 'number']) : null,
            s2mError: extended ? m.cwrap('spfy_wasm_s2m_error', 'string', ['string']) : null,
            s2mRefresh: extended ? m.cwrap('spfy_wasm_s2m_refresh', null, []) : null,
            synth: m.cwrap('spfy_wasm_synth', 'number', ['string']),
            pcmPtr: m.cwrap('spfy_wasm_pcm_ptr', 'number', []),
            pcmLen: m.cwrap('spfy_wasm_pcm_len', 'number', []),
            sampleRate: m.cwrap('spfy_wasm_sample_rate', 'number', []),
        };
        if (req.khz === 16 && !voiceApi.initKhz) {
            throw new Error('This Speechify engine build cannot load a 16 kHz bank.');
        }
        var rc = req.khz === 16 ? voiceApi.initKhz(FS_DIR, voice.prefix, 16) : voiceApi.init(FS_DIR, voice.prefix);
        if (rc !== 0) {
            throw new Error('Speechify voice "' + label + '" failed to load (code ' + rc + ').');
        }
        mod = m;
        api = voiceApi;
        loadedVoice = voice.id;
        loadedKhz = req.khz;
        progress('Speechify voice "' + label + '" ready.');
    });
}

// The model is read once into the engine's own memory, so the copy in the
// file system is dropped afterwards: it is 170-320 MB.
function ensureModel(voice) {
    if (modelReady) return Promise.resolve();
    if (!api.s2mError || !api.s2mRefresh) {
        return Promise.reject(new Error('This Speechify engine build has no CRS Mode.'));
    }

    var files = addOnFiles(voice, 's2m');
    var reportDownload = makeDownloadSink('Speechify CRS Mode model (' + voice.display + ')');
    progress('Downloading the CRS Mode model for "' + voice.display + '"...');

    var m = mod;
    return fetchFiles(voice, files, reportDownload).then(function (fileParts) {
        progress('Loading the CRS Mode model for "' + voice.display + '"...');
        return writeFiles(m, files, fileParts);
    }).then(function () {
        api.s2mRefresh();
        var why = api.s2mError(S2M_TAG + 'x');
        files.forEach(function (f) {
            if (f.name.slice(-5) !== '.s215') return;
            try { m.FS.unlink(FS_DIR + '/' + f.name); } catch (e) { }
        });
        if (why) throw new Error('CRS Mode is not available for "' + voice.display + '": ' + why + '.');
        modelReady = true;
        progress('CRS Mode model for "' + voice.display + '" ready.');
    });
}

function ensureRequest(voiceId) {
    var req = parseRequest(voiceId);
    var voice = findVoice(req.id);
    if (!voice) return Promise.reject(new Error('Unknown Speechify voice "' + voiceId + '".'));
    if (req.khz === 16 && !addOnFiles(voice, 'bank16').length) {
        return Promise.reject(new Error('Speechify voice "' + voice.display + '" has no 16 kHz bank.'));
    }
    if (req.s2m && !addOnFiles(voice, 's2m').length) {
        return Promise.reject(new Error('Speechify voice "' + voice.display + '" has no CRS Mode model.'));
    }
    return ensureVoice(voice, req).then(function () {
        return req.s2m ? ensureModel(voice) : null;
    }).then(function () {
        return req;
    });
}

function runSynth(job) {
    return ensureRequest(job.voice).then(function (req) {
        var text = req.s2m ? S2M_TAG + job.text : job.text;
        if (req.s2m) {
            var why = api.s2mError(text);
            if (why) {
                postMessage({ type: 'synth-error', error: 'CRS Mode failed: ' + why + '.' });
                return;
            }
        }
        var rc = api.synth(text);
        if (rc !== 0) {
            postMessage({ type: 'synth-error', error: 'Synthesis failed (code ' + rc + ').' });
            return;
        }
        var ptr = api.pcmPtr();
        var n = api.pcmLen();
        var sr = api.sampleRate();
        if (!ptr || !n) {
            postMessage({ type: 'synth-error', error: 'Synthesis returned empty audio.' });
            return;
        }
        var view = mod.HEAP16.subarray(ptr >> 1, (ptr >> 1) + n);
        var f32 = new Float32Array(n);
        for (var i = 0; i < n; i++) f32[i] = view[i] / 32768;
        postMessage({ type: 'audio', pcm: f32.buffer, sampleRate: sr }, [f32.buffer]);
    });
}

function pump() {
    if (!ready || busy || !queue.length) return;
    busy = true;
    var job = queue.shift();
    runSynth(job).catch(function (err) {
        postMessage({ type: 'synth-error', error: (err && err.message) ? err.message : ('' + err) });
    }).then(function () {
        busy = false;
        pump();
    });
}

onmessage = function (e) {
    var m = e.data || {};
    if (m.type === 'synth') {
        queue.push({ text: m.text, voice: m.voice || null });
        pump();
    }
};

boot();
