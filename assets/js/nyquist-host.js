const RVAL = ['error', 'audio', 'int', 'double', 'string', 'labels', 'list'];

const DEFAULT_PROJECT = {
    version: [2, 4, 2],
    language: 'en',
    trackCount: 1,
    selectedTrackPositions: [1],
    selectedChannels: 1,
    trackName: 'Audio Track',
};

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
    'November', 'December'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function createTokenizer() {
    const state = { tokens: [], tok: '', sl: false, q: false, paren: 0 };
    const endToken = () => {
        if (state.tok) {
            state.tokens.push(state.tok);
            state.tok = '';
        }
    };
    state.tokenize = (line, eof, trimStart, trimEnd) => {
        const chars = Array.from(line).slice(trimStart, line.length - trimEnd);
        for (let c of chars) {
            if (state.q && !state.sl && c === '\\') {
                state.sl = true;
                continue;
            }
            if (!state.sl && c === '"') {
                if (!state.q) {
                    if (!state.paren) endToken();
                    state.tok += c;
                    state.q = true;
                } else {
                    state.tok += c;
                    if (!state.paren) endToken();
                    state.q = false;
                }
            } else if (!state.q && !state.paren && (c === ' ' || c === '\t')) {
                endToken();
            } else if (!state.q && c === ';') {
                break;
            } else if (!state.q && c === '(') {
                if (++state.paren === 1) {
                    endToken();
                    state.tok += c;
                } else {
                    state.tok += c;
                }
            } else if (!state.q && c === ')') {
                if (--state.paren === 0) {
                    state.tok += c;
                    endToken();
                } else if (state.paren < 0) {
                    state.paren = 0;
                    endToken();
                } else {
                    state.tok += c;
                }
            } else {
                if (state.sl && state.paren) state.tok += '\\';
                if (state.sl && !state.paren && c === 'n') c = '\n';
                state.tok += c;
            }
            state.sl = false;
        }
        if (eof || (!state.q && !state.paren)) {
            endToken();
            return true;
        }
        if (state.q) state.tok += '\n';
        return false;
    };
    return state;
}

function tokenizeAll(text) {
    const t = createTokenizer();
    t.tokenize(text, true, 1, 1);
    return t.tokens;
}

export function unquote(s, allowParens = true, extra = null) {
    if (extra) extra.value = '';
    if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') return s.slice(1, -1);
    if (allowParens && s.length >= 2 && s[0] === '(' && s[s.length - 1] === ')') {
        const tokens = tokenizeAll(s);
        if (tokens.length > 1) {
            if (extra && tokens[1][0] === '(') {
                extra.value = unquote(tokens[0], false);
                return unquote(tokens[1]);
            }
            return unquote(tokens[1], false);
        }
        return '';
    }
    return s;
}

export function parseChoices(text) {
    if (text[0] === '(') {
        return tokenizeAll(text).map((choice) => {
            const extra = { value: '' };
            const label = unquote(choice, true, extra);
            return { internal: extra.value || label, label };
        });
    }
    const body = text[0] === '"' ? text.slice(1, -1) : text;
    return body.split(',').map((c) => c.trim()).filter((c) => c).map((c) => ({ internal: c, label: c }));
}

function ctrlNumber(s) {
    const v = parseFloat(String(s).trim());
    return Number.isFinite(v) ? v : 0;
}

const FLOAT_TYPES = new Set(['float', 'real', 'float-text', 'time']);
const INT_TYPES = new Set(['int', 'int-text']);

