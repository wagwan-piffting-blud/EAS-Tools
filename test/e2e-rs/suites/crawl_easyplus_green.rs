//! #177: the green 4:3 EASyPLUS screen, measured from a 640x480 capture: "Emergency Alert
//! System", the event in English and in Spanish (NWSI 10-1712's names unless one is typed),
//! a crawl along the bottom, and a blue "Community Announcement" pre-roll that holds for a
//! set time, with no crawl, before the alert screen comes up.

use base64::Engine;
use eas_tools_e2e::img::{self, Rgb};
use eas_tools_e2e::*;
use image::RgbImage;

use crate::common::{open_tool, set_field};

const GREEN: Rgb = (0, 86, 0);
const BLUE: Rgb = (0, 7, 141);
const TEXT: Rgb = (243, 244, 242);

const BUILD_JS: &str = r#"
const done = arguments[arguments.length - 1];
const [eventCode, spanish, preroll, seconds] = [arguments[0], arguments[1], arguments[2], arguments[3]];
(async () => {
    try {
        const deadline = Date.now() + 30000;
        while (Date.now() < deadline && !document.querySelector('#easyplusEventCode option[value="' + eventCode + '"]')) {
            await new Promise((resolve) => setTimeout(resolve, 25));
        }
        const set = (id, value, type) => {
            const el = document.getElementById(id);
            if (el.type === 'checkbox') el.checked = value === true;
            else el.value = value;
            el.dispatchEvent(new Event(type || 'change', { bubbles: true }));
        };
        set('crawlMode', 'custom');
        set('crawlText', 'Civil Authorities have issued a test', 'input');
        document.getElementById('crawlStylePreset').value = 'easyplus_green';
        document.getElementById('applyCrawlStylePreset').click();
        set('easyplusOriginator', 'CIV');
        set('easyplusEventCode', eventCode);
        set('easyplusSpanishEvent', spanish, 'input');
        set('easyplusPreroll', preroll);
        set('easyplusPrerollSeconds', String(seconds), 'input');
        const expectedMs = preroll ? seconds * 1000 : 0;
        let lastSrc = null;
        let steady = 0;
        while (Date.now() < deadline) {
            const gen = window.crawlGenerator;
            const bg = gen && gen.bgImage;
            const ready = bg && bg.naturalWidth === 640 && gen.fontFamily === 'STV5730A' && gen.introMs === expectedMs
                && document.getElementById('crawlBackgroundPremadeSelect').value === 'easyplus:easyplus_green';
            if (ready && bg.src === lastSrc) {
                steady++;
                if (steady >= 3) {
                    const green = document.getElementById('easyplusGreenSettings');
                    done({
                        ok: true,
                        src: bg.src,
                        intro: gen.introImage ? gen.introImage.src : null,
                        width: gen.canvas.width,
                        height: gen.canvas.height,
                        settingsVisible: getComputedStyle(green).display !== 'none',
                        placeholder: document.getElementById('easyplusSpanishEvent').placeholder,
                    });
                    return;
                }
            } else {
                steady = 0;
            }
            lastSrc = ready ? bg.src : null;
            await new Promise((resolve) => setTimeout(resolve, 150));
        }
        done({ ok: false, error: 'the green EASyPLUS screen never settled' });
    } catch (error) {
        done({ ok: false, error: String(error) });
    }
})();
"#;

const FRAMES_JS: &str = r#"
const count = arguments[0];
const gen = window.crawlGenerator;
gen.msPerFrame = 1000 / 30;
const sample = () => {
    const d = gen.canvas.getContext('2d').getImageData(20, 20, 1, 1).data;
    return [d[0], d[1], d[2]];
};
gen.start();
gen.pause();
const out = [sample()];
for (let i = 0; i < count; i++) {
    gen.getNextFrame();
    out.push(sample());
}
return out;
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
            const deadline = Date.now() + 150000;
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
        done({ ok: true, gif: btoa(binary), fps: Number(document.getElementById('crawlExportGifFps').value) });
    } catch (error) {
        done({ ok: false, error: String(error) });
    }
})();
"#;

async fn build(
    tab: &Tab,
    event: &str,
    spanish: &str,
    preroll: bool,
    seconds: f64,
) -> Result<(Value, RgbImage)> {
    let result: Value = tab
        .js_async_timeout(
            BUILD_JS,
            json!([event, spanish, preroll, seconds]),
            Duration::from_secs(45),
        )
        .await?;
    ensure!(result["ok"] == true, "{result}");
    let image = img::decode_data_url(result["src"].as_str().unwrap_or_default())?;
    Ok((result, image))
}

