//! Nyquist plug-ins (.ny files in assets/audacity_plugins) run inside Audacity macros through
//! Audacity 2.4.2's own Nyquist interpreter compiled to WebAssembly (assets/js/nyquist.js), in
//! a worker (assets/js/nyquist-worker.js) so the page stays responsive.

use eas_tools_e2e::*;

use crate::common::wait_for_tool;

async fn open(tab: &Tab) -> Result<()> {
    tab.goto("index.html?tool=splicer").await?;
    tab.wait_until("!!window.AudacityMacroEngine", Duration::from_secs(40))
        .await?;
    wait_for_tool(tab, "splicer").await
}

const RUN_JS: &str = r#"
const done = arguments[arguments.length - 1];
const [text, seconds] = arguments;
(async () => {
    const sr = 44100, n = Math.round(sr * seconds), x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = (i < n / 2 ? 0.05 : 0.6) * Math.sin(2 * Math.PI * 440 * i / sr);
    const engine = window.AudacityMacroEngine;
    const logs = [];
    const log = engine.config.log;
    engine.config.log = (...a) => { logs.push(a.join(' ')); };
    try {
        const started = performance.now();
        const r = await engine.applyMacroText(x, sr, text);
        const rms = (a, s, e) => Math.sqrt(a.subarray(s, e).reduce((t, v) => t + v * v, 0) / (e - s));
        let tailSame = true;
        const shift = r.pcm.length - n;
        for (let i = n - sr / 2; i < n; i++) if (r.pcm[i + shift] !== x[i]) tailSame = false;
        return {
            frames: r.pcm.length, n, inQuiet: rms(x, 0, n / 2), outQuiet: rms(r.pcm, 0, n / 2), tailSame,
            ms: performance.now() - started, logs,
        };
    } finally {
        engine.config.log = log;
    }
})().then(done, (e) => done({ error: String(e && e.stack || e) }));
"#;

async fn run(tab: &Tab, text: &str, seconds: f64) -> Result<Value> {
    let result: Value = tab.js_async(RUN_JS, json!([text, seconds])).await?;
    ensure!(result.get("error").is_none(), "{result}");
    Ok(result)
}

fn logs(result: &Value) -> String {
    result["logs"]
        .as_array()
        .map(|l| {
            l.iter()
                .filter_map(|v| v.as_str())
                .collect::<Vec<_>>()
                .join("\n")
        })
        .unwrap_or_default()
}

const SAME_JS: &str = r#"
const done = arguments[arguments.length - 1];
(async () => {
    const sr = 22050, x = new Float32Array(sr);
    for (let i = 0; i < sr; i++) x[i] = (i < sr / 2 ? 0.05 : 0.6) * Math.sin(2 * Math.PI * 440 * i / sr);
    const engine = window.AudacityMacroEngine;
    const text = 'AutomaticGainControl:mix="100" speed="0.5"\n';
    const worker = await engine.applyMacroText(x, sr, text);
    engine.config.nyquistInline = true;
    try {
        const page = await engine.applyMacroText(x, sr, text);
        let diff = 0;
        for (let i = 0; i < sr; i++) diff = Math.max(diff, Math.abs(worker.pcm[i] - page.pcm[i]));
        return { diff, changed: worker.pcm.some((v, i) => v !== x[i]) };
    } finally {
        engine.config.nyquistInline = false;
    }
})().then(done, (e) => done({ error: String(e && e.stack || e) }));
"#;

const MACRO_FILE_JS: &str = r#"
const done = arguments[arguments.length - 1];
(async () => {
    const sr = 48000, x = new Float32Array(sr * 2);
    for (let i = 0; i < x.length; i++) x[i] = 0.3 * Math.sin(2 * Math.PI * 300 * i / sr) * (i % 9600 < 4800 ? 1 : 0.2);
    const engine = window.AudacityMacroEngine;
    const logs = [];
    const log = engine.config.log;
    engine.config.log = (...a) => { logs.push(a.join(' ')); };
    try {
        const r = await engine.applyMacroFile(x, sr, 'XJ - PEP phone line v2b.txt');
        let peak = 0;
        for (const v of r.pcm) peak = Math.max(peak, Math.abs(v));
        return { frames: r.pcm.length, peak, logs };
    } finally {
        engine.config.log = log;
    }
})().then(done, (e) => done({ error: String(e && e.stack || e) }));
"#;