function parseControl(tokens, plugin) {
    if (tokens.length === 3 && tokens[1] === 'text') return { var: 'text', type: 'text', label: unquote(tokens[2]) };
    if (tokens.length < 5) return null;
    const ctrl = { var: tokens[1], name: unquote(tokens[2]), type: tokens[3], label: tokens[4] };
    ctrl.valStr = tokens.length > 5 ? tokens[5] : '';
    ctrl.val = ctrlNumber(ctrl.valStr);
    if (ctrl.valStr && (ctrl.valStr[0] === '(' || ctrl.valStr[0] === '"')) ctrl.valStr = unquote(ctrl.valStr);
    if (ctrl.type === 'string') {
        ctrl.label = unquote(ctrl.label);
        return ctrl;
    }
    if (ctrl.type === 'choice') {
        ctrl.choices = parseChoices(ctrl.label);
        ctrl.label = '';
        return ctrl;
    }
    if (ctrl.type === 'file') {
        ctrl.label = '';
        return ctrl;
    }
    ctrl.label = unquote(ctrl.label);
    if (tokens.length < 8) return null;
    if (!FLOAT_TYPES.has(ctrl.type) && !INT_TYPES.has(ctrl.type)) {
        plugin.warnings.push(`bad control type '${ctrl.type}' for ${ctrl.var}`);
        return null;
    }
    if (ctrl.type === 'real') ctrl.type = 'float';
    const lowStr = unquote(tokens[6]);
    const highStr = unquote(tokens[7]);
    const isNil = (s) => s.toLowerCase() === 'nil';
    if (isNil(lowStr) && ctrl.type === 'int-text') ctrl.low = -2147483648;
    else if (isNil(lowStr) && ctrl.type === 'float-text') ctrl.low = -3.4028234663852886e38;
    else if (isNil(lowStr) && ctrl.type === 'time') ctrl.low = 0;
    else ctrl.low = ctrlNumber(lowStr);
    if (isNil(highStr) && ctrl.type === 'int-text') ctrl.high = 2147483647;
    else if (isNil(highStr) && (ctrl.type === 'float-text' || ctrl.type === 'time')) ctrl.high = 3.4028234663852886e38;
    else ctrl.high = ctrlNumber(highStr);
    if (ctrl.high < ctrl.low) ctrl.high = ctrl.low;
    if (ctrl.val < ctrl.low) ctrl.val = ctrl.low;
    if (ctrl.val > ctrl.high) ctrl.val = ctrl.high;
    return ctrl;
}

function parseHeaderTokens(tokens, plugin) {
    if (!tokens.length) return;
    const [key] = tokens;
    if (tokens.length === 2 && key === 'nyquist' && (tokens[1] === 'plug-in' || tokens[1] === 'plugin')) {
        plugin.ok = true;
    } else if (key === 'type' && tokens.length >= 2) {
        let tok = tokens[1];
        plugin.isTool = false;
        if (tok === 'tool') {
            plugin.isTool = true;
            plugin.type = 'tool';
            if (tokens.length >= 3) tok = tokens[2];
        }
        if (tok === 'process' || tok === 'generate' || tok === 'analyze') plugin.type = tok;
        if (tokens.length >= 3 && tokens[2] === 'spectral') plugin.spectral = true;
    } else if (key === 'codetype' && tokens.length === 2) {
        if (tokens[1] === 'lisp' || tokens[1] === 'sal') {
            plugin.isSal = tokens[1] === 'sal';
            plugin.foundType = true;
        }
    } else if (key === 'debugflags') {
        for (const flag of tokens.slice(1)) {
            if (flag === 'trace') plugin.trace = true;
            else if (flag === 'notrace') plugin.trace = false;
            else if (flag === 'compiler') plugin.compiler = true;
            else if (flag === 'nocompiler') plugin.compiler = false;
        }
    } else if (key === 'version' && tokens.length >= 2) {
        const v = parseInt(tokens[1], 10);
        if (!(v >= 1 && v <= 4)) {
            plugin.ok = false;
            plugin.error = `Nyquist plug-in version ${tokens[1]} is not supported`;
        } else {
            plugin.version = v;
        }
    } else if (key === 'name' && tokens.length >= 2) {
        plugin.name = unquote(tokens[1]).replace(/\.\.\.$/, '');
    } else if (key === 'action' && tokens.length >= 2) {
        plugin.action = unquote(tokens[1]);
    } else if (key === 'maxlen' && tokens.length >= 2) {
        const v = parseInt(tokens[1], 10);
        if (Number.isFinite(v)) plugin.maxLen = v;
    } else if (key === 'author' && tokens.length >= 2) {
        plugin.author = unquote(tokens[1]);
    } else if (key === 'control' && tokens.length >= 3) {
        const ctrl = parseControl(tokens, plugin);
        if (ctrl) plugin.controls.push(ctrl);
    }
}

