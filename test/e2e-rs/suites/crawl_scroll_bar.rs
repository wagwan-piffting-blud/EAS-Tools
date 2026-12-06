//! #181: the crawl bar is its own setting, so a scroll can run over a custom image as well as a
//! video, in its own color, and the "EASyPLUS Scroll Only" style sets up the title-safe box.

use base64::Engine;
use eas_tools_e2e::img::{self, Rgb};
use eas_tools_e2e::*;

use crate::common::{open_tool, open_tool_tracking_errors, set_checkbox, set_field};

const RED: Rgb = (255, 0, 0);
const BLUE: Rgb = (0, 0, 255);
const SETTINGS_KEY: &str = "eas-tools-crawl-settings";

const LOAD_IMAGE_JS: &str = r#"
const done = arguments[arguments.length - 1];
(async () => {
    try {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ff0000';
        ctx.fillRect(0, 0, 320, 180);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        const transfer = new DataTransfer();
        transfer.items.add(new File([blob], 'background.png', { type: 'image/png' }));
        const mode = document.getElementById('crawlBackgroundMode');
        mode.value = 'image';
        mode.dispatchEvent(new Event('change', { bubbles: true }));
        const input = document.getElementById('crawlBackgroundImageFile');
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        const deadline = Date.now() + 20000;
        while (Date.now() < deadline) {
            const gen = window.crawlGenerator;
            if (gen && gen.bgImage && gen.bgImage.complete && gen.canvas.width === 320 && gen.canvas.height === 180) {
                done({ ok: true });
                return;
            }
            await new Promise((resolve) => setTimeout(resolve, 25));
        }
        done({ ok: false, error: 'the image background never loaded' });
    } catch (error) {
        done({ ok: false, error: String(error) });
    }
})();
"#;

const PIXEL_JS: &str = r#"
const ctx = window.crawlGenerator.canvas.getContext('2d');
return Array.from(ctx.getImageData(arguments[0], arguments[1], 1, 1).data.slice(0, 3));
"#;

const SHOWN_JS: &str = r#"
const el = document.getElementById(arguments[0]);
return !!el && el.offsetParent !== null;
"#;

const EXPORT_GIF_JS: &str = r#"
const done = arguments[arguments.length - 1];
(async () => {
    try {
        let captured = null;
        const previous = window.EASDownloads;
        window.EASDownloads = { saveBlob: async (blob) => { captured = blob; } };
        try {
            document.getElementById('exportCrawlGIF').click();
            const deadline = Date.now() + 120000;
            while (Date.now() < deadline && captured === null) {
                await new Promise((resolve) => setTimeout(resolve, 50));
            }
        } finally {
            window.EASDownloads = previous;
        }
        if (!captured) { done({ ok: false, error: 'the GIF export produced nothing' }); return; }
        const bytes = new Uint8Array(await captured.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        }
        done({ ok: true, gif: btoa(binary) });
    } catch (error) {
        done({ ok: false, error: String(error) });
    }
})();
"#;

async fn pixel(tab: &Tab, x: u32, y: u32) -> Result<Rgb> {
    let rgb: Vec<u8> = tab.js(PIXEL_JS, json!([x, y])).await?;
    Ok((rgb[0], rgb[1], rgb[2]))
}

