import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import NyquistModule from '../assets/js/nyquist.js';
import {
    audString,
    buildCommand,
    controlCommands,
    defaultParamString,
    createNyquistRuntime,
    escapeLisp,
    macroCommandName,
    parseChoices,
    parseCommandParams,
    parseNyquistPlugin,
    projectProps,
    resolveControlValues,
    trackProps,
    unquote,
} from '../assets/js/nyquist-host.js';

const root = path.resolve(import.meta.dirname, '..');
const pluginText = (file) => fs.readFileSync(path.join(root, 'assets/audacity_plugins', file), 'utf8');

const tone = (n, sr, amp = () => 0.5) => {
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = amp(i) * Math.sin(2 * Math.PI * 440 * i / sr);
    return x;
};
const rms = (a, s = 0, e = a.length) => Math.sqrt(a.subarray(s, e).reduce((t, v) => t + v * v, 0) / (e - s));
const info = (n, sr) => ({ rate: sr, projectRate: sr, t0: 0, t1: n / sr, trackIndex: 1, trackEnd: n / sr, now: new Date(2026, 11, 6, 9, 5, 7) });

describe('reading a Nyquist plug-in header the way Audacity 2.4.2 does', () => {
    it('reads the AGC plug-in', () => {
        const p = parseNyquistPlugin(pluginText('agc.ny'));
        expect(p).toMatchObject({ ok: true, name: 'Automatic Gain Control', type: 'process', version: 3, isSal: false });
        expect(p.controls.map((c) => [c.var, c.type, c.val, c.low, c.high])).toEqual([
            ['mix', 'int', 100, 0, 100],
            ['speed', 'float', 1.5, 0.5, 10],
            ['prefilter', 'choice', 0, undefined, undefined],
            ['floor', 'int', -60, -60, -6],
            ['gate', 'float', 0, -30, 0],
        ]);
        expect(p.controls[2].choices.map((c) => c.internal)).toEqual(['Music', 'Voice', 'Telephone']);
        expect(p.cmd.split('\n').length).toBe(pluginText('agc.ny').split(/\r?\n/).length + 1);
    });

    it('reads every header form', () => {
        const p = parseNyquistPlugin([
            '$nyquist plugin',
            ';version 4',
            ';type tool analyze spectral',
            ';codetype sal',
            ';debugflags trace compiler nocompiler',
            ';name (_ "Thing...")',
            ';action "Doing \\"it\\"..."',
            ';author "A\\nB"',
            ';maxlen 1000',
            ';control text "Just text"',
            ';control t "Time" time "" 2 nil nil',
            ';control fi "Float text" float-text "" 3 nil nil',
            ';control ii "Int text" int-text "" 4 nil nil',
            ';control bad "Bad" nonsense "" 1 0 2',
            ';control short "Short" int "" 1',
            ';control s "Text" string "label" "hi"',
            ';control f "File" file "" "" "*.wav" "open"',
            ';control c "Choice" choice (("Lo" (_ "Low")) ("Hi" (_ "High"))) 1',
            ';control clamp "Clamp" int "" 50 0 10',
            ';control inv "Inverted" float "" -5 3 1',
            ';control multi "Multi" choice "One,',
            '   Two" 0',
            'return 1',
        ].join('\n'));
        expect(p).toMatchObject({ ok: true, version: 4, type: 'analyze', isTool: true, spectral: false, isSal: true, trace: true,
            compiler: false, name: 'Thing', action: 'Doing "it"...', author: 'A\nB', maxLen: 1000 });
        const byVar = Object.fromEntries(p.controls.map((c) => [c.var, c]));
        expect(byVar.t).toMatchObject({ low: 0, high: 3.4028234663852886e38, val: 2 });
        expect(byVar.fi).toMatchObject({ low: -3.4028234663852886e38, val: 3 });
        expect(byVar.ii).toMatchObject({ low: -2147483648, high: 2147483647, val: 4 });
        expect(byVar.bad).toBeUndefined();
        expect(byVar.short).toBeUndefined();
        expect(byVar.s).toMatchObject({ valStr: 'hi', label: 'label' });
        expect(byVar.f.type).toBe('file');
        expect(byVar.c.choices).toEqual([{ internal: 'Lo', label: 'Low' }, { internal: 'Hi', label: 'High' }]);
        expect(byVar.clamp.val).toBe(10);
        expect(byVar.inv).toMatchObject({ low: 3, high: 3, val: 3 });
        expect(byVar.multi.choices.map((c) => c.internal)).toEqual(['One', 'Two']);
        expect(p.warnings).toEqual(["bad control type 'nonsense' for bad"]);
    });

    it('rejects files that are not plug-ins or are too new', () => {
        expect(parseNyquistPlugin('(mult s 2)')).toMatchObject({ ok: false, error: expect.stringMatching(/not a Nyquist plug-in/) });
        expect(parseNyquistPlugin(';nyquist plug-in\n;version 5\n')).toMatchObject({ ok: false, error: expect.stringMatching(/version 5/) });
        expect(parseNyquistPlugin(';nyquist plug-in\n#| comment |#\n').isSal).toBe(false);
        expect(parseNyquistPlugin(';nyquist plug-in\n;type process spectral\n').spectral).toBe(true);
        expect(parseNyquistPlugin(';nyquist plug-in\n;codetype lisp\nreturn 1\n').isSal).toBe(false);
    });

    it('splits choices and quoted strings like Audacity', () => {
        expect(parseChoices('"A, B ,C"').map((c) => c.internal)).toEqual(['A', 'B', 'C']);
        expect(parseChoices('("x" "y")').map((c) => c.label)).toEqual(['x', 'y']);
        expect(unquote('(_)')).toBe('');
        expect(unquote('plain')).toBe('plain');
        expect(unquote('(_ "translated")', false)).toBe('(_ "translated")');
    });
});

