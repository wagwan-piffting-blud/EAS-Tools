//! The TTS voice pickers: voices grouped into WASM / Local and Web, then by engine, in a
//! searchable list; Speechify's 16 kHz and CRS mode as checkboxes over one entry per voice;
//! and the apps still getting every voice with the label they read the engine tag from.

use eas_tools_e2e::*;

use crate::common::{open_tool, open_tool_tracking_errors, set_checkbox, set_field};

const STUB_VOICES_JS: &str = r#"
const realFetch = window.fetch.bind(window);
window.fetch = (input, opts) => {
    const url = String((input && input.url) || input);
    if (url.includes('voicelist=true')) {
        const body = { voices: {
            paul: '[VT] Current NWS Paul',
            'RealSpeak Tom': '[BAL] RealSpeak Tom',
            'Loquendo Dave': '[LTTS] Loquendo Dave',
            james: '[VT] James',
            'Odd Voice': '[NEWTAG] Odd Voice',
        } };
        return Promise.resolve(new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }));
    }
    return realFetch(input, opts);
};
"#;

const FAKE_BRIDGE_JS: &str = "
window.__bridgeHandlers = {};
window.__bridgeSent = [];
window.EASBridge = {
    on(name, fn) { window.__bridgeHandlers[name] = fn; },
    send(name, payload) { window.__bridgeSent.push([name, JSON.parse(JSON.stringify(payload))]); },
};
";

const GROUPS_JS: &str = r#"
const select = document.getElementById(arguments[0]);
return Array.from(select.querySelectorAll('optgroup')).map((group) => group.dataset.tier + ' > ' + group.label);
"#;

const LIST_JS: &str = r#"
const combo = document.getElementById(arguments[0]).nextElementSibling;
return {
    tiers: Array.from(combo.querySelectorAll('.ss-combo__tier')).map((li) => li.textContent),
    groups: Array.from(combo.querySelectorAll('.ss-combo__group-label')).map((li) => li.textContent),
    options: Array.from(combo.querySelectorAll('.ss-combo__opt')).map((li) => li.dataset.value),
    selected: Array.from(combo.querySelectorAll('.ss-combo__opt[aria-selected="true"]')).map((li) => li.dataset.value),
    button: combo.querySelector('.ss-combo__label').textContent,
};
"#;

const STATE_JS: &str = r#"
const [selectId, boxId, khzId, s2mId] = arguments;
const box = document.getElementById(boxId);
const khz = document.getElementById(khzId);
const s2m = document.getElementById(s2mId);
return {
    value: document.getElementById(selectId).value,
    shown: !box.hidden,
    khz16: [khz.checked, khz.disabled],
    s2m: [s2m.checked, s2m.disabled],
};
"#;

const ENCODER_BOXES: [&str; 4] = ["ttsVoice", "ttsSpfyVariants", "ttsSpfy16k", "ttsSpfyS2m"];
const SPLICER_BOXES: [&str; 4] = [
    "ttsVoice2",
    "ttsSpfyVariants2",
    "ttsSpfy16k2",
    "ttsSpfyS2m2",
];

async fn open_encoder(tab: &Tab) -> Result<()> {
    tab.add_init_script(STUB_VOICES_JS).await?;
    open_tool_tracking_errors(tab, "encoder").await?;
    wait_for_voices(tab, "ttsVoice").await?;
    set_field(tab, "#announcementType", "tts").await
}

async fn wait_for_voices(tab: &Tab, select: &str) -> Result<()> {
    tab.wait_until(
        &format!(
            "!!document.querySelector('#{select} option[value=\"Odd Voice\"]') \
             && !!document.querySelector('#{select} option[value=\"spfy:tomnoaa+s2m@16k\"]') \
             && !!document.querySelector('#{select} + .ss-combo') \
             && !!document.querySelector('#{select} optgroup[label=\"NEWTAG\"]')"
        ),
        Duration::from_secs(40),
    )
    .await
}

async fn state(tab: &Tab, ids: [&str; 4]) -> Result<Value> {
    tab.js(STATE_JS, json!(ids)).await
}

