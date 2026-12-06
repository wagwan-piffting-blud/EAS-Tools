export function parseParams(text) {
    const out = new Map();
    const re = /([^\s="]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|(\S+))/g;
    let m;
    while ((m = re.exec(String(text || ''))) !== null) {
        out.set(m[1], m[2] !== undefined ? m[2].replace(/\\(.)/g, '$1') : m[3]);
    }
    return out;
}

export function quoteValue(value) {
    return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function formatNumber(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '0';
    return String(Number(n.toPrecision(12)));
}

function clampNumber(raw, ctrl, integer) {
    const s = String(raw ?? '').trim();
    if (!s) return null;
    const n = Number(s);
    if (!Number.isFinite(n)) return null;
    if (integer && !Number.isInteger(n)) return null;
    if (n < ctrl.min || n > ctrl.max) return null;
    return n;
}

export function readControlValue(ctrl, raw) {
    if (ctrl.kind === 'number') {
        const n = clampNumber(raw, ctrl, ctrl.integer === true);
        return n === null ? ctrl.value : n;
    }
    if (ctrl.kind === 'choice') {
        return raw !== undefined && ctrl.choices.some((c) => c.value === raw) ? raw : ctrl.value;
    }
    return raw !== undefined ? String(raw) : ctrl.value;
}

export function fitControlValue(ctrl, raw, previous) {
    const s = String(raw ?? '').trim();
    const n = s ? Number(s) : NaN;
    if (!Number.isFinite(n)) {
        return { value: previous, note: `${ctrl.label} needs a number, so it stayed at ${formatNumber(previous)}.` };
    }
    let value = n;
    const notes = [];
    if (ctrl.integer && !Number.isInteger(value)) {
        value = Math.round(value);
        notes.push('takes whole numbers');
    }
    if (value < ctrl.min || value > ctrl.max) {
        value = Math.min(ctrl.max, Math.max(ctrl.min, value));
        notes.push(`goes from ${formatNumber(ctrl.min)} to ${formatNumber(ctrl.max)}`);
    }
    if (!notes.length) return { value, note: '' };
    return { value, note: `${ctrl.label} ${notes.join(' and ')}, so ${formatNumber(n)} was changed to ${formatNumber(value)}.` };
}

export function controlValues(controls, paramsText) {
    const parsed = parseParams(paramsText);
    const values = new Map();
    for (const ctrl of controls) {
        if (ctrl.kind === 'note') continue;
        values.set(ctrl.key, readControlValue(ctrl, parsed.get(ctrl.key)));
    }
    return values;
}

export function defaultValues(controls) {
    return controlValues(controls, '');
}

export function paramsFromValues(controls, values, sortKeys = false) {
    const pairs = [];
    for (const ctrl of controls) {
        if (ctrl.kind === 'note') continue;
        const v = values.has(ctrl.key) ? values.get(ctrl.key) : ctrl.value;
        pairs.push([ctrl.key, ctrl.kind === 'number' ? formatNumber(v) : String(v)]);
    }
    if (sortKeys) {
        pairs.sort((a, b) => {
            const x = a[0].toLowerCase(), y = b[0].toLowerCase();
            return x < y ? -1 : x > y ? 1 : 0;
        });
    }
    return pairs.map(([k, v]) => `${k}=${quoteValue(v)}`).join(' ');
}

export function sliderStep(ctrl) {
    if (ctrl.integer) return 1;
    const span = ctrl.max - ctrl.min;
    return span > 0 ? Number((span / 1000).toPrecision(3)) : 0.001;
}

export function hasSlider(ctrl) {
    return ctrl.kind === 'number' && Number.isFinite(ctrl.min) && Number.isFinite(ctrl.max)
        && ctrl.max > ctrl.min && ctrl.max - ctrl.min <= 1e6;
}