describe('macro parameters', () => {
    const plugin = parseNyquistPlugin(pluginText('agc.ny'));

    it('names the macro command and writes the default parameters a standalone effect starts with', () => {
        expect(macroCommandName(plugin)).toBe('AutomaticGainControl');
        expect(macroCommandName(parseNyquistPlugin(';nyquist plug-in\n'), 'my file')).toBe('myfile');
        expect(defaultParamString(plugin)).toBe('mix="100" speed="1.5" prefilter="Music" floor="-60" gate="0"');
        const odd = parseNyquistPlugin([
            ';nyquist plug-in',
            ';control text "Note"',
            ';control s "Words" string "" "say \\"hi\\""',
            ';control c "Pick" choice "A,B" 7',
        ].join('\n'));
        expect(defaultParamString(odd)).toBe('s="say \\"hi\\"" c="A"');
        expect([...resolveControlValues(odd, parseCommandParams(defaultParamString(odd)))]).toEqual([['s', 'say "hi"'], ['c', 0]]);
    });

    it('reads quoted and bare values', () => {
        const params = parseCommandParams('floor="-20" gate=0 prefilter="Voice" name="a \\"b\\""');
        expect([...params]).toEqual([['floor', '-20'], ['gate', '0'], ['prefilter', 'Voice'], ['name', 'a "b"']]);
    });

    it('keeps the default for a missing, malformed or out-of-range value, as batch processing does', () => {
        const values = resolveControlValues(plugin, parseCommandParams('mix="25" speed="99" floor="-20.5" prefilter="Telephone" gate="-3"'));
        expect([...values]).toEqual([['mix', 25], ['speed', 1.5], ['prefilter', 2], ['floor', -60], ['gate', -3]]);
        expect(resolveControlValues(plugin, parseCommandParams('prefilter="music"')).get('prefilter')).toBe(0);
    });

    it('writes the control values the way Audacity formats them', () => {
        const values = resolveControlValues(plugin, parseCommandParams('mix="25" gate="-1.25"'));
        expect(controlCommands(plugin, values)).toBe(
            '(setf mix 25)\n(setf speed 1.50000000000000)\n(setf prefilter 0)\n(setf floor -60)\n(setf gate -1.25000000000000)\n');
        const strings = parseNyquistPlugin(';nyquist plug-in\n;control s "S" string "" "a\\"b"\n;control text "Note"\n');
        expect(controlCommands(strings, resolveControlValues(strings, new Map([['s', 'c\\d"e']])))).toBe('(setf s "c\\\\d\\"e")\n');
        expect(controlCommands(strings, resolveControlValues(strings, new Map()))).toBe('(setf s "a\\"b")\n');
    });

    it('formats numbers like Internat::ToString', () => {
        expect(audString(44100)).toBe('44100.0');
        expect(audString(0)).toBe('0.0');
        expect(audString(1.25)).toBe('1.25');
        expect(escapeLisp('a\\"')).toBe('a\\\\\\"');
    });
});