/// The Speechify voices in the list, by the add-ons the manifest gives them, so the checks
/// follow whatever voices ship: { both: [...], only16: id|null, none: id|null }.
const SPFY_KINDS_JS: &str = r#"
const kinds = {};
for (const o of document.getElementById(arguments[0]).options) {
    if (!o.value.startsWith('spfy:')) continue;
    const base = o.dataset.variantOf || o.value;
    const k = kinds[base] || (kinds[base] = { k16: false, s2m: false });
    if (o.value.endsWith('@16k')) k.k16 = true;
    if (o.value.includes('+s2m')) k.s2m = true;
}
const bases = Object.keys(kinds);
return {
    both: bases.filter((b) => kinds[b].k16 && kinds[b].s2m),
    only16: bases.find((b) => kinds[b].k16 && !kinds[b].s2m) || null,
    none: bases.find((b) => !kinds[b].k16 && !kinds[b].s2m) || null,
};
"#;

async fn check_speechify_boxes(tab: &Tab, ids: [&str; 4]) -> Result<()> {
    let [select, _, khz, s2m] = ids;
    let kinds: Value = tab.js(SPFY_KINDS_JS, json!([select])).await?;
    let both: Vec<String> = serde_json::from_value(kinds["both"].clone())?;
    let first = both
        .first()
        .context("no Speechify voice has both 16 kHz and CRS mode")?;
    let hidden: Vec<String> = tab
        .js(
            "return Array.from(document.getElementById(arguments[0]).options).filter((o) => o.value.startsWith('spfy:') && o.hidden).map((o) => o.value + '>' + o.dataset.variantOf);",
            json!([select]),
        )
        .await?;
    ensure!(
        hidden.contains(&format!("{first}+s2m@16k>{first}"))
            && !hidden.iter().any(|v| v.starts_with(&format!("{first}>"))),
        "the variants should be hidden entries under their voice: {hidden:?}"
    );

    set_field(tab, &format!("#{select}"), "paul").await?;
    ensure!(
        state(tab, ids).await?["shown"] == false,
        "no Speechify boxes for VT Paul"
    );

    set_field(tab, &format!("#{select}"), first).await?;
    let s = state(tab, ids).await?;
    ensure!(
        s["shown"] == true
            && s["khz16"] == json!([false, false])
            && s["s2m"] == json!([false, false]),
        "{s}"
    );
    set_checkbox(tab, s2m, true).await?;
    let s = state(tab, ids).await?;
    ensure!(s["value"] == format!("{first}+s2m"), "{s}");
    set_checkbox(tab, khz, true).await?;
    let s = state(tab, ids).await?;
    ensure!(
        s["value"] == format!("{first}+s2m@16k") && s["khz16"] == json!([true, false]),
        "{s}"
    );

    if let Some(none) = kinds["none"].as_str() {
        set_field(tab, &format!("#{select}"), none).await?;
        let s = state(tab, ids).await?;
        ensure!(
            s["value"] == none
                && s["khz16"] == json!([false, true])
                && s["s2m"] == json!([false, true]),
            "{none} has neither add-on, so both boxes grey out: {s}"
        );
    }

    if let Some(second) = both.get(1) {
        set_field(tab, &format!("#{select}"), second).await?;
        let s = state(tab, ids).await?;
        ensure!(
            s["value"] == format!("{second}+s2m@16k"),
            "the boxes stay ticked from voice to voice: {s}"
        );
    }

    if let Some(only16) = kinds["only16"].as_str() {
        set_field(tab, &format!("#{select}"), only16).await?;
        let s = state(tab, ids).await?;
        ensure!(
            s["value"] == format!("{only16}@16k") && s["s2m"] == json!([false, true]),
            "{only16} has 16 kHz but no CRS mode: {s}"
        );
        set_checkbox(tab, khz, false).await?;
        let s = state(tab, ids).await?;
        ensure!(s["value"] == only16, "{s}");
    }
    Ok(())
}

