//! The Splicer's effect lists come from the macro engine instead of a hand-typed copy: the
//! built-in effects from `listBuiltinEffects()`, and every VST/LADSPA DLL in the plugin
//! manifest from `listPluginEffects()`, in both the Macro dropdown and the chain editor. Adding
//! a VST in the chain editor reads its own parameter names and defaults from the DLL.

use eas_tools_e2e::*;

use crate::common::{temp_file, wait_for_tool};
use crate::splicer_chain_level::{
    export_samples, open_with_chain, tone_wav, wait_for_macro_waveform,
};

async fn open(tab: &Tab) -> Result<()> {
    tab.goto("index.html?tool=splicer").await?;
    tab.wait_until("!!window.AudacityMacroEngine", Duration::from_secs(40))
        .await?;
    wait_for_tool(tab, "splicer").await?;
    tab.wait_until(
        "!!document.querySelector('[data-splice-macro-select] optgroup[data-plugins] option') && !!document.querySelector('[data-splice-macro-select] optgroup[data-nyquist] option')",
        Duration::from_secs(30),
    )
    .await
}

const DROPDOWN_JS: &str = r#"
const done = arguments[arguments.length - 1];
(async () => {
    const select = document.querySelector('[data-splice-macro-select]');
    const groups = Array.from(select.querySelectorAll('optgroup')).map((g) => g.label);
    const options = Array.from(select.querySelectorAll('optgroup[data-plugins] option')).map((o) => [o.value, o.textContent]);
    const manifest = await (await fetch('assets/audacity_plugins/manifest.json')).json();
    const dlls = new Set(manifest.filter((e) => e.kind === 'vst' || e.kind === 'ladspa').map((e) => e.file));
    const sr = 22050, x = new Float32Array(sr);
    for (let i = 0; i < x.length; i++) x[i] = 0.5 * Math.sin(2 * Math.PI * 440 * i / sr);
    const tape = options.find(([, name]) => name === 'Tape');
    const wav = await window.EASSplicerFX.renderMacroToWavFromPcm(x, sr, tape[0]);
    const view = new DataView(await wav.arrayBuffer());
    let diff = 0;
    for (let i = 0; i < sr; i++) diff = Math.max(diff, Math.abs(view.getInt16(44 + 2 * i, true) / 32768 - x[i]));
    const text = await window.AudacityMacroEngine.fetchMacroText(tape[0].slice(4));
    return { groups, options, dlls: dlls.size, diff, text };
})().then(done, (e) => done({ error: String(e && e.stack || e) }));
"#;

const SELECT_JS: &str = r#"
const select = document.querySelector('[data-splice-macro-select]');
select.value = arguments[0];
select.dispatchEvent(new Event('change', { bubbles: true }));
return select.value;
"#;

const SETTINGS_JS: &str = r#"
const box = document.querySelector('[data-splice-effect-settings]');
const body = box.querySelector('[data-splice-effect-settings-body]');
const rows = [];
for (const label of body.querySelectorAll('label')) {
    const field = document.getElementById(label.htmlFor);
    const shown = field && field.nextElementSibling && field.nextElementSibling.classList.contains('splice-effect-value')
        ? field.nextElementSibling.textContent : null;
    rows.push({ label: label.textContent, tag: field.tagName.toLowerCase(), type: field.type || '', value: field.value, shown });
}
return {
    hidden: box.hidden,
    title: box.querySelector('legend').textContent,
    rows,
    sliders: body.querySelectorAll('input[type=range]').length,
    reset: box.querySelector('[data-splice-effect-reset]').disabled,
};
"#;

const SET_FIELD_JS: &str = r#"
const body = document.querySelector('[data-splice-effect-settings-body]');
const label = Array.from(body.querySelectorAll('label')).find((l) => l.textContent === arguments[0]);
const field = document.getElementById(label.htmlFor);
field.value = arguments[1];
field.dispatchEvent(new Event('input', { bubbles: true }));
field.dispatchEvent(new Event('change', { bubbles: true }));
return field.value;
"#;

