mod a11y;
mod announcement_level;
mod audacity_nyquist;
mod audio_export;
mod common;
mod crawl_atari;
mod crawl_dasdec;
mod crawl_dimension_inputs;
mod crawl_easycap;
mod crawl_easyplus_event_names;
mod crawl_easyplus_green;
mod crawl_premade_locks;
mod crawl_psc902;
mod crawl_screen_builder;
mod crawl_scroll_bar;
mod crawl_sender_override;
mod crawl_top_left_manual;
mod crawl_vds_edges;
mod crawl_video_background;
mod crawl_video_export_stall;
mod custom_event_codes;
mod decoder_alarm;
mod decoder_custom_alarms;
mod decoder_same;
mod decoder_settings;
mod decoder_severity;
mod decoder_text_style;
mod demo_wav_headers;
mod demos_page;
mod encoder_alert_options;
mod encoder_dasdec_spanish;
mod encoder_events;
mod encoder_location_search;
mod encoder_native_bridge;
mod encoder_pre_post_audio;
mod encoder_product_text;
mod endec_rate;
mod espeak_voice;
mod file_pickers;
mod marine_custom_fips;
mod multiview;
mod native_bridge_parity;
mod normalizer_tts_ready;
mod number_inputs;
mod nwr_pronunciation;
mod silence_timing;
mod site_tools;
mod splicer_chain_level;
mod splicer_clip_drag;
mod splicer_effect_lists;
mod tool_handoff;
mod tts_prosody;
mod tts_voice_picker;
mod warngen_flood_hazsimp;
mod warngen_insets;
mod warngen_map_cursor;
mod warngen_office_counties;
mod warngen_radar;
mod warngen_radar_export;
mod warngen_radar_synth;
mod warngen_right_click;
mod warngen_searchable_selects;
mod warngen_theme;
mod warngen_zone_warnings;

fn main() -> std::process::ExitCode {
    eas_tools_e2e::run(vec![
        ("a11y", a11y::cases()),
        ("announcement_level", announcement_level::cases()),
        ("audacity_nyquist", audacity_nyquist::cases()),
        ("audio_export", audio_export::cases()),
        ("crawl_atari", crawl_atari::cases()),
        ("crawl_dasdec", crawl_dasdec::cases()),
        ("crawl_dimension_inputs", crawl_dimension_inputs::cases()),
        ("crawl_easycap", crawl_easycap::cases()),
        (
            "crawl_easyplus_event_names",
            crawl_easyplus_event_names::cases(),
        ),
        ("crawl_easyplus_green", crawl_easyplus_green::cases()),
        ("crawl_premade_locks", crawl_premade_locks::cases()),
        ("crawl_psc902", crawl_psc902::cases()),
        ("crawl_screen_builder", crawl_screen_builder::cases()),
        ("crawl_scroll_bar", crawl_scroll_bar::cases()),
        ("crawl_sender_override", crawl_sender_override::cases()),
        ("crawl_top_left_manual", crawl_top_left_manual::cases()),
        ("crawl_vds_edges", crawl_vds_edges::cases()),
        ("crawl_video_background", crawl_video_background::cases()),
        (
            "crawl_video_export_stall",
            crawl_video_export_stall::cases(),
        ),
        ("custom_event_codes", custom_event_codes::cases()),
        ("decoder_alarm", decoder_alarm::cases()),
        ("decoder_custom_alarms", decoder_custom_alarms::cases()),
        ("decoder_same", decoder_same::cases()),
        ("decoder_settings", decoder_settings::cases()),
        ("decoder_severity", decoder_severity::cases()),
        ("decoder_text_style", decoder_text_style::cases()),
        ("demo_wav_headers", demo_wav_headers::cases()),
        ("demos_page", demos_page::cases()),
        ("encoder_alert_options", encoder_alert_options::cases()),
        ("encoder_dasdec_spanish", encoder_dasdec_spanish::cases()),
        ("encoder_events", encoder_events::cases()),
        ("encoder_location_search", encoder_location_search::cases()),
        ("encoder_native_bridge", encoder_native_bridge::cases()),
        ("encoder_pre_post_audio", encoder_pre_post_audio::cases()),
        ("encoder_product_text", encoder_product_text::cases()),
        ("endec_rate", endec_rate::cases()),
        ("espeak_voice", espeak_voice::cases()),
        ("file_pickers", file_pickers::cases()),
        ("marine_custom_fips", marine_custom_fips::cases()),
        ("multiview", multiview::cases()),
        ("native_bridge_parity", native_bridge_parity::cases()),
        ("normalizer_tts_ready", normalizer_tts_ready::cases()),
        ("number_inputs", number_inputs::cases()),
        ("nwr_pronunciation", nwr_pronunciation::cases()),
        ("silence_timing", silence_timing::cases()),
        ("site_tools", site_tools::cases()),
        ("splicer_chain_level", splicer_chain_level::cases()),
        ("splicer_clip_drag", splicer_clip_drag::cases()),
        ("splicer_effect_lists", splicer_effect_lists::cases()),
        ("tool_handoff", tool_handoff::cases()),
        ("tts_prosody", tts_prosody::cases()),
        ("tts_voice_picker", tts_voice_picker::cases()),
        ("warngen_flood_hazsimp", warngen_flood_hazsimp::cases()),
        ("warngen_insets", warngen_insets::cases()),
        ("warngen_map_cursor", warngen_map_cursor::cases()),
        ("warngen_office_counties", warngen_office_counties::cases()),
        ("warngen_radar", warngen_radar::cases()),
        ("warngen_radar_export", warngen_radar_export::cases()),
        ("warngen_radar_synth", warngen_radar_synth::cases()),
        ("warngen_right_click", warngen_right_click::cases()),
        (
            "warngen_searchable_selects",
            warngen_searchable_selects::cases(),
        ),
        ("warngen_theme", warngen_theme::cases()),
        ("warngen_zone_warnings", warngen_zone_warnings::cases()),
    ])
}