pub fn cases() -> Vec<Case> {
    vec![
        case(
            "voices_are_grouped_by_tier_then_engine_and_searchable",
            |tab| async move {
                open_encoder(&tab).await?;
                let groups: Vec<String> = tab.js(GROUPS_JS, json!(["ttsVoice"])).await?;
                ensure!(
                    groups
                        == [
                            "WASM / Local > Piper",
                            "WASM / Local > NanoTTS",
                            "WASM / Local > Speechify",
                            "WASM / Local > AcuVoice",
                            "WASM / Local > eSpeak NG",
                            "Web > VoiceText/NeoSpeech",
                            "Web > Balabolka/SAPI",
                            "Web > Loquendo",
                            "Web > NEWTAG",
                        ],
                    "{groups:?}"
                );
                let vt: Vec<String> = tab
                    .eval("Array.from(document.querySelectorAll('#ttsVoice optgroup[label=\"VoiceText/NeoSpeech\"] option')).map((o) => o.value + '=' + o.textContent)")
                    .await?;
                ensure!(
                    vt == ["paul=Current NWS Paul", "james=James"],
                    "values stay the same and the tag leaves the name: {vt:?}"
                );

                tab.exec(
                    "document.querySelector('#ttsVoice + .ss-combo .ss-combo__btn').click();",
                    json!([]),
                )
                .await?;
                let list: Value = tab.js(LIST_JS, json!(["ttsVoice"])).await?;
                ensure!(list["tiers"] == json!(["WASM / Local", "Web"]), "{list}");
                ensure!(list["selected"] == json!(["wasm"]), "{list}");
                ensure!(
                    list["button"] == "Piper: Joe - English (US), slower on long text",
                    "{list}"
                );

                tab.exec(
                    "const s = document.querySelector('#ttsVoice + .ss-combo .ss-combo__search'); s.value = 'loquendo'; s.dispatchEvent(new Event('input'));",
                    json!([]),
                )
                .await?;
                let list: Value = tab.js(LIST_JS, json!(["ttsVoice"])).await?;
                ensure!(
                    list["tiers"] == json!(["Web"]) && list["options"] == json!(["Loquendo Dave"]),
                    "searching an engine name finds its voices: {list}"
                );
                tab.exec(
                    "document.querySelector('#ttsVoice + .ss-combo .ss-combo__search').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));",
                    json!([]),
                )
                .await?;
                let list: Value = tab.js(LIST_JS, json!(["ttsVoice"])).await?;
                ensure!(
                    list["button"] == "Loquendo: Loquendo Dave"
                        && tab
                            .eval::<String>("document.getElementById('ttsVoice').value")
                            .await?
                            == "Loquendo Dave",
                    "{list}"
                );
                let errors: Vec<String> = tab.eval("window.__testErrors || []").await?;
                ensure!(errors.is_empty(), "console errors {errors:?}");
                Ok(())
            },
        ),
        case(
            "speechify_16khz_and_crs_mode_are_checkboxes_in_the_encoder",
            |tab| async move {
                open_encoder(&tab).await?;
                check_speechify_boxes(&tab, ENCODER_BOXES).await?;
                set_field(&tab, "#ttsVoice", "spfy:tomnoaa+s2m").await?;
                tab.exec(
                    "document.querySelector('#ttsVoice + .ss-combo .ss-combo__btn').click();",
                    json!([]),
                )
                .await?;
                let list: Value = tab.js(LIST_JS, json!(["ttsVoice"])).await?;
                ensure!(
                    list["selected"] == json!(["spfy:tomnoaa"])
                        && list["button"].as_str().is_some_and(
                            |b| b.starts_with("Speechify: Tom - NOAA - English, CRS mode")
                        ),
                    "the voice stays marked in the list while a variant is chosen: {list}"
                );
                let voice: String = tab.eval("window.ttsVoice").await?;
                ensure!(voice == "spfy:tomnoaa+s2m", "{voice}");
                Ok(())
            },
        ),
        case(
            "speechify_checkboxes_work_in_the_splicer",
            |tab| async move {
                tab.add_init_script(STUB_VOICES_JS).await?;
                open_tool(&tab, "splicer").await?;
                wait_for_voices(&tab, "ttsVoice2").await?;
                let groups: Vec<String> = tab.js(GROUPS_JS, json!(["ttsVoice2"])).await?;
                ensure!(
                    groups.first().map(String::as_str) == Some("WASM / Local > Piper")
                        && groups.last().map(String::as_str) == Some("Web > NEWTAG"),
                    "{groups:?}"
                );
                check_speechify_boxes(&tab, SPLICER_BOXES).await
            },
        ),
        case(
            "the_splicer_remembers_the_last_voice_across_reloads",
            |tab| async move {
                tab.add_init_script(STUB_VOICES_JS).await?;
                open_tool_tracking_errors(&tab, "splicer").await?;
                wait_for_voices(&tab, "ttsVoice2").await?;
                set_field(&tab, "#ttsVoice2", "Odd Voice").await?;

                open_tool(&tab, "splicer").await?;
                wait_for_voices(&tab, "ttsVoice2").await?;
                tab.wait_until(
                    "document.getElementById('ttsVoice2').value === 'Odd Voice'",
                    Duration::from_secs(15),
                )
                .await?;

                set_field(&tab, "#ttsVoice2", "spfy:tomnoaa+s2m@16k").await?;
                open_tool(&tab, "splicer").await?;
                wait_for_voices(&tab, "ttsVoice2").await?;
                tab.wait_until(
                    "document.getElementById('ttsVoice2').value === 'spfy:tomnoaa+s2m@16k' && !document.getElementById('ttsSpfyVariants2').hidden",
                    Duration::from_secs(15),
                )
                .await?;
                let s = state(&tab, SPLICER_BOXES).await?;
                ensure!(
                    s["khz16"] == json!([true, false]) && s["s2m"] == json!([true, false]),
                    "{s}"
                );
                Ok(())
            },
        ),
        case(
            "a_saved_speechify_variant_comes_back_with_its_boxes_ticked",
            |tab| async move {
                tab.add_init_script(STUB_VOICES_JS).await?;
                tab.goto("demos.html").await?;
                tab.local_storage_set(
                    "eas-tools-encoder-settings",
                    &json!({ "announcementType": "tts", "ttsVoice": "spfy:tomnoaa+s2m@16k" })
                        .to_string(),
                )
                .await?;
                open_tool(&tab, "encoder").await?;
                wait_for_voices(&tab, "ttsVoice").await?;
                tab.wait_until(
                    "document.getElementById('ttsVoice').value === 'spfy:tomnoaa+s2m@16k' && !document.getElementById('ttsSpfyVariants').hidden",
                    Duration::from_secs(15),
                )
                .await?;
                let s = state(&tab, ENCODER_BOXES).await?;
                ensure!(
                    s["khz16"] == json!([true, false]) && s["s2m"] == json!([true, false]),
                    "{s}"
                );
                Ok(())
            },
        ),
        case(
            "the_apps_get_every_voice_with_its_old_label_and_its_group",
            |tab| async move {
                tab.add_init_script(FAKE_BRIDGE_JS).await?;
                open_encoder(&tab).await?;
                tab.wait_until(
                    "!!(window.__bridgeHandlers && window.__bridgeHandlers['encoder:requestData'])",
                    Duration::from_secs(30),
                )
                .await?;
                tab.exec(
                    "window.__bridgeSent.length = 0; window.__bridgeHandlers['encoder:requestData']({});",
                    json!([]),
                )
                .await?;
                tab.wait_until(
                    "window.__bridgeSent.some(([n]) => n === 'encoder:voicesData')",
                    Duration::from_secs(15),
                )
                .await?;
                let voices: Vec<Value> = tab
                    .eval("window.__bridgeSent.filter(([n]) => n === 'encoder:voicesData').pop()[1].voices")
                    .await?;
                let find = |id: &str| voices.iter().find(|v| v["id"] == id).cloned();
                let paul = find("paul").context("no VT Paul")?;
                ensure!(
                    paul["label"] == "[VT] Current NWS Paul"
                        && paul["name"] == "Current NWS Paul"
                        && paul["tier"] == "web"
                        && paul["tierLabel"] == "Web"
                        && paul["engine"] == "VoiceText/NeoSpeech"
                        && paul.get("variantOf").is_none(),
                    "{paul}"
                );
                let variant = find("spfy:tomnoaa+s2m@16k").context("no Speechify variant")?;
                ensure!(
                    variant["variantOf"] == "spfy:tomnoaa"
                        && variant["label"].as_str().is_some_and(|l| l
                            .starts_with("[Speechify] WebAssembly (local) Speechify Tom - NOAA")
                            && l.contains("16kHz, CRS Mode"))
                        && variant["engine"] == "Speechify"
                        && variant["tier"] == "local",
                    "older apps list the variants with their old labels: {variant}"
                );
                let base = find("spfy:tomnoaa").context("no Speechify base voice")?;
                ensure!(base.get("variantOf").is_none(), "{base}");
                Ok(())
            },
        ),
    ]
}
