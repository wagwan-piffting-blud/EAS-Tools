//! The Product Normalizer's "TTS-ready output (BMH formatting)": the NWRWAVES clean-up and the
//! BMH MessageTransformer over the normalized text, and BMH input message files (ESC a … ESC b)
//! read through the InputMessageParser port.

use eas_tools_e2e::*;

use crate::common::{open_tool_tracking_errors, set_checkbox};

const PRODUCT: &str = "WWUS53 KGRR 071730
SVSGRR

SEVERE WEATHER STATEMENT
NATIONAL WEATHER SERVICE GRAND RAPIDS MI
130 PM EDT MON APR 7 2025

MIC037-045-065-071800-
/O.CON.KGRR.TO.W.0082.000000T0000Z-250407T1800Z/
CLINTON MI-INGHAM MI-EATON MI-
130 PM EDT MON APR 7 2025

...A TORNADO WARNING REMAINS IN EFFECT UNTIL 200 PM EDT FOR
SOUTHEASTERN CLINTON...NORTHERN INGHAM AND NORTHEASTERN EATON
COUNTIES...

AT 130 PM EDT, A CONFIRMED TORNADO WAS LOCATED OVER POTTERVILLE,
MOVING NORTHEAST AT 65 MPH.

$$
";

const CLIMATE_REPORT: &str = "CDUS44 KAMA 312126
CLIAMA

CLIMATE REPORT
NATIONAL WEATHER SERVICE AMARILLO TX
426 PM CDT SAT JUL 31 2010

...THE AMARILLO CLIMATE SUMMARY FOR JULY 31 2010...
VALID TODAY AS OF 0400 PM LOCAL TIME.

WEATHER ITEM   OBSERVED TIME   RECORD YEAR NORMAL DEPARTURE LAST
TEMPERATURE (F)
 TODAY
  MAXIMUM         94    342 PM 105    1934  91      3       84
PRECIPITATION (IN)
  TODAY            0.00          1.35 1908   0.09  -0.09     0.12
$$
";

const ROUNDUP: &str = "NZUS43 KILX 020510
HWRILX

AREA WEATHER ROUNDUP
NATIONAL WEATHER SERVICE, LINCOLN IL
1200 AM CDT WED JUN 02 2010

CITY           SKY/WX    TMP DP  RH WIND       PRES   REMARKS
BLOOMINGTON    CLOUDY    75  68  79 S13       29.78F
PEORIA         CLOUDY    78  68  71 S13       29.71F HX  80
$$
";

const RUN_JS: &str = r#"
const done = arguments[arguments.length - 1];
const [text, ttsReady] = arguments;
(async () => {
    window.normalizerEditor.setValue(text);
    window.normalizerEditor.save();
    const box = document.getElementById('normalizerTtsReady');
    box.checked = ttsReady;
    document.getElementById('normalizeButton').click();
    await new Promise((resolve) => setTimeout(resolve, 50));
    done(document.getElementById('normalizedProduct').textContent);
})();
"#;

const EXPECTED_JS: &str = r#"
const done = arguments[arguments.length - 1];
import(new URL('assets/js/bmh-format.js', document.baseURI).href).then((m) => done(m.formatTtsReady(arguments[0])));
"#;

const FAKE_BRIDGE_JS: &str = "
window.__bridgeHandlers = {};
window.__bridgeSent = [];
window.EASBridge = {
    on(name, fn) { window.__bridgeHandlers[name] = fn; },
    send(name, payload) { window.__bridgeSent.push([name, JSON.parse(JSON.stringify(payload))]); },
};
";

fn bmh_message(afos: &str) -> String {
    format!(
        "\u{1b}aT_ENG{afos}14080920021408092002        257CD IAAKC000-PKC052c1411060300\n THE NATIONAL WEATHER SERVICE HAS ISSUED A TEST...\nSTAY TUNED TO NOAA WEATHER RADIO FOR UPDATES AT 1030 PM. \n\u{1b}b\n"
    )
}

async fn normalize(tab: &Tab, text: &str, tts_ready: bool) -> Result<String> {
    tab.js_async(RUN_JS, json!([text, tts_ready])).await
}

async fn bridge_run(tab: &Tab, payload: Value) -> Result<String> {
    tab.exec(
        "window.__bridgeSent.length = 0; window.__bridgeHandlers['normalizer:run'](arguments[0]);",
        json!([payload]),
    )
    .await?;
    tab.wait_until(
        "window.__bridgeSent.some(([n]) => n === 'normalizer:result')",
        Duration::from_secs(10),
    )
    .await?;
    tab.eval("window.__bridgeSent.filter(([n]) => n === 'normalizer:result').pop()[1].result")
        .await
}