const SPLICER_JS: &str = r#"
const done = arguments[arguments.length - 1];
(async () => {
    const select = document.querySelector('[data-splice-macro-select]');
    const group = select.querySelector('optgroup[data-nyquist]');
    const options = Array.from(group.querySelectorAll('option')).map((o) => [o.value, o.textContent]);
    const sr = 22050, x = new Float32Array(sr * 4);
    for (let i = 0; i < x.length; i++) x[i] = (i < sr * 2 ? 0.05 : 0.6) * Math.sin(2 * Math.PI * 440 * i / sr);
    const agc = options.find(([, name]) => name === 'Automatic Gain Control');
    const wav = await window.EASSplicerFX.renderMacroToWavFromPcm(x, sr, agc[0]);
    const view = new DataView(await wav.arrayBuffer());
    let quietIn = 0, quietOut = 0;
    for (let i = sr / 2; i < sr * 1.5; i++) {
        quietIn += x[i] * x[i];
        const v = view.getInt16(44 + 2 * i, true) / 32768;
        quietOut += v * v;
    }
    const text = await window.AudacityMacroEngine.fetchMacroText(agc[0].slice(4));
    return { options, gain: Math.sqrt(quietOut / quietIn), text };
})().then(done, (e) => done({ error: String(e && e.stack || e) }));
"#;

