//! Each office offers every county it warns for, from the NWS county table
//! (warngen/tools/build_cwa_county_index.mjs): a county split between offices is offered by
//! all of them, and Alaska's Chugach and Copper River census areas, which replaced
//! Valdez-Cordova in 2019, exist on the map and belong to Anchorage.

use eas_tools_e2e::*;

/// Same origin as WarnGen but runs none of its code.
const BLANK_PAGE: &str = "test/e2e-rs/fixtures/blank.html";

async fn open_office(tab: &Tab, office: &str) -> Result<()> {
    let state = json!({
        "polygon": Value::Null, "selectionMode": "areas", "bullets": [],
        "form": { "era": "modern", "office": office, "mode": "O", "etn": "1", "issued": "2026-06-14T15:12",
                  "allcaps": false, "wrap": true, "highways": true },
    });
    tab.goto(BLANK_PAGE).await?;
    tab.local_storage_set("warngen-state-v1", &state.to_string())
        .await?;
    tab.goto("warngen/").await?;
    tab.wait_until(
        &format!(
            "typeof countyGeojson !== 'undefined' && !!countyGeojson && cityDBAll.length > 0
             && !!visibleCounties && document.getElementById('office-select').value === {}",
            json!(office)
        ),
        Duration::from_secs(40),
    )
    .await
}

async fn county_names(tab: &Tab) -> Result<Vec<String>> {
    tab.eval("visibleCounties.features.map((f) => f.properties.state + ' ' + f.properties.name)")
        .await
}

pub fn cases() -> Vec<Case> {
    vec![
        case(
            "split_counties_are_offered_by_every_office_that_warns_for_them",
            |tab| async move {
                for (office, wanted) in [
                    (
                        "SGX",
                        vec!["CA San Bernardino", "CA Riverside", "CA San Diego"],
                    ),
                    (
                        "PSR",
                        vec!["CA San Bernardino", "CA Riverside", "AZ Maricopa"],
                    ),
                    ("VEF", vec!["CA San Bernardino", "NV Nye"]),
                    ("FGZ", vec!["AZ Gila"]),
                    ("REV", vec!["CA Placer", "CA Lassen"]),
                ] {
                    open_office(&tab, office).await?;
                    let names = county_names(&tab).await?;
                    for county in wanted {
                        ensure!(
                            names.iter().any(|n| n == county),
                            "{office} does not offer {county}: {names:?}"
                        );
                    }
                }
                Ok(())
            },
        ),
        case(
            "anchorage_warns_for_chugach_and_copper_river",
            |tab| async move {
                open_office(&tab, "AFC").await?;
                let names = county_names(&tab).await?;
                ensure!(
                    names.iter().any(|n| n == "AK Chugach")
                        && names.iter().any(|n| n == "AK Copper River"),
                    "{names:?}"
                );
                let retired: bool = tab
                    .eval("countyGeojson.features.some((f) => f.properties.fips === '02261')")
                    .await?;
                ensure!(
                    !retired,
                    "the retired Valdez-Cordova census area is still on the map"
                );
                let towns: Vec<String> = tab
                    .eval(
                        "cityDB.filter((c) => ['Cordova', 'Valdez', 'Glennallen'].includes(c.name) && c.state === 'AK')
                           .map((c) => c.name + ' ' + c.fips)",
                    )
                    .await?;
                for town in ["Cordova 02063", "Valdez 02063", "Glennallen 02066"] {
                    ensure!(
                        towns.iter().any(|t| t == town),
                        "{town} missing from {towns:?}"
                    );
                }
                tab.exec(
                    "['02063', '02066'].forEach((fips) => toggleAreaSelection(visibleCounties.features.find((f) => f.properties.fips === fips)));",
                    json!([]),
                )
                .await?;
                tab.wait_until(
                    "/^AKC063-066-/m.test(lastRawOutput || '')
                     && /Chugach in Alaska/.test(lastRawOutput) && /Copper River in Alaska/.test(lastRawOutput)",
                    Duration::from_secs(30),
                )
                .await?;
                Ok(())
            },
        ),
    ]
}