export function parseNyquistPlugin(text) {
    const plugin = {
        ok: false, error: '', name: '', action: '', author: '', type: 'process', isTool: false, spectral: false,
        isSal: false, foundType: false, trace: false, compiler: false, version: 1, maxLen: null, controls: [],
        warnings: [], cmd: '',
    };
    const lines = String(text || '').replace(/^﻿/, '').split(/\r\n|\r|\n/);
    const cmd = [];
    for (let i = 0; i < lines.length; i++) {
        let line = lines[i];
        if (line.length > 1 && (line[0] === ';' || line[0] === '$')) {
            const tz = createTokenizer();
            const control = line[0] === '$' || line.startsWith(';control');
            let nLines = 1;
            for (;;) {
                const done = tz.tokenize(line, !control || i === lines.length - 1, nLines === 1 ? 1 : 0, 0);
                if (done) break;
                i++;
                nLines++;
                line = i < lines.length ? lines[i] : '';
            }
            parseHeaderTokens(tz.tokens, plugin);
            for (let n = 0; n < nLines; n++) cmd.push('');
        } else {
            if (!plugin.foundType && line.length > 0) {
                if (line[0] === '(' || (line[0] === '#' && line[1] === '|')) {
                    plugin.isSal = false;
                    plugin.foundType = true;
                } else if (line.toUpperCase().includes('RETURN')) {
                    plugin.isSal = true;
                    plugin.foundType = true;
                }
            }
            cmd.push(line);
        }
    }
    plugin.cmd = cmd.join('\n') + '\n';
    if (!plugin.ok && !plugin.error) plugin.error = 'not a Nyquist plug-in (no ";nyquist plug-in" line)';
    return plugin;
}

export function parseCommandParams(text) {
    const params = new Map();
    const re = /([A-Za-z_][\w\-]*)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|(\S+))/g;
    let m;
    while ((m = re.exec(String(text || '')))) {
        params.set(m[1], m[2] !== undefined ? m[2].replace(/\\(.)/g, '$1') : m[3]);
    }
    return params;
}

export function macroCommandName(plugin, fallback = '') {
    return String(plugin.name || fallback).replace(/\s+/g, '');
}