pub fn cases() -> Vec<Case> {
    vec![
        case(
            "nyquist_effects_are_in_the_splicer_macro_list_and_chain_editor",
            |tab| async move {
                open(&tab).await?;
                tab.wait_until(
                    "!!document.querySelector('[data-splice-macro-select] optgroup[data-nyquist] option')",
                    Duration::from_secs(30),
                )
                .await?;
                let result: Value = tab.js_async(SPLICER_JS, json!([])).await?;
                ensure!(result.get("error").is_none(), "{result}");
                ensure!(
                    result["options"]
                        == json!([
                            [
                                "AUD:Automatic Gain Control (Nyquist).txt",
                                "Automatic Gain Control"
                            ],
                            ["AUD:Speechify Rate (Nyquist).txt", "Speechify Rate"]
                        ]),
                    "{result}"
                );
                ensure!(
                    result["text"]
                        == "AutomaticGainControl:mix=\"100\" speed=\"1.5\" prefilter=\"Music\" floor=\"-60\" gate=\"0\"\n",
                    "{result}"
                );
                ensure!(result["gain"].as_f64().unwrap_or(0.0) > 3.0, "{result}");

                tab.click("[data-splice-chain-editor-btn]").await?;
                tab.wait_until(
                    "!!document.querySelector('.splice-chain-backdrop:not([hidden])')",
                    Duration::from_secs(10),
                )
                .await?;
                tab.replace_text("#splice-chain-search", "speech").await?;
                let listed: Vec<String> = tab
                    .eval("Array.from(document.querySelectorAll('.splice-chain-avail-list li')).map((li) => li.querySelector('.splice-chain-item-name')?.textContent || li.textContent)")
                    .await?;
                ensure!(
                    listed == ["Nyquist effects", "Speechify Rate"],
                    "{listed:?}"
                );
                tab.click(".splice-chain-avail-item button").await?;
                tab.wait_until(
                    "!!document.querySelector('.splice-chain-item-params')",
                    Duration::from_secs(10),
                )
                .await?;
                let params: String = tab
                    .eval("document.querySelector('.splice-chain-item-params').value")
                    .await?;
                ensure!(
                    params == "rate=\"75\" guard=\"Kept at natural length (Speechify)\" source=\"Speechify Tom\" cutoff=\"150\"",
                    "{params}"
                );
                Ok(())
            },
        ),
        case(
            "a_long_nyquist_effect_reports_progress_while_it_runs",
            |tab| async move {
                open(&tab).await?;
                let result: Value = tab
                    .js_async(
                        r#"
const done = arguments[arguments.length - 1];
(async () => {
    const sr = 22050, x = new Float32Array(sr * 6);
    for (let i = 0; i < x.length; i++) x[i] = 0.4 * Math.sin(2 * Math.PI * 300 * i / sr);
    const seen = [];
    await window.AudacityMacroEngine.applyMacroText(x, sr, 'SpeechifyRate:rate="60"', {
        onProgress: (p) => { if (p.cmd !== 'done') seen.push(p.fraction); },
    });
    return { seen };
})().then(done, (e) => done({ error: String(e && e.stack || e) }));
"#,
                        json!([]),
                    )
                    .await?;
                ensure!(result.get("error").is_none(), "{result}");
                let seen: Vec<f64> = serde_json::from_value(result["seen"].clone())?;
                let middle = seen.iter().filter(|f| **f > 0.1 && **f < 0.9).count();
                ensure!(middle >= 3, "{seen:?}");
                ensure!(
                    seen.windows(2).all(|w| w[1] >= w[0]),
                    "progress went backwards: {seen:?}"
                );
                Ok(())
            },
        ),
        case(
            "the_page_fallback_gives_the_same_audio_as_the_worker",
            |tab| async move {
                open(&tab).await?;
                let result: Value = tab.js_async(SAME_JS, json!([])).await?;
                ensure!(result.get("error").is_none(), "{result}");
                ensure!(result["changed"] == true, "{result}");
                ensure!(result["diff"].as_f64() == Some(0.0), "{result}");
                Ok(())
            },
        ),
        case(
            "the_pep_phone_line_macro_runs_its_agc_step",
            |tab| async move {
                open(&tab).await?;
                let result: Value = tab.js_async(MACRO_FILE_JS, json!([])).await?;
                ensure!(result.get("error").is_none(), "{result}");
                let log = logs(&result);
                ensure!(log.contains("[nyquist] agc.ny"), "{log}");
                ensure!(
                    !log.contains("AutomaticGainControl' (built-in/Nyquist not modelled)"),
                    "{log}"
                );
                ensure!(result["frames"].as_i64() == Some(96000), "{result}");
                ensure!(result["peak"].as_f64().unwrap_or(0.0) > 0.01, "{result}");
                Ok(())
            },
        ),
        case(
            "a_nyquist_plugin_in_the_plugin_folder_runs_in_a_macro",
            |tab| async move {
                open(&tab).await?;
                let result = run(
                    &tab,
                    "AutomaticGainControl:floor=\"-60\" gate=\"0\" mix=\"100\" prefilter=\"Music\" speed=\"0.5\"\n",
                    2.0,
                )
                .await?;
                let log = logs(&result);
                ensure!(log.contains("[nyquist] agc.ny"), "{log}");
                ensure!(!log.contains("[skip]"), "{log}");
                ensure!(result["frames"] == result["n"], "{result}");
                let gain = result["outQuiet"].as_f64().unwrap_or(0.0)
                    / result["inQuiet"].as_f64().unwrap_or(1.0);
                ensure!(
                    gain > 5.0,
                    "the quiet half was not raised: x{gain:.2}\n{log}"
                );
                Ok(())
            },
        ),
        case(
            "a_nyquist_effect_replaces_only_the_time_selection",
            |tab| async move {
                open(&tab).await?;
                let result = run(
                    &tab,
                    "SelectTime:End=\"0.5\" RelativeTo=\"ProjectStart\" Start=\"0\"\nSpeechifyRate:rate=\"50\"\n",
                    2.0,
                )
                .await?;
                let log = logs(&result);
                ensure!(log.contains("[nyquist] spfy_rate.ny"), "{log}");
                let frames = result["frames"].as_f64().unwrap_or(0.0);
                let expected = 2.5 * 44100.0;
                ensure!(
                    (frames - expected).abs() < 44100.0 * 0.02,
                    "0.5 s at rate 50 should come out ~1 s long: {frames} frames\n{log}"
                );
                ensure!(
                    result["tailSame"] == true,
                    "audio after the selection changed\n{log}"
                );
                Ok(())
            },
        ),
    ]
}