async fn settings(tab: &Tab) -> Result<Value> {
    tab.js(SETTINGS_JS, json!([])).await
}

async fn macro_text(tab: &Tab, file: &str) -> Result<String> {
    tab.js_async(
        "const done = arguments[arguments.length - 1]; window.AudacityMacroEngine.fetchMacroText(arguments[0]).then(done, (e) => done(String(e)));",
        json!([file]),
    )
    .await
}

const LISTED_JS: &str = "Array.from(document.querySelectorAll('.splice-chain-avail-list li')).map((li) => li.querySelector('.splice-chain-item-name')?.textContent || li.textContent)";

async fn open_chain_editor(tab: &Tab) -> Result<()> {
    tab.click("[data-splice-chain-editor-btn]").await?;
    tab.wait_until(
        "!!document.querySelector('.splice-chain-backdrop:not([hidden])')",
        Duration::from_secs(10),
    )
    .await
}

pub fn cases() -> Vec<Case> {
    vec![
        case(
            "every_vst_and_ladspa_plugin_is_in_the_macro_dropdown",
            |tab| async move {
                open(&tab).await?;
                let result: Value = tab.js_async(DROPDOWN_JS, json!([])).await?;
                ensure!(result.get("error").is_none(), "{result}");
                let groups: Vec<String> = serde_json::from_value(result["groups"].clone())?;
                let aud = groups.iter().position(|g| g == "Audacity VST macros");
                let nyq = groups.iter().position(|g| g == "Nyquist effects");
                let vst = groups.iter().position(|g| g == "VST plugins");
                ensure!(
                    aud.is_some() && nyq == aud.map(|i| i + 1) && vst == aud.map(|i| i + 2),
                    "{groups:?}"
                );
                let options = result["options"].as_array().cloned().unwrap_or_default();
                ensure!(
                    Some(options.len() as u64) == result["dlls"].as_u64(),
                    "{} options for {} DLLs",
                    options.len(),
                    result["dlls"]
                );
                for want in [
                    json!(["AUD:AllPassPhase (VST).txt", "AllPassPhase"]),
                    json!(["AUD:Distortion32 (VST).txt", "Distortion32"]),
                    json!(["AUD:sc4 (LADSPA).txt", "sc4 (LADSPA)"]),
                ] {
                    ensure!(options.contains(&want), "missing {want}");
                }
                ensure!(result["text"] == "Tape:\n", "{result}");
                ensure!(
                    result["diff"].as_f64().unwrap_or(0.0) > 0.01,
                    "Tape left the audio unchanged: {}",
                    result["diff"]
                );
                Ok(())
            },
        ),
        case(
            "the_chain_editor_fills_in_a_vst_s_own_default_settings",
            |tab| async move {
                open(&tab).await?;
                open_chain_editor(&tab).await?;
                tab.replace_text("#splice-chain-search", "allpass").await?;
                let listed: Vec<String> = tab.eval(LISTED_JS).await?;
                ensure!(listed == ["VST plugins", "AllPassPhase"], "{listed:?}");
                tab.click(".splice-chain-avail-item button").await?;
                tab.wait_until(
                    "!!document.querySelector('.splice-chain-item-params')?.value",
                    Duration::from_secs(30),
                )
                .await?;
                let params: String = tab
                    .eval("document.querySelector('.splice-chain-item-params').value")
                    .await?;
                ensure!(
                    params == "Frequency=\"0.51310003\" Intensity=\"0.5\" Mix=\"1\" Q=\"0.5\"",
                    "{params}"
                );
                Ok(())
            },
        ),
        case(
            "picking_a_vst_shows_its_settings_and_they_feed_the_macro",
            |tab| async move {
                open(&tab).await?;
                let hidden: bool = tab
                    .eval("document.querySelector('[data-splice-effect-settings]').hidden")
                    .await?;
                ensure!(hidden, "settings box shown for a plain macro");
                let _: String = tab
                    .js(SELECT_JS, json!(["AUD:AllPassPhase (VST).txt"]))
                    .await?;
                tab.wait_until(
                    "document.querySelectorAll('[data-splice-effect-settings]:not([hidden]) input[type=number]').length === 4",
                    Duration::from_secs(30),
                )
                .await?;
                let before = settings(&tab).await?;
                ensure!(
                    before["title"] == "AllPassPhase settings"
                        && before["sliders"] == 4
                        && before["reset"] == true,
                    "{before}"
                );
                let first = &before["rows"][0];
                ensure!(
                    first["label"] == "Frequency"
                        && first["value"] == "0.51310003"
                        && first["shown"] == "700",
                    "{before}"
                );
                let labels: Vec<&str> = before["rows"]
                    .as_array()
                    .map(|rows| rows.iter().filter_map(|r| r["label"].as_str()).collect())
                    .unwrap_or_default();
                ensure!(labels == ["Frequency", "Q", "Intensity", "Mix"], "{before}");

                let _: String = tab.js(SET_FIELD_JS, json!(["Frequency", "0.9"])).await?;
                tab.wait_until(
                    "document.querySelector('[data-splice-effect-settings-body] .splice-effect-value')?.textContent === '10046'",
                    Duration::from_secs(10),
                )
                .await?;
                let text = macro_text(&tab, "AllPassPhase (VST).txt").await?;
                ensure!(
                    text
                        == "AllPassPhase:Frequency=\"0.9\" Intensity=\"0.5\" Mix=\"1\" Q=\"0.5\"\n",
                    "{text}"
                );
                let after = settings(&tab).await?;
                ensure!(after["reset"] == false, "{after}");

                let _: String = tab.js(SELECT_JS, json!(["AUD:Tape (VST).txt"])).await?;
                tab.wait_until(
                    "document.querySelector('[data-splice-effect-settings] legend').textContent === 'Tape settings' && document.querySelectorAll('[data-splice-effect-settings-body] input[type=number]').length === 2",
                    Duration::from_secs(30),
                )
                .await?;
                let _: String = tab
                    .js(SELECT_JS, json!(["AUD:AllPassPhase (VST).txt"]))
                    .await?;
                tab.wait_until(
                    "document.querySelector('[data-splice-effect-settings] legend').textContent === 'AllPassPhase settings' && document.querySelectorAll('[data-splice-effect-settings-body] input[type=number]').length === 4",
                    Duration::from_secs(30),
                )
                .await?;
                let back = settings(&tab).await?;
                ensure!(back["rows"][0]["value"] == "0.9", "{back}");

                tab.click("[data-splice-effect-reset]").await?;
                tab.wait_until(
                    "document.querySelector('[data-splice-effect-reset]').disabled && document.querySelector('[data-splice-effect-settings-body] input[type=number]')?.value === '0.51310003'",
                    Duration::from_secs(30),
                )
                .await?;
                let text = macro_text(&tab, "AllPassPhase (VST).txt").await?;
                ensure!(text == "AllPassPhase:\n", "{text}");

                let _: String = tab.js(SELECT_JS, json!(["FLAT"])).await?;
                let hidden: bool = tab
                    .eval("document.querySelector('[data-splice-effect-settings]').hidden")
                    .await?;
                ensure!(hidden, "settings box still shown for a plain macro");
                Ok(())
            },
        ),
        case("a_nyquist_effect_gets_typed_controls", |tab| async move {
            open(&tab).await?;
            let _: String = tab
                .js(
                    SELECT_JS,
                    json!(["AUD:Automatic Gain Control (Nyquist).txt"]),
                )
                .await?;
            tab.wait_until(
                    "!!document.querySelector('[data-splice-effect-settings]:not([hidden]) [data-splice-effect-settings-body] select')",
                    Duration::from_secs(30),
                )
                .await?;
            let shown = settings(&tab).await?;
            let rows = shown["rows"].as_array().cloned().unwrap_or_default();
            let prefilter = rows.iter().find(|r| r["tag"] == "select");
            ensure!(prefilter.is_some_and(|r| r["value"] == "Music"), "{shown}");
            let mix = rows
                .iter()
                .find(|r| r["type"] == "number" && r["value"] == "100");
            ensure!(mix.is_some(), "{shown}");
            let mix_label = mix
                .and_then(|r| r["label"].as_str())
                .unwrap_or_default()
                .to_string();
            let prefilter_label = prefilter
                .and_then(|r| r["label"].as_str())
                .unwrap_or_default()
                .to_string();
            let _: String = tab.js(SET_FIELD_JS, json!([mix_label, "25"])).await?;
            let _: String = tab
                .js(SET_FIELD_JS, json!([prefilter_label, "Voice"]))
                .await?;
            let text = macro_text(&tab, "Automatic Gain Control (Nyquist).txt").await?;
            ensure!(
                    text == "AutomaticGainControl:mix=\"25\" speed=\"1.5\" prefilter=\"Voice\" floor=\"-60\" gate=\"0\"\n",
                    "{text}"
                );
            Ok(())
        }),
        case(
            "an_out_of_range_setting_moves_to_the_limit_and_says_so",
            |tab| async move {
                open(&tab).await?;
                let _: String = tab
                    .js(SELECT_JS, json!(["AUD:Speechify Rate (Nyquist).txt"]))
                    .await?;
                tab.wait_until(
                    "!!document.querySelector('[data-splice-effect-settings]:not([hidden]) [data-splice-effect-settings-body] select')",
                    Duration::from_secs(30),
                )
                .await?;
                let value: String = tab.js(SET_FIELD_JS, json!(["Speaking rate", "30"])).await?;
                ensure!(value == "33", "{value}");
                let note: String = tab
                    .eval("document.querySelector('[data-splice-effect-settings-status]').textContent")
                    .await?;
                ensure!(
                    note == "Speaking rate goes from 33 to 300, so 30 was changed to 33.",
                    "{note}"
                );
                let text = macro_text(&tab, "Speechify Rate (Nyquist).txt").await?;
                ensure!(text.starts_with("SpeechifyRate:rate=\"33\" "), "{text}");
                let _: String = tab.js(SET_FIELD_JS, json!(["Speaking rate", "90"])).await?;
                let note: String = tab
                    .eval("document.querySelector('[data-splice-effect-settings-status]').textContent")
                    .await?;
                ensure!(note.is_empty(), "{note}");
                Ok(())
            },
        ),
        case(
            "changing_a_setting_re_renders_the_preview_and_export",
            |tab| async move {
                let (wav, _) = tone_wav();
                open_with_chain(&tab, json!([])).await?;
                tab.set_files("#spliceFile", &[temp_file("tone.wav", &wav)?])
                    .await?;
                tab.wait_until(
                    "!document.querySelector('[data-splice-export-macro]').disabled && !!document.querySelector('[data-splice-macro-select] optgroup[data-nyquist] option')",
                    Duration::from_secs(40),
                )
                .await?;
                let _: String = tab
                    .js(SELECT_JS, json!(["AUD:Speechify Rate (Nyquist).txt"]))
                    .await?;
                tab.wait_until(
                    "!!document.querySelector('[data-splice-effect-settings]:not([hidden]) [data-splice-effect-settings-body] select')",
                    Duration::from_secs(30),
                )
                .await?;
                let _: String = tab.js(SET_FIELD_JS, json!(["Speaking rate", "50"])).await?;
                wait_for_macro_waveform(&tab).await?;
                let slow = export_samples(&tab).await?.len();
                let _: String = tab
                    .js(SET_FIELD_JS, json!(["Speaking rate", "100"]))
                    .await?;
                wait_for_macro_waveform(&tab).await?;
                let normal = export_samples(&tab).await?.len();
                ensure!(
                    (normal as f64) < slow as f64 * 0.7,
                    "export kept the old setting: {slow} samples at 50%, {normal} at 100%"
                );
                Ok(())
            },
        ),
        case("a_ladspa_plugin_gets_a_parameters_box", |tab| async move {
            open(&tab).await?;
            let _: String = tab.js(SELECT_JS, json!(["AUD:sc4 (LADSPA).txt"])).await?;
            tab.wait_until(
                    "!!document.querySelector('[data-splice-effect-settings]:not([hidden]) [data-splice-effect-settings-body] input[type=text]')",
                    Duration::from_secs(30),
                )
                .await?;
            let _: String = tab
                .js(SET_FIELD_JS, json!(["Parameters", "ratio=\"4\""]))
                .await?;
            let text = macro_text(&tab, "sc4 (LADSPA).txt").await?;
            ensure!(text == "sc4:ratio=\"4\"\n", "{text}");
            Ok(())
        }),
        case(
            "effect_settings_are_saved_with_the_project",
            |tab| async move {
                open(&tab).await?;
                let _: String = tab
                    .js(SELECT_JS, json!(["AUD:AllPassPhase (VST).txt"]))
                    .await?;
                tab.wait_until(
                "document.querySelectorAll('[data-splice-effect-settings-body] input[type=number]').length === 4",
                Duration::from_secs(30),
            )
            .await?;
                tab.exec(
                    "document.querySelector('[data-splice-persist]').textContent = ''",
                    json!([]),
                )
                .await?;
                let _: String = tab.js(SET_FIELD_JS, json!(["Mix", "0.25"])).await?;
                tab.wait_until(
                "/Saved locally/.test(document.querySelector('[data-splice-persist]').textContent)",
                Duration::from_secs(20),
            )
            .await?;
                open(&tab).await?;
                tab.wait_until(
                "document.querySelector('[data-splice-macro-select]').value === 'AUD:AllPassPhase (VST).txt' && document.querySelectorAll('[data-splice-effect-settings-body] input[type=number]').length === 4",
                Duration::from_secs(30),
            )
            .await?;
                let shown = settings(&tab).await?;
                ensure!(
                    shown["rows"][3]["label"] == "Mix" && shown["rows"][3]["value"] == "0.25",
                    "{shown}"
                );
                let text = macro_text(&tab, "AllPassPhase (VST).txt").await?;
                ensure!(
                text == "AllPassPhase:Frequency=\"0.51310003\" Intensity=\"0.5\" Mix=\"0.25\" Q=\"0.5\"\n",
                "{text}"
            );
                Ok(())
            },
        ),
        case(
            "the_chain_editor_lists_the_engine_s_built_in_effects",
            |tab| async move {
                open(&tab).await?;
                open_chain_editor(&tab).await?;
                let result: Value = tab
                    .eval(
                        "(() => {
                            const want = window.AudacityMacroEngine.listBuiltinEffects().map((fx) => fx.name);
                            const items = Array.from(document.querySelectorAll('.splice-chain-avail-list li'));
                            const at = items.findIndex((li) => li.classList.contains('splice-chain-group') && li.textContent === 'Audacity built-in effects');
                            const got = [];
                            for (let i = at + 1; i < items.length && !items[i].classList.contains('splice-chain-group'); i++) {
                                got.push(items[i].querySelector('.splice-chain-item-name').textContent);
                            }
                            return { want, got };
                        })()",
                    )
                    .await?;
                ensure!(
                    result["want"].as_array().map_or(0, |a| a.len()) >= 30,
                    "{result}"
                );
                ensure!(result["want"] == result["got"], "{result}");
                tab.replace_text("#splice-chain-search", "amplify").await?;
                tab.click(".splice-chain-avail-item button").await?;
                tab.wait_until(
                    "!!document.querySelector('.splice-chain-item-params')",
                    Duration::from_secs(10),
                )
                .await?;
                let params: String = tab
                    .eval("document.querySelector('.splice-chain-item-params').value")
                    .await?;
                ensure!(params == "Ratio=\"0.70794578\"", "{params}");
                Ok(())
            },
        ),
    ]
}