async fn open(tab: &Tab) -> Result<()> {
    open_tool_tracking_errors(tab, "normalizer").await?;
    tab.wait_until("!!window.normalizerEditor", Duration::from_secs(20))
        .await
}

pub fn cases() -> Vec<Case> {
    vec![
        case(
            "tts_ready_output_formats_the_normalized_product",
            |tab| async move {
                open(&tab).await?;
                let plain = normalize(&tab, PRODUCT, false).await?;
                ensure!(
                    plain.contains("A tornado warning remains in effect until 2 PM"),
                    "{plain}"
                );
                let ready = normalize(&tab, PRODUCT, true).await?;
                let expected: String = tab.js_async(EXPECTED_JS, json!([plain])).await?;
                ensure!(ready == expected, "{ready}\n!=\n{expected}");
                ensure!(
                    ready.contains("A Tornado Warning Remains In Effect Until 2 Pm")
                        && ready.contains("Potterville")
                        && !ready.contains("..."),
                    "{ready}"
                );
                set_checkbox(&tab, "normalizerTtsReady", false).await?;
                let errors: Vec<String> = tab.eval("window.__testErrors || []").await?;
                ensure!(errors.is_empty(), "console errors {errors:?}");
                Ok(())
            },
        ),
        case("a_bmh_message_file_is_read_as_its_text", |tab| async move {
            open(&tab).await?;
            let message = bmh_message("ANCZFPANC");
            let plain = normalize(&tab, &message, false).await?;
            ensure!(
                    plain
                        == "THE NATIONAL WEATHER SERVICE HAS ISSUED A TEST... STAY TUNED TO NOAA WEATHER RADIO FOR UPDATES AT 1030 PM.",
                    "{plain}"
                );
            let ready = normalize(&tab, &message, true).await?;
            ensure!(
                    ready
                        == "The National Weather Service Has Issued A Test, Stay Tuned To Noaa Weather Radio For Updates At 10:30 Pm.",
                    "{ready}"
                );
            let bad = normalize(&tab, &bmh_message("anczfpanc"), true).await?;
            ensure!(
                bad == "[ERROR] Could not read the BMH message: Invalid Afosid.",
                "{bad}"
            );
            Ok(())
        }),
        case("table_products_are_read_as_sentences", |tab| async move {
            tab.add_init_script(FAKE_BRIDGE_JS).await?;
            open(&tab).await?;
            let climate = normalize(&tab, CLIMATE_REPORT, false).await?;
            ensure!(
                climate
                    == "The Amarillo climate summary for July 31, 2010, as of 4 PM. Today's high temperature was 94 degrees at 3:42 PM. The normal high is 91, and the record high is 105 degrees, set in 1934. No precipitation fell today.",
                "{climate}"
            );
            let ready = normalize(&tab, CLIMATE_REPORT, true).await?;
            ensure!(
                ready.starts_with("The Amarillo Climate Summary For July 31, 2010, As Of 4 Pm."),
                "{ready}"
            );
            tab.wait_until(
                "!!(window.__bridgeHandlers && window.__bridgeHandlers['normalizer:run'])",
                Duration::from_secs(20),
            )
            .await?;
            let roundup = bridge_run(&tab, json!({ "text": ROUNDUP })).await?;
            ensure!(
                roundup
                    == "At midnight, here are the latest weather reports from around the region. It was cloudy, with a temperature of 75 at Bloomington and 78 at Peoria.",
                "{roundup}"
            );
            Ok(())
        }),
        case("the_apps_can_ask_for_tts_ready_output", |tab| async move {
            tab.add_init_script(FAKE_BRIDGE_JS).await?;
            open(&tab).await?;
            tab.wait_until(
                "!!(window.__bridgeHandlers && window.__bridgeHandlers['normalizer:run'])",
                Duration::from_secs(20),
            )
            .await?;
            let plain = bridge_run(&tab, json!({ "text": PRODUCT })).await?;
            let ready = bridge_run(&tab, json!({ "text": PRODUCT, "ttsReady": true })).await?;
            let expected: String = tab.js_async(EXPECTED_JS, json!([plain])).await?;
            ensure!(ready == expected, "{ready}\n!=\n{expected}");
            let message = bridge_run(
                &tab,
                json!({ "text": bmh_message("ANCZFPANC"), "ttsReady": true }),
            )
            .await?;
            ensure!(
                message.starts_with("The National Weather Service Has Issued A Test, Stay Tuned"),
                "{message}"
            );
            Ok(())
        }),
    ]
}