describe('the command sent to Nyquist', () => {
    it('sets up a version 3 effect with S and no properties', () => {
        const p = parseNyquistPlugin(';nyquist plug-in\n;version 3\n;control g "G" float "" 2 0 4\n(mult s g)\n');
        expect(buildCommand(p, resolveControlValues(p, new Map()), info(10, 100), [new Float32Array(10)])).toBe(
            "(snd-set-latency  0.1)(setf *TRACK* '*unbound*)\n(setf *tracenable* NIL)\n(setf g 2.00000000000000)\n\n\n\n(mult s g)\n\n");
    });

    it('gives a version 4 effect the project, selection and track properties', () => {
        const p = parseNyquistPlugin(';nyquist plug-in\n;version 4\n*track*\n');
        const cmd = buildCommand(p, new Map(), { ...info(4, 8000), trackCount: 2, selectedTrackPositions: [1, 2], selectedChannels: 3 },
            [Float32Array.of(0.5, -1, 0, 0), Float32Array.of(0.25, 0, 0, 0)]);
        expect(cmd).toContain("(putprop '*AUDACITY* (list 2 4 2) 'VERSION)");
        expect(cmd).toContain("(setf *SYSTEM-TIME* (list 2026 340 9 5 7))");
        expect(cmd).toContain("(putprop '*SYSTEM-TIME* \"December\" 'MONTH-NAME)");
        expect(cmd).toContain("(putprop '*SYSTEM-TIME* 11 'MONTH)");
        expect(cmd).toContain("(putprop '*PROJECT* (float 8000.0) 'RATE)");
        expect(cmd).toContain("(putprop '*SELECTION* (list 1 2) 'TRACKS)");
        expect(cmd).toContain("(putprop '*TRACK* (vector (list (list (float 0.0) (float 0.0005)) )(list (list (float 0.0) (float 0.0005)) ) ) 'CLIPS)");
        expect(cmd).toContain("(putprop '*SELECTION* (vector (float 1.0) (float 0.25) ) 'PEAK)");
        expect(cmd).toContain("(putprop '*SELECTION* (float 1.0) 'PEAK-LEVEL)");
        expect(cmd).toContain("(putprop '*SELECTION* (vector (float 0.559017) (float 0.125) ) 'RMS)");
        const mono = trackProps({ trackIndex: 1, trackEnd: 1, rate: 100 }, [Float32Array.of(0.5)]);
        expect(mono).toContain("(putprop '*TRACK* (list (list (float 0.0) (float 1.0)) ) 'CLIPS)");
        expect(mono).toContain("(putprop '*SELECTION* (float 0.5)  'PEAK)");
        expect(mono).toContain("(putprop '*TRACK* \"Audio Track\" 'NAME)");
        expect(projectProps({ projectRate: 100, t0: 0, t1: 1 })).toContain("(putprop '*SELECTION* (list 1) 'TRACKS)");
    });

    it('wraps SAL and sets s for generators and tools', () => {
        const sal = parseNyquistPlugin(';nyquist plug-in\n;type generate\n;codetype sal\nreturn 1\n');
        const cmd = buildCommand(sal, new Map(), info(0, 100), []);
        expect(cmd).toContain('(setf s 0.25)\n');
        expect(cmd).toContain('(sal-compile-audacity "\n\n\nreturn 1\n\n\nset aud:result = main()\n" t t nil)');
        const tool = parseNyquistPlugin(';nyquist plug-in\n;version 4\n;type tool\n(print 1)\n');
        expect(buildCommand(tool, new Map(), info(0, 100), [])).not.toContain("'*TRACK*");
    });
});