async fn wait_pixel(tab: &Tab, x: u32, y: u32, target: Rgb) -> Result<()> {
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    loop {
        let seen = pixel(tab, x, y).await?;
        if img::near(seen, target, 40) {
            return Ok(());
        }
        ensure!(
            std::time::Instant::now() < deadline,
            "pixel ({x}, {y}) is {seen:?}, expected {target:?}"
        );
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

async fn shown(tab: &Tab, id: &str) -> Result<bool> {
    tab.js(SHOWN_JS, json!([id])).await
}

async fn load_saved(tab: &Tab, settings: Value) -> Result<()> {
    tab.goto("demos.html").await?;
    tab.local_storage_set(SETTINGS_KEY, &settings.to_string())
        .await?;
    open_tool(tab, "crawl").await?;
    tab.wait_until(
        "!!window.crawlGenerator && document.getElementById('crawlBackgroundMode').value === 'video'",
        Duration::from_secs(40),
    )
    .await
}

pub fn cases() -> Vec<Case> {
    vec![
        case(
            "an_image_background_gets_a_bar_only_when_asked",
            |tab| async move {
                open_tool_tracking_errors(&tab, "crawl").await?;
                set_field(&tab, "#crawlMode", "custom").await?;
                tab.wait_until("!!window.crawlEditor", Duration::from_secs(20))
                    .await?;
                tab.exec("window.crawlEditor.setValue('TEST');", json!([]))
                    .await?;
                set_field(&tab, "#crawlFontSize", "16").await?;
                set_field(&tab, "#crawlWidth", "320").await?;
                set_field(&tab, "#crawlHeight", "180").await?;
                let loaded: Value = tab.js_async(LOAD_IMAGE_JS, json!([])).await?;
                ensure!(loaded["ok"] == true, "{loaded}");

                ensure!(
                    shown(&tab, "crawlImageBarRow").await?,
                    "no bar checkbox for images"
                );
                ensure!(
                    !shown(&tab, "crawlBarFields").await?,
                    "the bar settings show before the bar is turned on"
                );
                wait_pixel(&tab, 4, 4, RED).await?;

                set_checkbox(&tab, "crawlImageBar", true).await?;
                ensure!(
                    shown(&tab, "crawlBarFields").await?,
                    "the bar settings stayed hidden"
                );
                set_field(&tab, "#crawlBarColor", "#0000ff").await?;
                set_field(&tab, "#crawlVideoBarHeight", "40").await?;
                wait_pixel(&tab, 4, 4, BLUE).await?;
                wait_pixel(&tab, 4, 120, RED).await?;

                set_field(&tab, "#crawlSpeed", "20").await?;
                set_field(&tab, "#crawlRepetitions", "1").await?;
                set_field(&tab, "#crawlExportGifFps", "10").await?;
                let result: Value = tab
                    .js_async_timeout(EXPORT_GIF_JS, json!([]), Duration::from_secs(150))
                    .await?;
                ensure!(result["ok"] == true, "{}", result["error"]);
                let bytes = base64::engine::general_purpose::STANDARD
                    .decode(result["gif"].as_str().unwrap_or_default())?;
                let frames = img::gif_frames(&bytes)?;
                ensure!(frames[0].dimensions() == (320, 180));
                ensure!(
                    img::near(img::px(&frames[0], 4, 4), BLUE, 40)
                        && img::near(img::px(&frames[0], 4, 120), RED, 40),
                    "the exported frame lost the bar: {:?} / {:?}",
                    img::px(&frames[0], 4, 4),
                    img::px(&frames[0], 4, 120)
                );

                set_checkbox(&tab, "crawlImageBar", false).await?;
                wait_pixel(&tab, 4, 4, RED).await?;

                set_field(&tab, "#crawlBackgroundMode", "video").await?;
                ensure!(
                    !shown(&tab, "crawlImageBarRow").await?
                        && shown(&tab, "crawlBarFields").await?,
                    "a video always has the bar settings and no image checkbox"
                );
                set_field(&tab, "#crawlBackgroundMode", "solid").await?;
                ensure!(
                    !shown(&tab, "crawlBarSettings").await?,
                    "a solid background has no crawl bar"
                );
                let errors: Vec<String> = tab.eval("window.__testErrors || []").await?;
                ensure!(errors.is_empty(), "console errors {errors:?}");
                Ok(())
            },
        ),
        case(
            "the_easyplus_scroll_only_style_sets_up_a_title_safe_bar",
            |tab| async move {
                open_tool(&tab, "crawl").await?;
                set_field(&tab, "#crawlBarColor", "#ff00ff").await?;
                set_field(&tab, "#crawlStylePreset", "easyplus_scroll").await?;
                tab.exec(
                    "document.getElementById('applyCrawlStylePreset').click();",
                    json!([]),
                )
                .await?;
                tab.wait_until(
                    "document.getElementById('crawlBackgroundMode').value === 'video' \
                     && document.getElementById('crawlVideoBarPosition').value === 'safe_top'",
                    Duration::from_secs(10),
                )
                .await?;
                let state: Value = tab
                    .eval(
                        "({ font: document.getElementById('crawlFontFamily').value, \
                           color: document.getElementById('crawlBarColor').value, \
                           text: document.getElementById('crawlTextColor').value.toLowerCase(), \
                           height: document.getElementById('crawlVideoBarHeight').value, \
                           opacity: document.getElementById('crawlVideoBarOpacity').value, \
                           imageBar: document.getElementById('crawlImageBar').checked })",
                    )
                    .await?;
                ensure!(
                    state["font"] == "STV5730A"
                        && state["color"] == "#000000"
                        && state["text"] == "#f3f4f2"
                        && state["height"] == "0"
                        && state["opacity"] == "100"
                        && state["imageBar"] == true,
                    "{state}"
                );
                ensure!(shown(&tab, "crawlBarFields").await?, "{state}");
                Ok(())
            },
        ),
        case(
            "saved_video_settings_keep_the_bar_color_they_had",
            |tab| async move {
                load_saved(
                    &tab,
                    json!({ "crawlBackgroundMode": "video", "bgColor": "#123456" }),
                )
                .await?;
                let color: String = tab
                    .eval("document.getElementById('crawlBarColor').value")
                    .await?;
                ensure!(
                    color == "#123456",
                    "the bar used to take the Background Color, so old settings keep it: {color}"
                );
                load_saved(
                    &tab,
                    json!({ "crawlBackgroundMode": "video", "bgColor": "#123456", "crawlBarColor": "#abcdef" }),
                )
                .await?;
                let color: String = tab
                    .eval("document.getElementById('crawlBarColor').value")
                    .await?;
                ensure!(color == "#abcdef", "{color}");
                Ok(())
            },
        ),
    ]
}
