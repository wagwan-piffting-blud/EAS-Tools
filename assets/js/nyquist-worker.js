import NyquistModule from './nyquist.js';
import { createNyquistRuntime, parseNyquistPlugin } from './nyquist-host.js';

let runtimePromise = null;
const plugins = new Map();

function runtime() {
    if (!runtimePromise) {
        runtimePromise = NyquistModule({
            preRun: [(m) => { m.ENV.XLISPPATH = '/nyquist'; }],
            print: () => {},
            printErr: () => {},
        }).then(createNyquistRuntime);
        runtimePromise.catch(() => { runtimePromise = null; });
    }
    return runtimePromise;
}

self.onmessage = async (event) => {
    const { id, file, text, params, channels, info } = event.data;
    try {
        const rt = await runtime();
        if (!plugins.has(file) || plugins.get(file).text !== text) plugins.set(file, { text, plugin: parseNyquistPlugin(text) });
        let lastAt = 0;
        const progress = (fraction) => {
            const now = performance.now();
            if (now - lastAt < 50 && fraction < 1) return;
            lastAt = now;
            self.postMessage({ id, progress: fraction });
        };
        const res = rt.run(plugins.get(file).plugin, params, channels, info, { progress });
        self.postMessage({ id, res }, res.audio ? res.audio.map((a) => a.buffer) : []);
    } catch (err) {
        runtimePromise = null;
        self.postMessage({ id, error: (err && err.message) || String(err) });
    }
};