export function defaultParamString(plugin) {
    const quote = (v) => `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
    return plugin.controls.filter((ctrl) => ctrl.type !== 'text').map((ctrl) => {
        if (ctrl.type === 'choice') {
            const choice = ctrl.choices[Math.trunc(ctrl.val)] || ctrl.choices[0];
            return `${ctrl.var}=${quote(choice ? choice.internal : '')}`;
        }
        if (FLOAT_TYPES.has(ctrl.type) || INT_TYPES.has(ctrl.type)) return `${ctrl.var}=${quote(ctrl.val)}`;
        return `${ctrl.var}=${quote(ctrl.valStr)}`;
    }).join(' ');
}

function readNumber(raw, integer) {
    if (raw === undefined) return null;
    const s = String(raw).trim();
    if (integer ? !/^[+-]?\d+$/.test(s) : !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
    return Number(s);
}

export function resolveControlValues(plugin, params) {
    const values = new Map();
    for (const ctrl of plugin.controls) {
        if (ctrl.type === 'text') continue;
        const raw = params.get(ctrl.var);
        if (FLOAT_TYPES.has(ctrl.type) || INT_TYPES.has(ctrl.type)) {
            const v = readNumber(raw, INT_TYPES.has(ctrl.type));
            values.set(ctrl.var, v !== null && v >= ctrl.low && v <= ctrl.high ? v : ctrl.val);
        } else if (ctrl.type === 'choice') {
            const at = raw === undefined ? -1 : ctrl.choices.findIndex((c) => c.internal === raw);
            values.set(ctrl.var, at >= 0 ? at : Math.trunc(ctrl.val));
        } else {
            values.set(ctrl.var, raw !== undefined ? raw : ctrl.valStr);
        }
    }
    return values;
}

export function audString(x) {
    let s = Number(x).toFixed(6);
    if (s.includes('.')) {
        let pos = s.length - 1;
        while (pos > 1 && s[pos] === '0' && s[pos - 1] !== '.') pos--;
        s = s.slice(0, pos + 1);
    }
    return s;
}

export function escapeLisp(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function lispFloat(x) {
    return `(float ${audString(x)})`;
}

function peakAndRms(channel) {
    let peak = 0;
    let sum = 0;
    for (let i = 0; i < channel.length; i++) {
        const v = channel[i];
        const a = Math.abs(v);
        if (a > peak) peak = a;
        sum += v * v;
    }
    return { peak, rms: channel.length ? Math.sqrt(sum / channel.length) : 0 };
}

export function projectProps(info, now = new Date()) {
    const p = { ...DEFAULT_PROJECT, ...info };
    const out = [];
    out.push(`(putprop '*AUDACITY* (list ${p.version.join(' ')}) 'VERSION)\n`);
    out.push(`(putprop '*AUDACITY* "${escapeLisp(p.language)}" 'LANGUAGE)\n`);
    out.push('(setf *DECIMAL-SEPARATOR* #\\.)\n');
    for (const [key, dir] of [['BASE', '/'], ['DATA', '/'], ['HELP', '/help'], ['TEMP', '/tmp'], ['SYS-TEMP', '/tmp'],
        ['DOCUMENTS', '/'], ['HOME', '/']]) {
        out.push(`(putprop '*SYSTEM-DIR* "${dir}" '${key})\n`);
    }
    out.push('(putprop \'*SYSTEM-DIR* (list "/nyquist" "/plug-ins") \'PLUGIN)\n');
    out.push('(putprop \'*SYSTEM-DIR* (list "/nyquist" "/plug-ins") \'PLUG-IN)\n');
    out.push('(putprop \'*SYSTEM-DIR* "/plug-ins" \'USER-PLUG-IN)\n');
    const start = new Date(now.getFullYear(), 0, 0);
    const doy = Math.floor((now - start) / 86400000);
    out.push(`(setf *SYSTEM-TIME* (list ${now.getFullYear()} ${doy} ${now.getHours()} ${now.getMinutes()} ${now.getSeconds()}))\n`);
    const pad = (n) => String(n).padStart(2, '0');
    const isoDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const isoTime = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    out.push(`(putprop '*SYSTEM-TIME* "${pad(now.getMonth() + 1)}/${pad(now.getDate())}/${String(now.getFullYear()).slice(2)}" 'DATE)\n`);
    out.push(`(putprop '*SYSTEM-TIME* "${isoTime}" 'TIME)\n`);
    out.push(`(putprop '*SYSTEM-TIME* "${isoDate}" 'ISO-DATE)\n`);
    out.push(`(putprop '*SYSTEM-TIME* "${isoTime}" 'ISO-TIME)\n`);
    out.push(`(putprop '*SYSTEM-TIME* ${now.getFullYear()} 'YEAR)\n`);
    out.push(`(putprop '*SYSTEM-TIME* ${now.getDate()} 'DAY)\n`);
    out.push(`(putprop '*SYSTEM-TIME* ${now.getMonth()} 'MONTH)\n`);
    out.push(`(putprop '*SYSTEM-TIME* "${MONTH_NAMES[now.getMonth()]}" 'MONTH-NAME)\n`);
    out.push(`(putprop '*SYSTEM-TIME* "${DAY_NAMES[now.getDay()]}" 'DAY-NAME)\n`);
    out.push('(putprop \'*PROJECT* 1 \'PROJECTS)\n');
    out.push('(putprop \'*PROJECT* "" \'NAME)\n');
    out.push(`(putprop '*PROJECT* ${lispFloat(p.projectRate)} 'RATE)\n`);
    out.push(`(putprop '*PROJECT* ${p.trackCount} 'TRACKS)\n`);
    out.push(`(putprop '*PROJECT* ${p.trackCount} 'WAVETRACKS)\n`);
    out.push('(putprop \'*PROJECT* 0 \'LABELTRACKS)\n');
    out.push('(putprop \'*PROJECT* 0 \'MIDITRACKS)\n');
    out.push('(putprop \'*PROJECT* 0 \'TIMETRACKS)\n');
    out.push('(putprop \'*PROJECT* (float 6.0) \'PREVIEW-DURATION)\n');
    out.push('(setf *PREVIEWP* NIL)\n');
    out.push(`(putprop '*SELECTION* ${lispFloat(p.t0)} 'START)\n`);
    out.push(`(putprop '*SELECTION* ${lispFloat(p.t1)} 'END)\n`);
    out.push(`(putprop '*SELECTION* (list ${p.selectedTrackPositions.join(' ')}) 'TRACKS)\n`);
    out.push(`(putprop '*SELECTION* ${p.selectedChannels} 'CHANNELS)\n`);
    return out.join('');
}

export function trackProps(info, channels) {
    const out = [];
    for (const key of ['LOW-HZ', 'CENTER-HZ', 'HIGH-HZ', 'BANDWIDTH']) out.push(`(putprop '*SELECTION* nil '${key})\n`);
    out.push(`(putprop '*TRACK* ${info.trackIndex} 'INDEX)\n`);
    out.push(`(putprop '*TRACK* "${escapeLisp(info.trackName || DEFAULT_PROJECT.trackName)}" 'NAME)\n`);
    out.push('(putprop \'*TRACK* "wave" \'TYPE)\n');
    out.push('(putprop \'*TRACK* "Waveform" \'VIEW)\n');
    out.push(`(putprop '*TRACK* ${channels.length} 'CHANNELS)\n`);
    out.push('(putprop \'*TRACK* NIL \'SPECTRAL-EDIT-ENABLED)\n');
    out.push(`(putprop '*TRACK* ${lispFloat(info.trackStart || 0)} 'START-TIME)\n`);
    out.push(`(putprop '*TRACK* ${lispFloat(info.trackEnd)} 'END-TIME)\n`);
    out.push('(putprop \'*TRACK* (float 1.0) \'GAIN)\n');
    out.push('(putprop \'*TRACK* (float 0.0) \'PAN)\n');
    out.push(`(putprop '*TRACK* ${lispFloat(info.rate)} 'RATE)\n`);
    out.push('(putprop \'*TRACK* 32.0 \'FORMAT)\n');
    const clip = `(list ${lispFloat(info.trackStart || 0)} ${lispFloat(info.trackEnd)})`;
    out.push(channels.length === 1
        ? `(putprop '*TRACK* (list ${clip} ) 'CLIPS)\n`
        : `(putprop '*TRACK* (vector ${channels.map(() => `(list ${clip} )`).join('')} ) 'CLIPS)\n`);
    const stats = channels.map(peakAndRms);
    const peaks = stats.map((s) => `${lispFloat(s.peak)} `).join('');
    const rmss = stats.map((s) => `${lispFloat(s.rms)} `).join('');
    out.push(channels.length > 1 ? `(putprop '*SELECTION* (vector ${peaks}) 'PEAK)\n` : `(putprop '*SELECTION* ${peaks} 'PEAK)\n`);
    out.push(`(putprop '*SELECTION* ${lispFloat(Math.max(...stats.map((s) => s.peak)))} 'PEAK-LEVEL)\n`);
    out.push(channels.length > 1 ? `(putprop '*SELECTION* (vector ${rmss}) 'RMS)\n` : `(putprop '*SELECTION* ${rmss} 'RMS)\n`);
    return out.join('');
}

export function controlCommands(plugin, values) {
    const out = [];
    for (const ctrl of plugin.controls) {
        if (ctrl.type === 'text') continue;
        const v = values.get(ctrl.var);
        if (FLOAT_TYPES.has(ctrl.type)) out.push(`(setf ${ctrl.var} ${Number(v).toFixed(14)})\n`);
        else if (INT_TYPES.has(ctrl.type) || ctrl.type === 'choice') out.push(`(setf ${ctrl.var} ${Math.trunc(Number(v))})\n`);
        else out.push(`(setf ${ctrl.var} "${escapeLisp(v)}")\n`);
    }
    return out.join('');
}

export function buildCommand(plugin, values, info, channels) {
    let cmd = '(snd-set-latency  0.1)';
    if (plugin.type === 'tool' || plugin.version >= 4) cmd += '(setf S 0.25)\n';
    else cmd += "(setf *TRACK* '*unbound*)\n";
    if (plugin.version >= 4) {
        cmd += projectProps(info, info.now);
        if (plugin.type !== 'tool') cmd += trackProps(info, channels);
    }
    if (plugin.type === 'generate') cmd += '(setf s 0.25)\n';
    cmd += '(setf *tracenable* NIL)\n';
    cmd += controlCommands(plugin, values);
    if (plugin.isSal) {
        cmd += '(setf *sal-call-stack* nil)\n';
        cmd += '(setf aud:result nil)\n';
        cmd += `(sal-compile-audacity "${escapeLisp(plugin.cmd)}\nset aud:result = main()\n" t t nil)\n`;
        cmd += '(prog1 aud:result (setf aud:result nil))\n';
    } else {
        cmd += plugin.cmd;
    }
    return cmd;
}

export function createNyquistRuntime(mod) {
    const nyx = {
        begin: mod.cwrap('nyq_begin', null, []),
        end: mod.cwrap('nyq_end', null, []),
        setInput: mod.cwrap('nyq_set_input', null, ['number', 'number', 'number']),
        setAudioParams: mod.cwrap('nyx_set_audio_params', null, ['number', 'number']),
        setAudioName: mod.cwrap('nyx_set_audio_name', null, ['string']),
        evalExpression: mod.cwrap('nyx_eval_expression', 'number', ['number']),
        numChannels: mod.cwrap('nyx_get_audio_num_channels', 'number', []),
        getAudio: mod.cwrap('nyq_get_audio', 'number', []),
        getInt: mod.cwrap('nyx_get_int', 'number', []),
        getDouble: mod.cwrap('nyx_get_double', 'number', []),
        getString: mod.cwrap('nyx_get_string', 'string', []),
        numLabels: mod.cwrap('nyx_get_num_labels', 'number', []),
        labelTime: mod.cwrap('nyq_label_time', 'number', ['number', 'number']),
        labelText: mod.cwrap('nyq_label_text', 'string', ['number']),
    };

    function evaluate(plugin, values, channels, info, hooks) {
        const rate = info.rate;
        const len = plugin.type === 'generate' || plugin.type === 'tool' ? 0
            : Math.min(channels[0] ? channels[0].length : 0, plugin.maxLen || Infinity);
        let output = '';
        const chunks = [];
        const progress = hooks && typeof hooks.progress === 'function' ? hooks.progress : null;
        const scale = plugin.type === 'process' ? 0.5 : 1;
        let progressIn = 0;
        let progressOut = 0;
        const advance = (side, value) => {
            if (side === 'in' ? value <= progressIn : value <= progressOut) return;
            if (side === 'in') progressIn = value;
            else progressOut = value;
            progress(Math.min(1, progressIn + progressOut));
        };
        mod.nyqGetAudio = (ptr, ch, start, n) => {
            const src = channels[ch];
            const heap = mod.HEAPF32;
            const at = ptr >> 2;
            for (let i = 0; i < n; i++) heap[at + i] = src && start + i < src.length ? src[start + i] : 0;
            if (progress && ch === 0 && len > 0) advance('in', scale * ((start + n) / len));
            return 0;
        };
        mod.nyqPutAudio = (ptr, ch, start, n, totlen) => {
            const at = ptr >> 2;
            (chunks[ch] = chunks[ch] || []).push(mod.HEAPF32.slice(at, at + n));
            if (progress && ch === 0 && totlen > 0) advance('out', scale * ((start + n) / totlen));
            return 0;
        };
        mod.nyqOutput = (c) => {
            output += String.fromCharCode(c);
        };
        mod.nyqShouldStop = hooks && hooks.shouldStop ? hooks.shouldStop : null;
        nyx.begin();
        try {
            if (plugin.type !== 'tool' && plugin.version >= 4) nyx.setAudioName('*TRACK*');
            else if (plugin.type !== 'tool') nyx.setAudioName('S');
            if (plugin.type === 'tool') nyx.setAudioParams(44100, 0);
            else if (plugin.type === 'generate') nyx.setAudioParams(rate, 0);
            else nyx.setInput(channels.length, len, rate);
            const cmd = buildCommand(plugin, values, { ...info, rate }, channels.map((c) => c.subarray(0, len)));
            const ptr = mod.stringToNewUTF8(cmd);
            let rval;
            try {
                rval = RVAL[nyx.evalExpression(ptr)] || 'error';
            } finally {
                mod._free(ptr);
            }
            if (plugin.type === 'tool' && (rval === 'audio' || rval === 'labels')) {
                return { kind: 'error', output, message: `';type tool' effects cannot return ${rval} from Nyquist` };
            }
            if (rval === 'error') return { kind: 'error', output, message: output.trim() || 'Nyquist returned an error' };
            if (rval === 'string') return { kind: 'string', output, message: nyx.getString() };
            if (rval === 'int') return { kind: 'number', output, message: `Nyquist returned the value: ${nyx.getInt()}` };
            if (rval === 'double') return { kind: 'number', output, message: `Nyquist returned the value: ${nyx.getDouble().toFixed(6)}` };
            if (rval === 'list') return { kind: 'list', output, message: 'Nyquist returned a list' };
            if (rval === 'labels') {
                const labels = [];
                for (let i = 0; i < nyx.numLabels(); i++) {
                    labels.push({ start: nyx.labelTime(i, 0), end: nyx.labelTime(i, 1), text: nyx.labelText(i) });
                }
                return { kind: 'labels', output, labels };
            }
            const outChannels = nyx.numChannels();
            if (outChannels > Math.max(1, channels.length)) return { kind: 'error', output, message: 'Nyquist returned too many audio channels' };
            if (outChannels === -1) return { kind: 'error', output, message: 'Nyquist returned one audio channel as an array' };
            if (outChannels === 0) return { kind: 'error', output, message: 'Nyquist returned an empty array' };
            if (!nyx.getAudio()) return { kind: 'error', output, message: output.trim() || 'Nyquist failed while computing the sound' };
            const audio = [];
            for (let ch = 0; ch < outChannels; ch++) {
                const parts = chunks[ch] || [];
                const total = parts.reduce((s, p) => s + p.length, 0);
                if (total <= 0) return { kind: 'error', output, message: 'Nyquist returned nil audio' };
                const joined = new Float32Array(total);
                let at = 0;
                for (const p of parts) {
                    joined.set(p, at);
                    at += p.length;
                }
                audio.push(joined);
            }
            return { kind: 'audio', output, audio, processedLength: len };
        } finally {
            nyx.end();
            mod.nyqGetAudio = mod.nyqPutAudio = mod.nyqOutput = mod.nyqShouldStop = null;
        }
    }

    return {
        run(plugin, paramText, channels, info, hooks) {
            if (!plugin.ok) return { kind: 'error', output: '', message: plugin.error };
            const values = resolveControlValues(plugin, paramText instanceof Map ? paramText : parseCommandParams(paramText));
            return evaluate(plugin, values, channels, info, hooks);
        },
    };
}