/// Tops of the bright text rows, from bright_rows' (centre, first, last) runs.
fn text_tops(image: &RgbImage) -> Vec<u32> {
    img::bright_rows(image, 200)
        .into_iter()
        .filter(|(_, first, last)| last - first > 8)
        .map(|(_, first, _)| first)
        .collect()
}

fn close(got: &[u32], want: &[u32]) -> bool {
    got.len() == want.len() && got.iter().zip(want).all(|(g, w)| g.abs_diff(*w) <= 2)
}

pub fn cases() -> Vec<Case> {
    vec![
        case("the_screen_matches_the_capture_layout", |tab| async move {
            open_tool(&tab, "crawl").await?;
            let (result, image) = build(&tab, "TOR", "", true, 9.0).await?;
            ensure!(
                result["width"] == 640 && result["height"] == 480,
                "{result}"
            );
            ensure!(result["settingsVisible"] == true, "{result}");
            ensure!(result["placeholder"] == "Aviso de Tornado", "{result}");
            ensure!(img::near(img::px(&image, 600, 240), GREEN, 6), "background");
            ensure!(
                !img::color_rows(&image, TEXT, 12).is_empty(),
                "no white text on the screen"
            );
            let tops = text_tops(&image);
            ensure!(
                close(&tops, &[31, 124, 217]),
                "title, TORNADO WARNING and the NWS Spanish name expected at 31/124/217: {tops:?}"
            );

            let (_, typed) = build(
                &tab,
                "HMW",
                "Advertencia de Enfermedad Contagiosa",
                true,
                9.0,
            )
            .await?;
            let tops = text_tops(&typed);
            ensure!(
                close(&tops, &[31, 124, 166, 259, 300]),
                "two English and two typed Spanish lines expected where the capture has them: {tops:?}"
            );
            Ok(())
        }),
        case(
            "the_preroll_plays_before_the_crawl_and_can_be_turned_off",
            |tab| async move {
                open_tool(&tab, "crawl").await?;
                let (result, _) = build(&tab, "TOR", "", true, 1.0).await?;
                let intro =
                    img::decode_data_url(result["intro"].as_str().context("no pre-roll image")?)?;
                ensure!(img::near(img::px(&intro, 20, 20), BLUE, 6), "pre-roll blue");
                ensure!(
                    img::near(img::px(&intro, 20, 420), (0, 0, 0), 6),
                    "pre-roll band"
                );
                let samples: Vec<Vec<u8>> = tab.js(FRAMES_JS, json!([45])).await?;
                let rgb = |s: &Vec<u8>| -> Rgb { (s[0], s[1], s[2]) };
                ensure!(
                    samples[..25].iter().all(|s| img::near(rgb(s), BLUE, 6)),
                    "the first second should be the pre-roll: {:?}",
                    &samples[..25]
                );
                ensure!(
                    samples[35..].iter().all(|s| img::near(rgb(s), GREEN, 6)),
                    "the alert screen should follow: {:?}",
                    &samples[35..]
                );

                let (result, _) = build(&tab, "TOR", "", false, 1.0).await?;
                ensure!(result["intro"].is_null(), "{result}");
                let samples: Vec<Vec<u8>> = tab.js(FRAMES_JS, json!([3])).await?;
                ensure!(
                    samples.iter().all(|s| img::near(rgb(s), GREEN, 6)),
                    "with the pre-roll off the alert screen comes first: {samples:?}"
                );
                Ok(())
            },
        ),
        case("a_gif_export_starts_with_the_preroll", |tab| async move {
            open_tool(&tab, "crawl").await?;
            build(&tab, "TOR", "", true, 1.0).await?;
            set_field(&tab, "#crawlSpeed", "20").await?;
            set_field(&tab, "#crawlRepetitions", "1").await?;
            let result: Value = tab
                .js_async_timeout(EXPORT_GIF_JS, json!([]), Duration::from_secs(170))
                .await?;
            ensure!(result["ok"] == true, "{}", result["error"]);
            let fps = result["fps"].as_f64().unwrap_or(0.0);
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(result["gif"].as_str().unwrap_or_default())?;
            let frames = img::gif_frames(&bytes)?;
            ensure!(frames[0].dimensions() == (640, 480));
            let intro = frames
                .iter()
                .take_while(|f| img::near(img::px(f, 20, 20), BLUE, 12))
                .count();
            let want = fps.round() as usize;
            ensure!(
                intro.abs_diff(want) <= 1,
                "one second of pre-roll at {fps} fps is {want} frames, got {intro}"
            );
            ensure!(
                frames[intro..]
                    .iter()
                    .all(|f| img::near(img::px(f, 20, 20), GREEN, 12)),
                "every frame after the pre-roll is the alert screen"
            );
            Ok(())
        }),
    ]
}