describe('running plug-ins in the WebAssembly interpreter', () => {
    let rt;
    beforeAll(async () => {
        const mod = await NyquistModule({ preRun: [(m) => { m.ENV.XLISPPATH = '/nyquist'; }], print: () => {}, printErr: () => {} });
        rt = createNyquistRuntime(mod);
    });

    it('runs the AGC plug-in on a quiet-then-loud tone', () => {
        const sr = 16000;
        const x = tone(sr * 2, sr, (i) => (i < sr ? 0.05 : 0.6));
        const res = rt.run(parseNyquistPlugin(pluginText('agc.ny')), 'mix="100" speed="0.5" prefilter="Music" floor="-60" gate="0"', [x], info(x.length, sr));
        expect(res.kind).toBe('audio');
        expect(res.audio[0].length).toBe(x.length);
        expect(rms(res.audio[0], 4000, 12000)).toBeGreaterThan(5 * rms(x, 4000, 12000));
    });

    it('runs the Speechify rate plug-in and changes the length', () => {
        const sr = 8000;
        const x = tone(sr * 2, sr);
        const res = rt.run(parseNyquistPlugin(pluginText('spfy_rate.ny')), 'rate="50"', [x], info(x.length, sr));
        expect(res.kind).toBe('audio');
        expect(Math.abs(res.audio[0].length - 2 * x.length)).toBeLessThan(sr * 0.02);
    });

    it('processes stereo as one effect and fills both channels from a mono result', () => {
        const sr = 8000;
        const l = tone(800, sr);
        const r = tone(800, sr, () => 0.25);
        const swap = parseNyquistPlugin(';nyquist plug-in\n;version 4\n(vector (aref *track* 1) (aref *track* 0))\n');
        const res = rt.run(swap, '', [l, r], info(800, sr));
        expect(res.audio.map((a) => a[100])).toEqual([r[100], l[100]]);
        const mono = rt.run(parseNyquistPlugin(';nyquist plug-in\n;version 3\n(mult 0.5 (aref s 0))\n'), '', [l, r], info(800, sr));
        expect(mono.audio).toHaveLength(1);
        expect(mono.audio[0][100]).toBeCloseTo(l[100] * 0.5, 6);
    });

    it('reads properties and returns strings, numbers, labels and lists', () => {
        const sr = 8000;
        const x = tone(400, sr);
        const run = (code, params = '') => rt.run(parseNyquistPlugin(`;nyquist plug-in\n;version 4\n${code}\n`), params, [x], info(400, sr));
        expect(run('(format nil "~a ~a ~a" len (get \'*track* \'index) (_ "Hello"))')).toMatchObject({ kind: 'string', message: '400 1 Hello' });
        expect(run('(ngettext "one" "many" 2)').message).toBe('many');
        expect(run('(_c "x" "ctx")').message).toBe('x');
        expect(run('(car (aud-do "Select:"))').message).toBe('AUD-DO is not available outside Audacity');
        expect(run('42')).toMatchObject({ kind: 'number', message: 'Nyquist returned the value: 42' });
        expect(run('1.5')).toMatchObject({ kind: 'number', message: 'Nyquist returned the value: 1.500000' });
        expect(run("(list (list 0.1 0.2 \"A\") (list 0.3 \"B\"))")).toMatchObject({ kind: 'labels',
            labels: [{ start: expect.closeTo(0.1, 6), end: expect.closeTo(0.2, 6), text: 'A' }, { start: expect.closeTo(0.3, 6), end: expect.closeTo(0.3, 6), text: 'B' }] });
        expect(run("(list 1 'a)").kind).toBe('list');
        expect(run('(print "out") (s-rest 0)')).toMatchObject({ kind: 'error', message: 'Nyquist returned nil audio' });
        expect(run('(vector)')).toMatchObject({ kind: 'error' });
    });

    it('reports errors, generators, tools and plug-ins it cannot read', () => {
        const sr = 8000;
        const x = tone(400, sr);
        const broken = rt.run(parseNyquistPlugin(';nyquist plug-in\n(car 1 2 3\n'), '', [x], info(400, sr));
        expect(broken.kind).toBe('error');
        expect(rt.run(parseNyquistPlugin('(mult s 2)'), '', [x], info(400, sr))).toMatchObject({ kind: 'error', message: expect.stringMatching(/not a Nyquist plug-in/) });
        const gen = rt.run(parseNyquistPlugin(';nyquist plug-in\n;type generate\n(osc 60 0.01)\n'), '', [], info(0, sr));
        expect(gen.kind).toBe('audio');
        expect(gen.audio[0].length).toBe(80);
        expect(rt.run(parseNyquistPlugin(';nyquist plug-in\n;type tool\n(osc 60 0.01)\n'), '', [], info(0, sr))).toMatchObject({ kind: 'error', message: expect.stringMatching(/tool/) });
        const sal = rt.run(parseNyquistPlugin(';nyquist plug-in\n;codetype sal\nreturn 7\n'), '', [x], info(400, sr));
        expect(sal).toMatchObject({ kind: 'number', message: 'Nyquist returned the value: 7' });
        const tooMany = rt.run(parseNyquistPlugin(';nyquist plug-in\n;version 4\n(vector *track* *track*)\n'), '', [x], info(400, sr));
        expect(tooMany).toMatchObject({ kind: 'error', message: 'Nyquist returned too many audio channels' });
        const capped = rt.run(parseNyquistPlugin(';nyquist plug-in\n;maxlen 100\n(format nil "~a" len)\n'), new Map(), [x], info(400, sr));
        expect(capped.message).toBe('100');
    });

    it('reports progress like Audacity: reading input is the first half, writing output the second', () => {
        const sr = 8000;
        const x = tone(sr * 4, sr);
        const seen = [];
        const res = rt.run(parseNyquistPlugin(';nyquist plug-in\n(mult s 2)\n'), '', [x], info(x.length, sr), { progress: (f) => seen.push(f) });
        expect(res.kind).toBe('audio');
        expect(seen.length).toBeGreaterThan(10);
        expect(seen.every((f, i) => i === 0 || f > seen[i - 1])).toBe(true);
        expect(seen[0]).toBeLessThan(0.1);
        expect(seen.some((f) => f > 0.25 && f < 0.75)).toBe(true);
        expect(seen[seen.length - 1]).toBeCloseTo(1, 6);

        const twice = [];
        rt.run(parseNyquistPlugin(';nyquist plug-in\n(mult s 2)\n'), '', [x, x], info(x.length, sr), { progress: (f) => twice.push(f) });
        expect(twice.length).toBe(seen.length);

        const generated = [];
        const gen = rt.run(parseNyquistPlugin(';nyquist plug-in\n;type generate\n(osc 60 1)\n'), '', [], info(0, sr), { progress: (f) => generated.push(f) });
        expect(gen.kind).toBe('audio');
        expect(generated.length).toBeGreaterThan(1);
        expect(Math.max(...generated)).toBeLessThanOrEqual(1);
    });

    it('stops when asked', () => {
        const sr = 8000;
        const x = tone(sr * 4, sr);
        const res = rt.run(parseNyquistPlugin(pluginText('spfy_rate.ny')), 'rate="50"', [x], info(x.length, sr), { shouldStop: () => true });
        expect(res.kind).toBe('error');
        const after = rt.run(parseNyquistPlugin(';nyquist plug-in\n(mult s 2)\n'), '', [x.subarray(0, 100)], info(100, sr));
        expect(after.audio[0][50]).toBeCloseTo(x[50] * 2, 6);
    });
});
