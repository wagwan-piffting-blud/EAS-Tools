# EAS Tools Changelog

2026-12-06:

- Another round of bulk updates. The Speechify project has been taking my focus lately, but I have been able to get back to EAS Tools and make a LARGE number of improvements and fixes. Thank you to everyone who has been patient and understanding during this time. Now, on to the notes for this release (there's a lot).

- Update WarnGen areas a bit to include dual office/Alaska changes. A county split between two or three offices was only offered by one of them, so NWS San Diego (SGX) could not pick San Bernardino County, NWS Phoenix (PSR) could not pick Riverside or San Bernardino County, and eight other offices were missing a split county too (Binghamton, Caribou, Elko, Flagstaff, Reno, Sacramento, Salt Lake City and Tucson). The office county lists are now built from the NWS county shapefile (April 16, 2026), which offers every split county to each office that warns for part of it. In Alaska, the map still had the Valdez-Cordova Census Area, which was split into the Chugach and Copper River census areas in 2019, so neither could be picked from any office; both are now on the map and belong to NWS Anchorage (AFC), and towns such as Valdez, Cordova, Whittier and Glennallen now sit in the right one. Thank you to Discord user mrekrap for reporting the missing counties and offices.

- Update Speechify WASM to version 2026.12.05, which adds a few new voices and fixes some minor issues. 16 kHz output is now available for select voices that include a 16 kHz VDB, and Speechify 2 mode is now implemented alongside the statistical models used to generate the Speechify 2 sounding output.

- Fix the VTEC/AWIPS Product Normalizer skipping the headlines of warning follow-ups (#180). In a Severe Weather Statement, Flash Flood Statement or Marine Weather Statement, a headline like "...A TORNADO WARNING REMAINS IN EFFECT UNTIL 200 PM EDT FOR SOUTHEASTERN CLINTON...NORTHERN INGHAM AND NORTHEASTERN EATON COUNTIES..." is now read as its own sentence ("A tornado warning remains in effect until 2 PM for southeastern Clinton, northern Ingham and northeastern Eaton counties."), and a "...TORNADO EMERGENCY FOR..." headline is read in any product. County names from the statement's own area list keep their capitals in the headline, and an area list that wraps in the middle of a name ("WOODFORD KY-MERCER" then "KY-") is no longer read aloud as part of the statement. WarnGen's normalized output and the Android and iOS apps pick this change up automatically via over-the-air updates. Thank you to GitHub user @InternOfCEOs for reporting this issue.

- Fix the Trilithic PSC-902 (Texscan-MSI) screen in the Android and iOS apps drawing the crawl text in the middle of the screen instead of the event name (#176). With custom crawl text, the apps did not offer the alert pickers for this screen, so the whole crawl was squeezed into the event lines; the apps now offer the originator and event pickers for the PSC-902 like the website does, so the event name stays still in the middle while the crawl scrolls through the coloured band. That comes with the next store release; until then, custom text leaves the event lines empty instead of filling them with the crawl, which the apps pick up automatically via over-the-air updates. Thank you to GitHub user @itsmewilliam12 for reporting this issue.

- Add the green 4:3 EASyPLUS screen to the Text Crawl Generator (#177). Pick "EASyPLUS Green (4:3, English/Spanish)" as a pre-made background or built-in style: a 640x480 green screen with "Emergency Alert System", the event name in English and then in Spanish, and the crawl along the bottom in the STV5730A on-screen-display font, every line placed where it sits in an off-air capture of a real unit. Before the alert screen comes up, a blue "Community Announcement" pre-roll with "Please standby for the audio portion of this message" holds for 9 seconds with no crawl, the way the real unit does while it waits for the audio; you can turn it off or change its length (up to 60 seconds) and both lines of text, and GIF and video exports start with it too. The Spanish name comes from the NWS's own Spanish names for each event code (NWS Instruction 10-1712, so a Tornado Warning is "Aviso de Tornado"), and you can type your own instead; the screen's font has no accented letters, so accents are left off on screen. The real unit crawls slower than the slowest speed setting here, so the built-in style uses the slowest one. The Android and iOS apps have the screen, its settings and the pre-roll in their preview with their next store release, and their exports pick it up automatically via over-the-air updates. Thank you to GitHub user @itsmewilliam12 for suggesting this addition.

- Fix VDS mode in the iOS app's Text Crawl showing no text, or the old text, when the crawl text changed while the crawl was running (a header finishing its conversion, or an edit) or when the crawl preview was opened again mid-crawl (#179). The characters VDS mode reveals now always follow the text and font on screen, as on the website and in the Android app. This fix comes with the next iOS store release. Thank you to GitHub user @IcyNylon for reporting this issue.

- Add "scroll only" crawls to the Text Crawl Generator (#181), so the alert can scroll in a bar over your own video or picture instead of a full alert screen. The crawl bar now has its own section and its own color (it used to share the Background Color; saved settings keep the color they had). It works over a Custom Video Background as before, and now over a Custom Image Background too when "Draw a crawl bar over the image" is checked. Two new bar positions, "Top, inside the title-safe area" and "Bottom, inside the title-safe area", keep the bar 10% in from the edges of the picture, like the black box an EASyPLUS draws when it only scrolls. The bar now also stops at the Crawl Inset, and the text is cut off where the bar ends. The new "EASyPLUS Scroll Only" built-in style sets all of this up with the STV5730A font, white text and a black title-safe bar; pick your video afterwards. Text in a crawl bar is now centered on the letters themselves, so fonts like STV5730A sit in the middle of the bar instead of above it. The Android and iOS apps get the new bar settings, positions and built-in style with their next store release. Generic cable box scrolls (iGuide, FiOS, Motorola) will come in a later update. Thank you to GitHub user @InternOfCEOs for suggesting this addition.

- The TTS voice lists in the Encoder and Audio Splicer (and the Encoder's DASDEC Spanish voice) are now a searchable list sorted in two tiers: "WASM / Local" voices that run in your browser (Piper, NanoTTS, Speechify, AcuVoice, eSpeak NG, and the iOS voices in the iOS app), then "Web" voices from the TTS server, each grouped by engine (VoiceText/NeoSpeech, Balabolka/SAPI, DECtalk, Festvox, Loquendo, Cepstral, EMNet, IBM ViaVoice ECI and IBM Watson). Type part of a voice, engine or language to narrow the list down; the chosen voice shows with its engine, like "Loquendo: Loquendo Dave". Speechify voices are listed once each, and their 16 kHz and CRS mode (Speechify 2 unit selection) versions are now two checkboxes under the list, so you can mix and match them instead of picking from a separate entry for every combination; a box is greyed out when the voice does not have it, and your choice carries over to the next Speechify voice that has it. Saved settings and projects keep the voice they had. The Android and iOS apps get the same grouped, searchable list and the two Speechify switches with their next store release.

- Add "TTS-ready output (BMH formatting)" to the VTEC/AWIPS Product Normalizer. It formats the normalized text the way NOAA Weather Radio's text reaches VT Paul, based on the Broadcast Message Handler in the AWIPS 19.3.1 release and on NWRWAVES, the step that prepares text for it. First the NWRWAVES clean-up: ellipses become commas ("STORMS...SOME SEVERE" is read "Storms, some severe"), a double period ends a sentence, the dots in front of headlines and lines go, bullets and parentheses go, a second time zone is read with "or" ("10:00 PM CDT, or 11:00 PM EDT"), "1030 PM" becomes "10:30 PM", "I-35" becomes "Interstate 35", phone numbers are read digit by digit, and number ranges like "60-70" are read "60 to 70" (NWRWAVES itself spells every range out digit by digit, which reads wind speeds badly). Then the BMH's own step joins the lines and capitalizes every word, the way the BMH does so the voice does not see a message in all capitals ("Tornado Warning Until 5:30 Pm"). The normalizer also reads message files in the BMH input format (from "ESC a" to "ESC b"), checking the header the way the BMH does and reporting the same errors, and uses their text as it is. The Encoder's existing "TTS-ready output" switch for VT Paul now includes the NWRWAVES clean-up too, so a headline like "...TORNADO WARNING..." no longer comes out as "tornado Warning". The Android and iOS apps get the switch with their next store release, and the iOS app's normalizer no longer fails on text with tabs or other control characters.

- Fix the VTEC/AWIPS Product Normalizer reading a forecast product's header aloud. A Zone Forecast Product, Area Forecast Discussion or Regional Weather Summary started with its sequence number and title ("037. Zone forecast for se South Dakota/nw Iowa/sw Minnesota National Weather Service sioux falls sd 3:57 AM thu aug 5 2010."), because a title like "ZONE FORECAST FOR ..." or "Area Forecast Discussion" was not recognized; any title line followed by the "National Weather Service ..." line is now treated as the header, and the product's sequence number and control characters (as in text copied from the Iowa Environmental Mesonet) are dropped. The "Including the cities of ..." line at the top of each zone segment is now skipped in mixed-case products as well, as it already was in all-capital ones, so a zone forecast, advisory or Special Weather Statement starts with the forecast itself. The Android and iOS apps pick this up automatically via over-the-air updates.

- Fix a long list of product conversion problems in the VTEC/AWIPS Product Normalizer, found by running about a hundred products of 40 types from three eras (pre-VTEC 2003-2005, CRS-era 2010-2012, and today's mixed-case products) through it:
  - Flood warnings, flood statements and hurricane local statements whose overview ends in "&&" before the first zone now read the warning itself (the river, the flooding and the timing), not just the overview.
  - Special marine warnings whose area list sits after a blank line, or whose event bullet reads "SPECIAL MARINE WARNING OUT TO ...", no longer come out as "has issued a until 12:30 AM".
  - A second time zone ("UNTIL 730 AM CDT/830 AM EDT/") is no longer read out.
  - Civil emergency, child abduction, evacuation, local area emergency, fire warning and tsunami messages no longer read the relaying agency, "Relayed by National Weather Service ...", the issue time or the "TO - / FROM - / SUBJ -" memo lines.
  - Cancellations and expirations now say what ended ("Wind advisory will expire at 5 PM this afternoon."); flood statements and mixed-case severe weather statements read their headlines like the all-capital ones always did; and old flood products that open with "...THE NATIONAL WEATHER SERVICE ... HAS ISSUED A FLOOD WARNING FOR..." read that sentence.
  - SHEF data blocks (.BR ... .END), column tables (spring flood outlooks, river stage tables), section underlines, "**" markers and lines starting with ":" are no longer read as strings of numbers and symbols, and "- " list items are read as sentences.
  - Mixed-case products keep their own capitals, so place names, months, road names and acronyms read right ("Poweshiek", "Attu", "March", "Hwy E49", "SE 6th St", "RIEMA", "NOAA"), while words written in capitals for emphasis ("TRAVEL", "LIFE THREATENING") are read normally.
  - "10:00 PM CDT" no longer becomes "10:0 PM"; "midnight CDT" and "noon CDT" drop the zone like other times; a 24-hour "At 1303" is read "At 1:03 PM"; "has issued a Extreme Wind Warning" now reads "an"; two-column county lists in watch notifications read "Emmet and Palo Alto"; nautical miles are read out in mixed-case products; and a sentence repeated word for word (a watch synopsis and its segment) is read once.
  - In TTS-ready output, "2-1-1" is no longer read as a range.

  The Android and iOS apps pick these up automatically via over-the-air updates.

- Make the VTEC/AWIPS Product Normalizer read CRS-era products the way NOAA Weather Radio read them, checked against 1,232 archived NWR broadcasts from 2004 to 2016 and the products they were read from:
  - Table products are now read as sentences instead of strings of numbers and commas, worded like the radio's own formatters: daily climate reports ("Today's high temperature was 94 degrees at 3:42 PM. The normal high is 91, and the record high is 105 degrees, set in 1934."), monthly climate reports, regional temperature and precipitation tables ("At Flagstaff, the high was 58 and the low was 45, with 0.21 inches of precipitation."), weather roundups ("It was cloudy, with a temperature of 75 at Bloomington and 78 at Peoria.") and daily river and lake level tables. Fire weather forecasts read their synopsis and skip the table, as the radio did.
  - Marine and forecast shorthand is read out: "SW WINDS 10 TO 15 KT. SEAS 1 FT" is now "southwest winds 10 to 15 knots. Seas 1 foot", and the same goes for TSTMS, VSBY, PRES, MON through FRI and positions like "39N 145W". "WILL MOVE NE AND INLAND" no longer becomes "move, Nebraska and inland".
  - Titles ending in "...UPDATED" or "...CORRECTED", issue times with a one- or two-digit hour ("9 AM PST SUN NOV 7 2004") and short product IDs like "GLFLE" are no longer read aloud at the start of the product.

  The Android and iOS apps pick these up automatically via over-the-air updates.

- Audacity macros can now use Nyquist plug-ins (.ny files). Any Nyquist plug-in in the plug-in folder is listed under its effect name and runs in Audacity 2.4.2's own Nyquist interpreter, built for the browser, with the same variables, track and selection information and parameter handling Audacity gives it, so a macro line like "AutomaticGainControl:mix=\"25\" prefilter=\"Music\"" behaves as it does in Audacity. It runs in the background without freezing the page, Cancel stops it, and its progress is shown while it runs the way Audacity counts it: reading the audio fills the first half of the bar and writing the result the second half. Two plug-ins come with it: Automatic Gain Control, used by the new "XJ - PEP phone line v2b" macro, and Speechify Rate. In the Audio Splicer, each Nyquist plug-in can also be used on its own: it has its own entry under "Nyquist effects" in the Macro list, which runs it with its default settings, and in the Macro Chain Editor's list of available effects, where its settings can be changed in the parameters box like the built-in effects ("Speechify Rate" starts as rate="75" guard="Kept at natural length (Speechify)" source="Speechify Tom" cutoff="150"). A plug-in that only shows a message or returns labels leaves the audio unchanged, and one that fails leaves the audio as it was and notes the error in the log. Plug-ins cannot read or write sound files or run other Audacity commands (AUD-DO). The Android and iOS apps pick this up automatically via over-the-air updates.

- Fix the Audio Splicer forgetting the text-to-speech voice and going back to Piper Joe every time the page loaded. The voice was only saved along with a project that had audio in it, and it was put back before the online and Speechify voice lists had finished loading, so a voice from those lists could never be selected again. The last voice you pick is now remembered on its own, with or without a project, and is selected as soon as its list has loaded, including Speechify's 16 kHz and CRS mode boxes. A voice you pick while the lists are still loading is kept.

- Fix the Phoneme Converter/Generator mispronouncing local place names such as Pottawattamie, Tekamah, Beatrice, Pickrell, Saunders, Saline and Louisville. Their pronunciations moved into the NOAA Weather Radio pronunciation dictionaries in November, but the converter only read the national one, so it guessed them from their spelling instead ("Pottawattamie" came out as "pott-a-watt-TAY-mie"). The converter now looks words up in every forecast office and transmitter dictionary as well, about 570 words in all: the national dictionary still comes first, and when offices disagree on a word, the pronunciation most of them use is taken. Words added to any of those dictionaries now show up in the converter with no other change, in both directions (Phoneme to Word now turns \![.1pa.0tx.0wa.0tx.0mi] back into "pottawattamie"). The Android and iOS apps pick this up automatically via over-the-air updates.

- Add Speechify's SPR (Symbolic Phonetic Representation) format to the Phoneme Converter/Generator, as "Speechify (SPR)" in all three modes. Word to Phoneme writes it ready to paste into text for a Speechify voice ("tornado" becomes \![.0tcr.1ne.2do]), with each syllable marked by a period and its stress, and the consonants between two vowels split the way English syllables split ("extra" is .1Ek.0strH). Phoneme to Word and Cross-Mode read it in the \![...] form, as a bare string like .1hE.0lo, and in the looser forms the National Weather Service's 2002 Speechify dictionary uses, such as \![1klWDi] with no syllable marks; SPR is recognized automatically, so it is not confused with Balabolka or VTML input. "All Backends" output now has an SPR line as well. The Android and iOS apps pick this up automatically via over-the-air updates.

- Every VST and LADSPA plug-in in the plug-in folder can now be used on its own in the Audio Splicer, not just inside a macro. All 325 are listed under "VST plugins" in the Macro list and in the Macro Chain Editor's list of available effects. Picking a VST or Nyquist effect in the Macro list opens a settings box under Master Effects with that effect's own settings: a slider and number box for each VST parameter with the plug-in's own reading next to it (AllPassPhase's Frequency shows 700 at its default and 10046 at 0.9), and labelled sliders, number boxes, drop-down lists and text boxes for Nyquist controls, with their units. A number typed outside a setting's range is moved to the nearest limit, and a note under the settings says so ("Speaking rate goes from 33 to 300, so 30 was changed to 33."); a whole-number setting given a fraction is rounded the same way, and a box left empty keeps its last value. Preview, the Master waveform and export use those settings and are rendered again whenever one changes, Reset to Defaults puts the plug-in's own defaults back, and the settings are saved with the project, kept for each effect when switching between them, and undone with Undo. The two LADSPA plug-ins can't list their settings, so they get a single parameters box instead, which runs them at their defaults when left empty. When a VST is added to a chain, its parameters box is filled in with the plug-in's own settings, read from the plug-in itself and written the way Audacity 2.4.2 writes them in a macro (AllPassPhase starts as Frequency="0.51310003" Intensity="0.5" Mix="1" Q="0.5"), so they can be changed before running it; the two LADSPA plug-ins start with an empty box, which runs them at their defaults. A plug-in added to the plug-in folder now shows up in both lists without any other change. The chain editor's list of Audacity built-in effects now comes from the macro engine, next to the code that runs them, instead of a second copy kept in the Splicer.

- Fix CI taking a while and some bad tests in the interim.

---

2026-11-21:

- Add different audio save options to the Encoder, Decoder, and Splicer (#175). Under "Saved audio file", pick the format (WAV 16-bit, 24-bit or 32-bit float, FLAC 16-bit or 24-bit, MP3, and Opus or AAC where your browser can encode them), the bitrate for MP3 (24-320 kbps), Opus (12-256 kbps) and AAC, mono or stereo, and the sample rate (48 kHz down to 8 kHz, or Original: 44.1 kHz, or the ENDEC's rate when "Emulate ENDEC Sample Rate" is on). The Encoder now saves 16-bit mono WAV by default, half the size of the old 32-bit files at the same volume, and a one-minute alert as a 64 kbps MP3 is under half a megabyte. If a format cannot be saved at the chosen rate (MP3 at a 5000 Hz ENDEC rate, for example), it is saved at the nearest rate that works and the status says so. Every format and bitrate offered was checked by decoding the saved file back to the same SAME header. The Encoder, the Decoder's recordings and the Audio Splicer now share one audio exporter, so they offer the same formats, and the Splicer gains AAC and the lower bitrates; the Decoder has a matching "Recording format" for saved recordings. The Splicer's "Export WAV" buttons are now "Export Audio". The Android and iOS apps get the Encoder's "Saved audio file" options and the Decoder's "Recording format" with their next release, listing only the formats the app can encode on the device. Thank you to GitHub user @itsmewilliam12 for suggesting this change.

- The Decoder, Encoder and Audio Splicer now load audio through one shared loader that reads the sound of video files too (MP4, MOV, WebM, MKV and more), plus WAV files at any sample rate and RF64 WAVs, falling back to reading the file's container when the browser's own decoder cannot open it. The Decoder's "Upload Audio File" button is now "Load Audio or Video File", and its custom alert sounds can come from video files as well now, too.

- Every file picker on the site now works the same way: a "Choose file…" button that shows the chosen file's name, and you can drop a file onto it (or onto buttons like the Decoder's "Load Audio or Video File"). The same kind of file accepts the same file types everywhere, across the Decoder, Encoder, Audio Splicer, Text Crawl Generator (fonts, background images and videos, presets), WarnGen (polygon imports, radar files and color tables) and the Muxer. Soon, the Android and iOS apps' file pickers will use the same lists, so their audio pickers (including the Decoder's) will accept video files too.

- The Text Crawl Generator accepts an animated GIF as a background video. It is turned into a video when you choose it, so it previews, loops and exports like any other background video. The Android and iOS apps play GIF backgrounds in their preview with their next store release.

- Fix the Decoder reading alerts from SAGE 3644 (DIGITAL) ENDECs as a SAGE 1822 (ANALOG), and make the SAME Encoder's "SAGE 3644/DIGITAL" ENDEC mode sound like a more current 3644. This is based on my personal SAGE 3644 unit: I pulled its firmware directly and disassembled it to see exactly what it sends. With DSP firmware 1.30 or newer (mine reports DSP version 1.33C), a 3644 sends each header and EOM burst as the 16-byte preamble, the message and two FF bytes, with about 1.014 seconds of silence between bursts; with DSP firmware 1.29 or older, it ends each burst with three FF bytes instead. The Encoder used to add a 0x00 byte before the first burst and an extra preamble byte before the others, which a 3644 never sends, and ended each burst with three FF bytes and a 1-second gap; it now matches the unit, and the "SAGE 3644/DIGITAL (Legacy)" mode keeps the old sound. The Decoder now reads two or more FF bytes after the message as a 3644, and recognizes a 1822 by its single FF byte or the mark bits it sends before the preamble, so recordings of real 3644s are no longer mistaken for a 1822. Checked against recordings of my 3644 and of the November 2026 National Periodic Test as relayed by KISO-FM and KQKQ-FM right here in Omaha. The Android and iOS apps pick this change up automatically via over-the-air updates. Thank you to Discord user @neptunewx for reporting the 1822/3644 difference issue, and for inspiring me to dig into the 3644 firmware and discover the DSP version/feature differences.

---

2026-11-20:

- Apologies for the (quite long) delay in releasing this round of updates. I was busy with other projects, real life matters, and recently moved to a new Operating System (2026 truly is the year of the Linux Desktop!) and had to take a break from EAS Tools for a while. This update is mainly focused on bug fixes and minor improvements, but there are some new features as well. Thank you to everyone who has been patient and understanding during this time. Now, on to the notes for this release.

- Fix the Text Crawl's VDS mode leaving a gap at the right edge but not the left. Characters now pop in as soon as they fit inside the crawl and pop out as soon as they start to leave it, so the text reaches both edges; a crawl inset still moves both edges in. The "VDS Frame Delay" setting, which only made that right-hand gap, is gone. Previews, GIF and video exports, and the Android and iOS apps all behave the same way as of the release submitted to the app stores on November 20, 2026.

- WarnGen: Added right-click to delete. In "Click whole areas" mode, right-click a selected county or zone to take it out of the selection; in "Draw polygon" mode, right-click inside the polygon to delete it. Right-clicks are ignored while you are drawing a polygon or using the map's edit and delete tools. Thanks to GitHub user @InternOfCEOs for suggesting this change.

- Add Trilithic EASyCAP alert screens to the Text Crawl Generator, under Premade/Common Background Images. "Trilithic EASyCAP" is the analog 640x480 screen: white bold Sans text on the EASyCAP's default blue, with the title ("Emergency Alert System"), the event name, and the alert worded the way the EASyCAP words it (for example "An EAS Participant has issued a Required Weekly Test for All of Maryland. Effective until July 10, 03:15 AM EDT.", county alerts read "for the following Pennsylvania counties: Bucks, Montgomery.", and the sender ID follows the effective time). Text wraps where a real unit wraps it, long alerts split into pages marked "- 1 of 3 -", and each page stays up for its characters at the set speed (12 characters per second by default). The settings match the EASyCAP's Video Output Configuration: title text, show event text, page numbers at the bottom or top, font (Sans, Serif or Monospace), speed and background color; Repetitions sets how many times the alert repeats. "Trilithic EASyCAP (SDI)" adds the SDI output's display modes (480i, 720p, 1080i) and its crawl, which scrolls the alert on one of 12 rows at speed 1-10 while the title stays on screen. The Android and iOS apps have both screens and their settings as of the release submitted to the app stores on November 20, 2026. Thank you to Discord user @unixproto for suggesting this addition.

- Add a DASDEC alert language option to the SAME Encoder. With the ENDEC mode set to Monroe Electronics DASDEC, pick "English, then Spanish" to have the alert read in Spanish after the English message, or "Spanish only" to read it in Spanish instead. The Spanish part is worded exactly the way a DASDEC words an alert in Spanish (for example "El Servicio Meteorologico Nacional Ha Publicado UN AVISO DE TORNADO Para Los Siguientes Condados: ..."), using a translator rebuilt from DASDEC firmware 3.1 and checked against 473 alerts from a real DASDEC. Choose the Spanish voice next to it: eSpeak NG (Latin America), VT Violeta, or Speechify Javier or Paulina. The official Spanish DASDEC voice will be added to the TTS service soon ("Cepstral Miguel"). The Android and iOS apps have the option too as of the release submitted to the app stores on November 20, 2026. Thank you to Discord user @wsottc for requesting this addition.

- Add a "TTS-ready output (BMH formatting)" option for VT Paul, next to the NWS pronunciation settings in the SAME Encoder and Audio Splicer. When it is on, the text is formatted the way the NWS Broadcast Message Handler (BMH) formats a product before the voice reads it: bullets and line breaks are removed, every word is capitalized, and punctuation-only fragments are dropped. Only the text changes, and the formatting is applied before the pronunciation dictionary, as BMH does. It works with or without the NWS pronunciations, and "Preview replacements" shows the result. It is off by default, and the Android and iOS apps have it too as of the release submitted to the app stores on November 20, 2026. Thank you to GitHub user @InternOfCEOs for suggesting this addition.

- Put an AWIPS product's normalized text in the SAME Encoder's TTS message (#168). When you paste a product into the header box, or send one from WarnGen, the Encoder now also runs the Product Normalizer on it and puts the result in the TTS message. Turn off "Put a pasted AWIPS product's normalized text in the TTS message" under the header box to keep your own message. The Android and iOS apps do the same from Import Header (and WarnGen) as of the release submitted to the app stores on November 20, 2026. Thank you to GitHub user @GreatLordBug for suggesting this.

- Fix the Audio Splicer jumping a clip to the end of the track (near the 2 minute mark) when it was dragged or nudged a little to the right into the clip next to it (#172). A small drag now moves the clip a small amount; clips after it shift later just enough to make room, so you can add silence between TTS clips, and dragging back works without the clip being flush with its neighbor. Thank you to GitHub user @avhub120 for reporting this bug.

- WarnGen now draws Alaska, Hawaii and the territories where they really are, instead of in boxes moved next to the lower 48 (#171). The old boxes overlapped real states: Guam and the Northern Mariana Islands sat over Arizona and Utah, so a polygon over Tucson or Phoenix could print Guam or Marianas coordinates in its LAT...LON, and Alaska and Hawaii roads floated over empty map. Every layer (counties, zones, cities, roads, rivers, lakes, time zones, radar) is now at its true location, the Aleutians, Guam and the Marianas run continuously across the 180th meridian, and LAT...LON, storm motion and exports print real coordinates. "All US" now shows the lower 48; pick an office to go to Alaska, Hawaii, Puerto Rico, Guam or American Samoa. A session saved by the old map is moved to the real location the first time it opens. This reaches the Android and iOS apps with their next release; until then they keep the old map. Thank you to GitHub user @InternOfCEOs for reporting this bug.

- Fix the Text Crawl's "VDS (VDSwiss, VDS mode on)" style not switching to the VDSwiss font after VDSwiss was updated to V1.2. Settings, presets and custom screens saved with the old VDSwiss font now load it too, instead of switching to User Upload.

- Fix the Browser E2E CI job failing after Rust 1.100 moved where Cargo puts test binaries. Also move three crates only the tests use to dev-dependencies, which clears Cargo's new unused-dependency warnings.

---

2026-11-07:

- Fix events whose names don't end in a word like "Warning", "Watch" or "Emergency" showing an Unknown severity in the Decoder (#167). Blue Alerts (BLU) and Missing and Endangered Persons (MEP) are now warnings; Network Message Notifications (NMN), Administrative Messages (ADR), Daily Check Messages (ADM), 911 Telephone Outage Messages (TOM) and the transmitter status codes (TXB, TXF, TXO, TXP) are now advisories. The same severities choose the alarm sound and the Text Crawl screens' warning/watch colors, and the Android and iOS apps pick them up automatically. Thank you to GitHub user @InternOfCEOs for reporting this bug.

- Fix CI not caching the Quality gate Rust crates. Also fix the E2E caching, again.

---

2026-11-06:

- Fix what is considered a valid SAME header to be both more consistent in each tool, and more valid/in-line with the SAME/FCC Part 11 specification. Thank you to Discord user @_tru3 for reporting this issue.

- Add an "Alert text style" option to the Decoder (#165). The human-readable text in each alert's details can now be worded like a DASDEC (v1 or II), Trilithic EASyPLUS, SAGE, TFT, HollyAnne, Gorman-Redlich or Burk ENDEC, or as a mock NWS/AWIPS-style headline for weather (WXR) alerts ("The National Weather Service in Chicago has issued a * Tornado Warning for... Cook County in northeastern Illinois... * Until 530 PM CDT."), with the office taken from the sender ID and the Storm Prediction Center named for national watches. The NWS style is a mock built from the SAME header, not an official product. The default stays the plain wording, and your choice is remembered with the other Decoder options. Office names match what WarnGen prints ("The National Weather Service in the Quad Cities"). The option is in the Android and iOS apps' Decoder too as of the release submitted to the app stores on November 20, 2026. Thank you to GitHub user @InternOfCEOs for suggesting this change.

- Add an optional message time limit to the SAME Encoder (#159). Real ENDECs usually stop a message at 2 minutes and send the EOM tones even if the voice message is still going; turn on "Cut the voice message off at a time limit" under Message Time Limit to do the same. The limit counts from the end of the attention signal, defaults to 120 seconds and can be set from 1 to 600 seconds. It is off by default and will be added in the Android and iOS apps too soon. Thank you to GitHub user @GreatLordBug for asking for this change.

- Add custom location codes to the SAME Encoder. Like custom event codes, you can save a 5-digit state + county code with a name (for example 17999, "Springfield Township, IL"); the Encoder lists it in its location table and search, and the Decoder, Text Crawl and E2T text show your name instead of "FIPS Code". The Region picker still sets the first header digit. Codes stay in your browser, and the Android and iOS apps will have the same editor in their location picker. Thank you to Discord user @trainzman2422 for suggesting this.

- Add two TTS helpers to the SAME Encoder (#165). "Pick a matching voice when the ENDEC or originator changes" chooses NanoTTS for EASyCAP, VT Paul for the NWS ENDECs, Speechify Tom for CRS, Festvox Kal for DASDEC and Loquendo Dave for the SAGE 3644; other ENDECs get VT Paul for weather alerts and Festvox Kal otherwise. It is off by default. "Use the alert's text" fills the message with the header's text, worded like the selected ENDEC. Thank you to GitHub user @InternOfCEOs for requesting this change.

- Add the Trilithic PSC-902 (Texscan-MSI) screen to the Text Crawl (#164). Pick "Trilithic PSC-902 (Texscan-MSI)" as a pre-made background or built-in style for the blue "EMERGENCY ALERT SYSTEM" screen, with the event name in large letters and a crawl band that is green for tests, red for warnings and orange for watches. Its font, "Texscan PSC-902", is rebuilt pixel for pixel from a similar character generator's font ROM, with the few letters the PSC-902 drew differently corrected from off-air footage. It will be coming to the Android and iOS apps soon, too. Thank you to GitHub user @itsmewilliam12 for suggesting this change.

- Fix a Flood Watch (and other watch) in WarnGen showing an empty "WHEN" line when its saved Valid from / Until times had already passed (#165). The line now shows a fill-in, the status line explains why, and a new WHEN box lets you type your own. Thank you to GitHub user @InternOfCEOs for reporting this bug.

- Fix more CI issues.

---

2026-11-03:

- Re-do the automatic NWS pronunciations modal slightly. The modal is rearranged to put the submission process front and center, and I added some breaks and headings for flow.

- Add an option to de-select radio buttons in WarnGen. This allows users to clear their selection of a radio button in the WarnGen tool, providing more flexibility and control over the alert generation process. Just click the selected radio button again to de-select it. This change improves the user experience and allows for more accurate and relevant alert generation.

- Update built-in NWR pronunciations for the VT Paul voice.

- Some minor E2E test suite updates.

---

2026-11-01:

- Add automatic NWS pronunciations for the VT Paul voice (#158). Picking Paul in the SAME Encoder or Audio Splicer now applies the NWS national dictionary, and you can choose your forecast office or NOAA Weather Radio transmitter in a searchable list to get its pronunciations, speed, and comma/period pauses too. You can add your own pronunciations, preview exactly what will be sent, and suggest pronunciations for everyone; suggestions are anonymous and reviewed before they are published. The office and transmitter lists start from the VoiceText phoneme guide PDF. Thank you to GitHub user @InternOfCEOs for suggesting this change.

- Add/update SAME Marine FIPS codes. This adds a number of new FIPS codes for marine areas, which should help users generate more accurate and relevant alerts for marine areas. Thank you to Discord user @anamateurnoob for suggesting this change and providing the necessary information to update the FIPS codes.

- Accept invalid location codes in the encoder. This change allows users to generate alerts with invalid location codes, which can be useful for testing or for generating alerts for areas that do not have valid location codes. Thank you (again) to Discord user @anamateurnoob for reporting this issue with the above change and providing feedback on how to improve the encoder's handling of invalid location codes.

- Add a multi-view option to EAS Tools. This allows you (on web only at the moment) to open multiple tools in a single view, allowing you to work with multiple tools at once without having to switch between tabs or windows. This change improves the workflow and efficiency of using EAS Tools, especially for users who need to work with multiple tools simultaneously. Thank you to GitHub user @GreatLordBug for suggesting this change.

- Allow creation and storage of custom SAME event codes. This allows users to create their own custom SAME event codes, which can be useful for generating alerts for events that do not have predefined event codes in the SAME specification. The custom event codes can be stored and reused in future alerts, providing users with more flexibility and control over the alert generation process. Thank you to GitHub user @InternOfCEOs for suggesting this change.

- Add a selectable native or distroless-container runner for the Rust E2E suite.
  CI now exercises the non-root Chromium image instead of depending on a
  separately installed browser.

- Add a separate `chromium-headless-shell` image and a
  `make e2e-container-headless-shell` compatibility alias.

- Promote `chromium-headless-shell` to the primary container image and retain an
  explicit `eas-tools-e2e:full-chromium` compatibility image target.

- Make E2E runner selection automatic for normal development commands: use a
  usable native Chromium when present, otherwise select the Docker-compatible
  container runner, reusing an existing local image when possible. Explicit
  `native` and `container` overrides remain available.

- CI updates.

- Updates to the tag handling for VTML/Balabolka. Any unquoted options are now auto-quoted for you, so the voices do not read the tag aloud. Thank you to Discord user @pringlezgameing for reporting this issue.

- Fix a bug regarding cache invalidation on the VT Paul pronunciation dictionary. This change ensures that the pronunciation dictionary is properly updated and invalidated when changes are made, preventing issues with outdated or incorrect pronunciations/speeds/etc. being used in the encoder or splicer tools.

- Add `rustfmt`, `cargo check`, and warning-denied Clippy gates to the Rust E2E
  suite, and run them before its browser tests locally and in CI.

- Enforce 90% line coverage for the deterministic Rust E2E support modules with
  `cargo llvm-cov`, backed by focused image, server, runner, and orchestration tests.

---

2026-10-30:

- Merge PR #154. This adds more agentic guidance for the EAS Tools repository, which should help autonomous coding agents like Claude Code to better understand the purpose and structure of the repository, and to make more informed decisions when working with the code. Thank you to GitHub user @seasonal-currency for suggesting this change and working on the PR for it.

- Un-gitignore and enable the e2e-rs suite. This goes hand-in-hand with the above PR, and allows for more comprehensive testing of the EAS Tools codebase, ensuring that any changes made to the code do not introduce new bugs or issues. The e2e-rs suite is a set of end-to-end tests that simulate real-world usage scenarios, and it helps to ensure that the tools work as expected in a variety of situations.

- Add missing text fixtures for e2e-rs tests. This ensures that the e2e-rs tests have all the necessary data to run correctly, and it helps to ensure that the tests are comprehensive and accurate.

- Some more fixes to the markdown doc generation script from PR #156.

- MORE e2e test fixes for CI.

---

2026-10-29:

- Redesign WarnGen a slight bit to be more in-line with the other tool styles on EAS Tools. Thanks to GitHub user @seasonal-currency for suggesting this change and making PR #153 for it, as it was long overdue. Enjoy!

- Update README with similar changes from PR #153/issue #151.

- Fix issue #149. Thanks to GitHub user @itsmewilliam12 for reporting this issue.

- Fix an iOS related scrolling bug in the new Splicer tool version.

- VERY SMALL follow-up to the above scroll bug fix.

---

2026-10-27:

- Fix some bugs in the ENDEC detection logic for the decoder tool, which should improve the accuracy and reliability of the decoding process. Specifically, an 1822 is now properly distinguished from a 3644, for example. As well, the ENDEC sample rate now properly passes between tools. Thank you to GitHub user @IcyNylon for reporting this issue via their (well intended, but not merged) PR #146. The issue was still valid and I was able to fix it in this update.

- Fix issue #147 where iOS users were not able to download and use audio assets within EAS Tools due to an upstream Capacitor handling issue. Specifically, the Trilithic "pop" and the Pelmorex/Alert Ready tone among a few other files were not able to be downloaded and used in the tools. This has been resolved with some changes to the way the assets are handled in the JavaScript code. Thanks to GitHub user @GameXpert97 for reporting this issue and providing helpful screenshots that showed the problem more precisely.

---

2026-10-26:

- The Splicer is now redone and much more like Audacity in some regards. It now has a proper waveform display, and the ability to select a portion of the audio to apply effects to. The waveform display is interactive, allowing users to zoom in and out, and to select specific portions of the audio for editing. The splicer tool now also supports multiple tracks, allowing users to layer audio files on top of each other for more complex audio processing. This change provides users with a more powerful and flexible audio editing experience, similar to what they would find in a dedicated audio editing application like Audacity or Wavacity in a browser. Thanks to user @jakescooty for suggesting this change, as it was a long time coming and I finally got the time to implement it and test it fully before deploying it. Enjoy!

- Fix GitHub issues #129, #133, #137, #138, #141, #142, #143, and #144. Thank you to everyone who reported these various issues with EAS Tools.

- Add a "Send To..." button for most tools. This allows you to switch between tools more easily, and to send the output of one tool to another tool for further processing. For example, you can now generate a SAME message in the encoder, and then send it directly to the splicer for further editing, or to the decoder for testing. This change improves the workflow between tools and allows users to more easily create complex audio projects using multiple tools in EAS Tools.

- Update spfy wasm build to version 2026.10.26.

- NOTE to native app users: The native apps will be updated to version 3.7.0 some time in the next few days, which will include all of the changes made in this update, hopefully including a native port/version of the Splicer tool. Please be patient as the app store review process can take some time.

- Some more small JS changes to help augment 3.7.0 rollout.

---

2026-10-17:

- Update TTS voice list page to include the most current version of the VoiceText voices. Thanks to GitHub user @jakescooty for reminding me to update the list, as it was using the incorrect versions.

- Update highway information for WarnGen. This mainly removes some erroneous entries that were found after testing.

---

2026-10-16:

- Implement the suggestions in GitHub issue #126, which include adding searching of WarnGen office and templates, searching of counties in the encoder, and the option to save generated radar images locally as a PNG or SVG. Added more DASDEC screen variants and made it more accurate to real hardware. Thanks to GitHub user @InternOfCEOs for suggesting these changes.

- Also tackle issue #131, meaning that pre-roll and post-roll audio options are now available in the encoder. Again, thank you to GitHub user @InternOfCEOs for suggesting this change.

- Update spfy wasm build to version 2026.10.15.

- Add native handling of some Audacity plugins that were previously handled by DLLs. This change improves the performance and reliability of the audio splicer tool, as it allows for more efficient processing of audio files and reduces the likelihood of the macro taking longer than usual to complete. The following Audacity plugins are now handled natively:
  - mda Combo
  - mda Degrade
  - mda De-ess
  - mda Overdrive
  - mda TalkBox
  - Airwindows Silhouette
  - Airwindows DustBunny
  - Airwindows DeRez
  - Airwindows uLawEncode
  - Airwindows uLawDecode
  - Steve Harris' chebstortion

- WarnGen now has more mapping layers. Thanks to Discord user ectransit for the suggestion. You can now choose to include or exclude the following layers when making a WarnGen alert (to help place the alert "in context" with the surrounding area):
  - Satellite imagery
  - State lines
  - CWA lines
  - County names
  - City locations
  - Interstates
  - Highways
  - Time zones
  - Rivers/Lakes
  - Lat/lon grid

---

2026-10-10:

- Update documentation slightly. Nothing major.

---

2026-10-08:

- Add (a very primitive) NEXRAD radar image generation feature to WarnGen. It's _very_ basic and predictable/generic looking, but it works, and allows users to make "traditional" radar scans for supercell storms/tornados. Credit to @jakescooty for suggesting this feature.

- Add a custom "screen builder" to the Text Crawl Generator. This allows users to create their own custom screens for their text crawls, providing a more personalized and unique experience. Again, thank you to @jakescooty for suggesting this feature.

- Add more control over volume to both the encoder and splicer tools. Essentially, you can now tell the encoder how much to boost or reduce the volume of the announcement audio, and the splicer tool the volume of the input audio for macro input, as well as how much "effect" a macro should have. Credit to @jakescooty and @idk27629 both for suggesting these enhancements.

- Add more TTS demo files to the TTS demo page. This change also updates the current (fallback) voice list to be current.

- Fix a bug where macros would get stuck in rare instances, on mobile devices especially with more limited processing power. There is also now the ability to cancel a macro during processing, which should help with this issue alongside improved error handling. Thanks to Discord user mrekrap for reporting this issue.

- Add a "update" banner to the bottom footer of the site, which will appear when a new (code) version of EAS Tools is available. This banner is just a fancier "refresh the page" button, but it should help users know when a new version of the EAS Tools code is available, and to refresh the page to get the latest features and bug fixes, especially if you keep EAS Tools open in a tab for long periods of time. The updater checks every 5 minutes.

---

2026-09-29:

- Update AGENTS.md and README.md to better serve autonomous coding agents like Claude Code when working with this repository. Thank you to GitHub user @seasonal-currency for suggesting this change.

---

2026-09-27:

- Redid WarnGen even more to fix a number of issues regarding the behavior and to add more product types. The templates now include additional product types that were previously missing, such as civil alerts (think Child Abduction Emergencies, Civil Emergency Messages, etc.). Most types of watches have also been added to the templates, including tornado, severe thunderstorm, and winter/tropical weather type watches.

- Add satellite imagery to WarnGen. This allows users to include satellite imagery when generating alerts, providing a more comprehensive and informative experience. The imagery goes up to zoom level 13, and has been tested to work on both web and mobile platforms. The satellite imagery is sourced from a reliable provider (specifically `nationalmap.gov`), and will be updated regularly to ensure that users have access to the most current and accurate images. **Due to the size of the PMTiles file (over 15 GB!), this feature REQUIRES an active Internet connection to use fully.** However, if you wish to obtain a local copy, the full file [is available for download at this link](https://eas.tools/warngen/data/satellite.pmtiles), and you may feel free to download it for your local use. However, please note this file is LARGE, and will take a while to download. It is not included in the GitHub repository, and your local copies must be managed manually/updated as needed as satellite imagery is updated. Updates wil be posted to this changelog when they are made to the images, so you may update your copies at that time. Thank you to both GitHub user @GreatLordBug and Discord user pringlezgameing for suggesting this feature.

- Add support for AR2V radar images. These kinds of files come from UniData NEXRAD, and are available in a public S3 bucket located at `https://unidata-nexrad-level2.s3.amazonaws.com/?list-type=2&prefix=...`. You can use custom (mock) radar imagery or pre-existing radar imagery from the NEXRAD archive. This allows you to upload previous (or fake) storms to generate realistic-looking alerts based on the radar data you have available. The AR2V radar images are processed and displayed fully locally in the browser. Thank you to Discord user nwshouston for suggesting this feature.

- Update almost all documentation pages to reflect the current state of the Tools and their features. This includes updates to the FAQ, TTS documents, and adds a new TTS List page for the current list of available TTS voices and, importantly, **where to download your own, locally hosted, copies** of every single voice on EAS Tools. This helps reduce load on the Web TTS service, and allows for more freedom in how you use the voices. The TTS List page is located [here](https://eas.tools/tts-list.html), and includes links for most voice banks. Some are not hosted due to reasons beyond my control, but as the TTS service is updated, I will continue to add more voices to the list as they become available. There is also a "Wanted Voices" list for voices that are not currently available but are desired by users. If you have any questions or suggestions for improving the TTS List page, please let me know so I can consider them for future updates. Thank you!

- Update CLAUDE.md to be a symlink to AGENTS.md. Thanks to GitHub user @seasonal-currency for suggesting this.

- Add some more SAME event codes from ComLabs EMNet. Thanks to GitHub user @jakescooty for raising this issue.

- Add the ability to override the SAME code sender to be longer than 8 characters in the Text Crawl Generator. Thanks (again) to GitHub user @jakescooty for suggesting this.

- Fix a bug where AWIPS headers were not being validated fully in the encoder. This meant some headers were rejected for an ambiguous reason, and this has been fixed to provide more a more accurate reasoning (most commonly, this was due to the 31 FIPS code limit being exceeded). Thanks to GitHub user @InternOfCEOs for reporting this issue.

---

2026-09-18:

- Add the ability to use custom sounds for the "beep/sound on alert received" feature in the decoder tool. This allows users to select their own audio files to play when an alert is received, providing a more personalized experience. Most audio file types are supported. Files are saved on-device so they will persist across sessions, and the decoder will use the last selected file as the default for future alerts.

- WarnGen is now accessible to visually impaired users who use screen readers. The WarnGen tool has been updated to include full keyboard controls and screen reader support, allowing users to navigate and interact with the tool using only their keyboard and screen reader software. This change improves accessibility for users with visual impairments, ensuring that they can use the WarnGen tool effectively and independently. The documentation has been updated to reflect this, as well as the keyboard controls for the tool. If you have any feedback or suggestions for improving the accessibility of the WarnGen tool, please let me know so I can consider them for future updates. Future updates are already planned in addition to the changes being pushed today. Thanks to [Max Baykowski](https://www.youtube.com/@maxbaykowski) for suggesting this change and providing direct, pre-release/beta feedback on the accessibility improvements.

- Overhaul the decoder logic from the ground up. The decoder's core has been completely rewritten to improve performance, reliability, and accuracy when decoding alerts, using a copy of the decoding logic used by [SeaTTY](https://www.dxsoft.com/en/products/seatty/). This now means that alerts decode more frequently and correctly than ever before, and the logic used is much more sensitive to the AFSK data used in the SAME protocol. If you wish to see how the logic was implemented, you can view the source code for the WebAssembly module used in the decoder tool [here](https://github.com/wagwan-piffting-blud/seatty-same-wasm). Please let me know if you notice any issues with the new decoder logic, as I am always looking to improve it even further.

- Add Atari 800XL screen to the Text Crawl Generator. This screen is now available as an option in the "Premade Backgrounds" dropdown menu, allowing users to select it for their text crawl projects. The Atari 800XL screen is a classic design that was used in many (mock) EAS alertsk and while never used (to my knowledge) in real EAS broadcasts, it is a fun and nostalgic option for users who want to create text crawls that resemble those seen on more retro YouTube channels like [The EAS Experience](https://www.youtube.com/@theEASexperience). Thanks to @jakescooty who suggested this new screen.

- Add some new macros that Claude came up with at my request, on a whim. These macros are based on what it thinks the broadcast chain for the following stations sounds like:

  - KGG68 (Texas)
  - KHB33 (Texas)
  - KJY96 (Oklahoma)
  - KWO39 (Illinois)
  - KXI76 (Georgia)
  - WWG81 (Kentucky)
  - WXJ45 (Colorado)
  - WXL37 (New York)

Let me know if these macros are any good, as I have not tested them personally. They may be good sounding macros, they may not be.

---

2026-09-08:

- This is another VERY big update to EAS Tools, mainly because I combined a lot of smaller updates into one large update so it's easier for me to manage and track. The main focus of this update is on the Text Crawl Generator tool, which has been rebuilt from the ground up. The primary change is that the video/GIF result no longer depends on how fast your computer or phone happens to be. Exports used to be recorded, in real time, off the live preview, which meant the frame rate was whatever your display and machine averaged at the moment, and any hiccup while recording became a dropped or duplicated frame in the file. Both exports are now rendered frame by frame at a fixed frame rate you pick, and every frame is handed to the encoder with an exact timestamp, so a phone produces the same file as a desktop; it just takes longer to get there. The progress bar now also shows an estimated time remaining on web. As well, the crawl preview updates are now **live**, meaning changing a setting takes effect immediately. The "Start Crawl", "Destroy Crawl Instance" buttons have been removed as a direct result of this. The preview WINDOW remains for ease of use. **IMPORTANT NOTE FOR MOBILE APP USERS**: The mobile apps will receive the update automatically and _should_ work just fine, but note they will NOT have certain features still, like live preview updates and the time remaining on exports. These will be added, but need a full store update and approval to get them out, so for now, the mobile apps will just have the new frame-by-frame rendering and the other backend improvements.

- Fixed the Text Crawl Generator's Crawl Width and Crawl Height fields rewriting themselves while you type (this closes issue #99). The crawl canvas needs even dimensions because the GIF and WebM encoders require them, but that rounding was being applied on every keystroke and written straight back into the box: typing a 1 turned it into a 2 before you could type the next digit, and typing 1920 one character at a time came out as 3020. The rounding now happens when you leave the field instead, so you can type any number you like and it settles on the nearest even value once you are done. This only showed up after a crawl had been started, which is why it was easy to miss.

- Add a Speech Volume control alongside Speech Speed and Speech Pitch in both the Encoder and the Audio Splicer. It works exactly like the other two: a slider paired with a number box, -10 to +10, 0 meaning no change, and a Reset button. All three combine freely in any mix, so speed plus volume, or all three at once, nest correctly into whatever markup the selected backend speaks. VoiceText voices get `<vtml_volume value="1-500">`, and are the only backend that can go louder than normal; +10 is five times normal volume. Balabolka, Balcon and Speechify voices get `<volume level="1-100">`, and because SAPI treats 100 as full volume, they can only be made quieter. A positive volume setting on those voices is simply ignored rather than being turned into a tag that does nothing, and the control says so on screen. The volume control is hidden entirely for backends that cannot act on it, including the local eSpeak voices.

- Consolidated the two copies of the Web TTS request code. The Encoder and the Audio Splicer each had their own near-identical version of the same 150 lines: the same request, the same payload decoding, the same response handling, the same fallback for when the service answers with HTML instead of audio. They now share one implementation, with each tool keeping only the part that is genuinely its own. This also fixed a small bug where the Encoder could restore stale announcement text left over from a previous generation.

- Add eSpeak-NG WASM voices to the encoder and splicer. These voices are now available for use in the encoder and splicer tools, providing users with a wider range of TTS options for generating alerts. Though these voices were never _truly_ used in EAS activations, they are still a popular choice for mock makers due to their ease of use and availability. This closes issue #100.

- WarnGen now has a light mode. This allows users to switch between light and dark mode for the WarnGen tool based on their system preferences, providing a more comfortable viewing experience based on their system settings. The light mode is designed to be easy on the eyes and provides a clean, modern look for the WarnGen tool. If you have any feedback or suggestions for improving the light mode, please let me know so I can consider them for future updates.

- Documentation updates across for the TTS portion of the documentation. This page was pretty badly out of date, so I updated it to reflect the current state of the TTS service and the available voices. The documentation now includes information on the new eSpeak-NG WASM voices, as well as updates to the existing voices and their capabilities. If you notice any discrepancies or have any suggestions for improving the TTS documentation, let me know so I can address them ASAP.

- Add number controls to the rate/pitch voice controls for the TTS voices in the encoder/splicer tools. This allows users to adjust the rate and pitch of the TTS voices using a numeric input in addition to the slider, providing more precise control over the voice parameters. The numeric input allows users to enter specific values for rate and pitch, which can be useful for achieving a desired effect or matching a specific voice style (especially helpful for mobile users, where sliders can be a bit finicky).

- Update EASyPLUS pre-made background in the text crawl tool to disable the controls for sizing, which are specified by JavaScript and not are not user-customizable. This change ensures that the EASyPLUS background is displayed correctly and consistently, and locks out the controls so users do not mistakenly think they are changing something they cannot. If there is anything in the update I missed, I am sorry, but I believe this should cover the main changes and improvements made in this update. If you have any questions or feedback about these changes, please let me know so I can address them in even more future updates.

- VERY MINOR extra update to prepare for mobile app version 3.5.0.

---

2026-08-31:

- Add more customizability to the Encoder, specifically relating to delay timings between various aspects of the alert audio. Specifically, this change allows users to independently, or collectively, adjust the delays between:

  - Between the beginning of the audio and the start of the SAME tones
  - Between the header tones and the attention signal
  - Between the attention signal and the voice message (if any)
  - Between the voice message (if any) and the EOM tones
  - Between the EOM tones and the end of the audio

The delay can be anywhere from 0 to 30 seconds (specified in milliseconds), and can be adjusted in increments of 50 milliseconds. This change provides users with more control over the timing of their generated alerts, allowing them to create alerts that sound more natural and realistic. If you have any feedback or suggestions for further improvements to the Encoder's delay settings, please let me know so I can consider them for future updates.

- Add auto-record toggle as well as a "notify on alert received" toggle to the Decoder tool. The auto-record toggle allows users to determine whether to automatically start recording when an alert is received, while the "notify on alert received" toggle allows users to receive the sounds of a BC370CRS weather radio when an alert is received. This change provides users with more control over how they receive and respond to alerts, allowing them to customize their experience based on their preferences and needs. Credits to user [jacklefucksnetwork](https://www.youtube.com/channel/UCxdYMkg8HS1CrFy7k3GtwTg) in the GWES Discord for the very clean sounding BC370CRS weather radio sound effects! The decoder has been slightly restructured looks-wise to accommodate these new toggles, and localStorage settings have been added to remember the user's preferences for these toggles across sessions.

- Update spfy WASM voices to version 2026.08.31.

---

2026-08-25:

- Fixed a large number of WarnGen bugs and anachronisms in the templates raised by users of the tool. Thank you to everyone who reported these issues and provided feedback on the WarnGen templates. Your feedback matters and helps improve the accuracy and reliability of the WarnGen tool for all users. If you notice any further issues or discrepancies in the WarnGen templates, please let me know so I can address them in future updates.

- Add text width adjustment in the Text Crawl Generator. This allows users to adjust the width of the text in their crawls, which can be useful for fitting longer messages into a smaller space or for creating a specific visual effect. This is separate from kerning, which is still available as a separate option. The text width adjustment can be found with the other crawl options in the Text Crawl Generator, and it allows users to choose from a range of 0-200%, with 100% being "baseline/no change". This change provides users with more control over the appearance of their text crawls and allows for greater flexibility in designing their messages.

- Allow AWIPS/VTEC product header strings to be converted to ZCZC strings. This closes issue #55. This allows users to convert AWIPS/VTEC product header strings (which are used in NWS products) into ZCZC strings (which are used in SAME messages). This can be useful for users who want to generate SAME messages based on AWIPS/VTEC product headers, or for users who want to convert existing AWIPS/VTEC product headers into ZCZC strings for use in their own projects.

---

2026-08-23:

- Sorry for the recent lack of updates everyone, I've been busy with the Speechify project, trying to get CRS Mara and CRS Tom out the door. But now that both voices are available, I can get back to EAS Tools and start pushing out some updates again. This update is a big one to make up for said lack of updates, and it includes a number of new features and improvements as always. So, let's get into it!

- Add CRS Mara and CRS Tom to the list of Speechify WASM voices and to the Web TTS service. These voices are now available for use in the encoder and splicer tools, and they provide a more authentic experience for users who want to generate alerts that sound like they were produced by a real CRS unit. The addition of these voices expands the range of TTS options available to users, allowing for more flexibility and creativity in generating alerts. If you notice any issues with the new voices or have any feedback, please let me know so I can address them in future updates. The Mara voice... isn't the greatest quality, but it is the best I could do with the available resources. The Tom voice is much better quality, and should provide a more natural-sounding experience.

- Macro chains! Yes, really. Need I say more? (I will anyways.) Macro chains allow users to apply multiple macros in sequence to a single audio file, creating complex audio effects that would be difficult or impossible to achieve with a single macro. This feature opens up a whole new world of possibilities for audio editing and manipulation, allowing users to create unique and interesting audio effects for their alerts. To use macro chains, simply select the "Macro Chain Editor" option in the audio splicer tool, and then add the desired macros in the order you want them to be applied. The tool will then process the audio file through each macro in sequence, producing a final output that reflects the combined effects of all the selected macros or effects. Audacity built-ins are also supported as options, if you need to apply a certain single effect that isn't a macro in itself. If you have any questions or feedback about macro chains, please let me know so I can improve this feature in future updates. IMPORTANT NOTE: Macro chains are limited to either 10 macros total or 250 "steps" (with each step being a single effect in a macro), whichever comes first. This is to prevent excessive processing times and potential performance issues when applying multiple macros to a single audio file. If you need to apply more than 10 macros or 250 steps, save the audio out and then re-import it to apply more macros in a new chain. These limits should be sufficient for most use cases, but if you have any feedback or suggestions for improving this feature, please let me know.

- Add custom macro support. This allows users to create their own macros using the Audacity macro format, and then use them in the audio splicer tool just like any other macro. Custom macros can be created by writing a simple text file that defines the desired audio processing steps, and then saving it with a .txt extension. Once the custom macro is created, it can be loaded into the audio splicer tool and applied to audio files just like any other macro. This feature provides users with even more flexibility and control over their audio processing, allowing them to create unique and personalized effects for their alerts. This is also helpful if you have a macro that is not already in EAS Tools, but you want to use it in the splicer tool.

- WarnGen updates. The WarnGen tool has been updated to include a number of new, additional product types and follow-up alert types. If you notice a WarnGen template that is either outdated or incorrect, please let me know so I can update it. The templates are based on the most recent versions available in AWIPS CAVE (version 23.4.3), but there may be some discrepancies due to changes in AWIPS CAVE over time, or differences between the template versions used by each individual office. Please let me know if you notice any anachronisms in the templates, and I will update them as soon as possible.

- Some minor Audacity VST/plugin updates have been made to the audio splicer tool, such as changing which VSTs or plugins are loaded/used in the splicer tool, and some minor bug fixes and improvements to the code. MdaOverdrive is now the correct version and runs a bit more "hot" than the previous version, which should provide a more authentic experience for users who want to use this effect in their audio processing. As well, some "dead weight" effects were dropped/archived. On a related note, Allpassphase now runs much faster thanks to a newer version of the plugin being used in the splicer tool. Please let me know if anything does not sound as expected after this update and I will look into it. Thank you for tuning in to this update, and I hope you enjoy all the new features and improvements I've made!

---

2026-08-08:

- Add "XJ - Car radio dynamics" macro. Credits to xyzlojones for creating this macro. This macro simulates the sound of a car radio from the inside of a car, including the dynamics and frequency response of a typical car audio system. It can be used to create more realistic audio effects for alerts that are intended to be heard in a vehicle environment. Additional credits to The Guy EAS Mocks for suggesting this macro be added.

---

2026-07-31:

- Minor crawl bundle changes to support app version 3.4.0. The app and web now bridge static backgrounds to the crawl generator, so that the crawl generator in-app can use the same backgrounds as on the web without a major app update needed to add new crawl backgrounds. This change should improve the user experience by allowing users to access new crawl backgrounds without needing to update the app, and it also simplifies the process of adding new backgrounds to the crawl generator in the future.

- Add "eomDelay" option to the encoder. This option allows users to add a delay (in milliseconds) between the end of the announcement (TTS or custom) and the end of message (EOM) tones in the generated audio. The delay can be set to any value between 0 and 30000 milliseconds (aka 30 seconds), and it can be useful for creating a more natural-sounding pause after the announcement before the EOM tones fire. This change provides users with more control over the timing of their generated audio and allows them to create alerts that sound more like real-world broadcasts.

---

2026-07-28:

- Add Gorman Redlich EAS-1CG premade background to the Text Crawl Generator. This background is now available as an option in the "Premade Backgrounds" dropdown menu, allowing users to select it for their text crawl projects. The Gorman Redlich EAS-1CG background is a classic design that was used in many EAS broadcasts, and its addition to the Text Crawl Generator provides users with more options for creating authentic-looking EAS screens.

- Add [EAS-1CG Neue font](https://fontstruct.com/fontstructions/show/2783365/eas-1cg-neue) to the Text Crawl Generator. This font is a modernized version of the original EAS-1CG font (also by xyzlojones), and it is now available as an option in the "Font" dropdown menu. The EAS-1CG-Neue font provides a clean and legible typeface that is suitable for use in Gorman EAS screens, and its addition to the Text Crawl Generator allows users to create text crawls that closely resemble those seen in real EAS broadcasts. Credits to xyzlojones for creating the EAS-1CG Neue font.

---

2026-07-27:

- Defer macro list load to only when the user tries to select a macro to apply. This should improve load times for the audio splicer tool, especially on slower devices or connections. The macro list is now only fetched from the server when the user clicks on the "Select Macro" button, rather than loading it eagerly on page load.

- Fix splicer tool to not try and load absurdly huge files into memory. This change prevents the splicer tool from attempting to load files that are too large to be handled by the browser/apps, which can cause crashes or performance issues. The splicer tool will now check the file size before attempting to load it, and will display an error message if the file is too large to be processed.

- Minor CSS nit: Fix the width of the macro combo box in the audio splicer tool to be 100% of the viewport width on mobile, rather than a fixed width. This change ensures that the macro combo box is properly sized and aligned with the rest of the splicer tool interface, improving usability and aesthetics.

- Update stylesheet a bit more for mobile.

- Update splicer tool even more to handle large (like, near GB size at **least**) files better on native mobile apps. Now you can edit these files in the app without crashing the app or running out of memory. The splicer tool now uses a more efficient method for processing large audio files (backed by storage), which should improve performance and reduce the likelihood of crashes or memory issues on mobile devices.

- Further bug fixes and improvements to performance for both web and native mobile.

---

2026-07-26:

- Add "emulate ENDEC sample rate" option to the encoder. This option allows users to choose whether they want to emulate the sample rate of the selected ENDEC mode or keep the full-bandwidth audio. When enabled, the encoder will resample the audio to match the sample rate of the selected ENDEC mode, which can help add to authenticity when generating alerts. When disabled, the encoder will keep the full-bandwidth audio, which may be preferred for certain use cases. This change provides users with more control over the audio output of the encoder and allows them to choose the option that best suits their needs.

- Added more ENDEC modes, including (but not limited to) HollyAnne. This change expands the range of ENDEC modes available in the encoder (in addition to the sample rate changes listed above), allowing users to generate alerts that are accurate to this model of ENDEC.

- Remove coi-serviceworker.js. This file was previously used to handle service worker registration and caching for the EAS Tools website, but it is no longer needed due to changes in the way the website is deployed and served. The removal of this file should not affect the functionality of the website or any of its tools, as service worker registration is now handled directly by the origin web server (Hetzner VPS). This change simplifies the codebase and reduces potential confusion for developers working on the project.

---

2026-07-25:

- Update announcements.js to support native mobile app announcements. This change allows the announcements feature to work seamlessly on both web and native mobile platforms, ensuring that users receive important updates and notifications regardless of the device they are using.

- Add times from 0000 to 9900 in the encoder's duration dropdown. This also reaches parity with the native mobile apps, which already had these options available. This change provides users with a wider range of duration options for their alerts, allowing for more flexibility in message timing. This closes issue [#53](https://github.com/wagwan-piffting-blud/EAS-Tools/issues/53).

---

2026-07-24:

- Remove an errant line in the WarnGen templates that were never part of the actual templates in AWIPS CAVE. This line was added at some point by TB01 and should not have been there: "Wait until at least 30 minutes after the storm ends to resume outdoor activities." This line was never used in real broadcasts or in AWIPS CAVE. Thanks to Gigabyte97 and chcoa for reporting this issue.

---

2026-07-23:

- Fix small bug regarding Piper TTS voices not loading in some scenarios and late service-worker registration, which caused the TTS voices to not be available in the encoder and splicer tools. Thank you to user umalover in the GWES Discord for reporting this issue.

- Deleted no-longer-needed `.htaccess` file from the root of the repository. This file was previously used to configure certain server settings, but it is no longer necessary due to changes in the deployment process and server configuration.

---

2026-07-21:

- Fix a bug where the site-wide footer's TTS request counter would re-fetch the current request count once per second on macOS clients, spamming the server logs with a flood of `get_current_request_count` requests. This was caused by the footer's midnight-rollover logic relying on `Intl.DateTimeFormat` with `hour12: false`, which is spec-ambiguous about whether midnight is reported as hour "00" or "24". On macOS, the formatter resolves to the "24" cycle, which corrupted the timezone offset math and computed the next reset time as a moment already in the past. Because the one-second UI tick re-fetches the counter whenever the reset time has passed, this caused it to fire on every tick indefinitely instead of once every five minutes. The date-parsing logic now normalizes an hour of 24 back to 0, so the reset time is now computed correctly on all platforms. Thanks macOS for being the odd man out in this situation.

---

2026-07-20:

- Fix incorrect SAME Event code for "Nuclear Power Plant Warning" (NUW) in the E2T translation layer. This was previously "Nuclear Plant Warning", which is incorrect. The correct event code is "Nuclear Power Plant Warning", and this change ensures that the E2T translation layer accurately reflects the correct event code for NUW. This change should improve the accuracy and reliability of the E2T translation layer, especially for users who rely on it for generating accurate messages. Event code NPM (Nuclear Power Plant Test) was also corrected.

- Fix a bug where duration times in the encoder would roll over to NaN sometimes in both the web and native apps. This was caused by a bug in the way the encoder was handling duration times, which could result in the duration being set to NaN under certain conditions. Also add more time options to the web version of the encoder (closes [#51](https://github.com/wagwan-piffting-blud/EAS-Tools/issues/51)).

- REMOVED the previous note and demos for the "Native Speechify" voices. This is because I found a way to get the synthesis _EVEN FASTER UNDER WINE_ (if you can believe it!) and that works better for the purpose of the EAS TTS service than native Linux binaries. The native binaries were a bit of a pain to get working, and they were not as fast as I wanted them to be. The new method is much faster and more reliable, and it should provide a better experience for users who want to use the Speechify voices in EAS Tools. The Native demos have been removed because they are no longer relevant, and the existing demos have been updated to reflect the new method of synthesis.

---

2026-07-18:

- Add CMUDict fallback in phonemizer tool for words that are not found in the override list. This ensures that if a word is not found in the override list, the phonemizer will use the CMUDict to generate the phonetic representation of the word, which should improve accuracy and reduce errors when processing text. The order is now override list, then CMUDict, then g2p via phonemizer. This change should improve the overall accuracy and reliability of the phonemizer tool, especially for words that are not commonly used or have unusual pronunciations.

- Add [VDSwiss](https://fontstruct.com/fontstructions/show/2914531/vdswiss-v1-1) font to Text Crawl Generator. This font was hand-made by Gigabyte97 and is a clean, sans-serif font that is well-suited for use in VDS crawls. Thank you to Gigabyte for creating and allowing me to use the font in EAS Tools!

- Add SAGE 1822 "Buzzer" sound effect to Encoder. This is a variant of the Sage 1822 attention tone that sounds like a loud lawnmower/buzzer, and can be used in place of the standard attention tone. Why did I add this? Because sometimes, you gotta have fun.

- Fix a bug where the Attention Tone mode would be overridden in the Encoder on reload.

---

2026-07-15:

- Try to resolve a small audio ducking issue on native Android app when recording alerts via stream decoder.

- Splicer bundle edits to ensure large files load properly instead of crashing the native iOS app.

---

2026-07-14:

- Fix a couple bugs in the encoder that were causing REAL hardware to never decode or process alerts made by EAS Tools. This was a longstanding issue that was only recently reported to me by Dani (@_tru3) in the GWES Discord, and I was able to track down the cause of the issue and implement a fix. The issue was related to the way the encoder was generating the tone alert for SAME, which was causing some hardware decoders to fail to recognize the alert at all if they were strict about the data received. The fix involved adjusting the tone generation process to ensure that the alert is generated in a way that is compatible with all hardware decoders, no matter how old or new they are. If you are still experiencing issues with hardware decoders not recognizing alerts generated by EAS Tools, please let me know so I can investigate further and address any remaining issues. As well, an off-by-one date bug has been resolved.

---

2026-07-09:

- Update tool loading to lazy-load when possible, and reduce the number of times the tools are loaded in the browser. This should improve performance and reduce memory usage, especially on lower-end devices or when using multiple tools at once. If you notice any issues with tool loading or performance after this change, please let me know so I can investigate and address them as soon as possible.

- Add Text Crawl tool JSON export/import to presets. This allows users to save and load their Text Crawl tool settings as JSON files, making it easier to share and reuse configurations across different projects or devices. If you have any important presets in your Text Crawl tool, be sure to export them and save a copy elsewhere in case of any issues with the presets in the future. If you encounter any problems with the JSON export/import feature, please report them so they can be addressed in future updates.

---

2026-07-05:

- Add links to Google Play and Apple App Store to the README.md file and web FAQ. This allows users to easily access the mobile app versions of EAS Tools directly from the README. Pretty simple change, but needed.

- Some small cleanup of code and stray, useless comments across the codebase.

---

2026-07-04:

- Firstly, 🇺🇸 Happy Independence Day! 🇺🇸 This is a **massive** change update for today, so buckle in. To start us off, I have added Speechify Tom AND AcuVoice Roger - WASM Editions - to the encoder and splicer. They should be bit-accurate to the web TTS voices, but if you notice any discrepancies between the WASM and web versions, please let me know! The WASM editions of these voices are designed to run in the browser without requiring any external web calls, making them perfect for local-only work or cloning the voices for use in other applications. You are free to use the code and voice banks (I certainly did.) for anything you wish.

- Update Loquendo Dave demo file to a new version to reflect the backend changes made to the Loquendo Dave voice in the web TTS service. The new version of Loquendo Dave has been ripped DIRECTLY from a SAGE 3644 DIGITAL ENDEC, meaning it is now accurate to the original Loquendo Dave voice used on the SAGE 3644. The previous version of Loquendo Dave was borrowed from Internet Archive (also known as the "Oddcast/Version 7" version), which was a slightly different version of the voice that was nowhere close in terms of pronunciation and quality to the original SAGE 3644 version. The new version of Loquendo Dave is a significant improvement over the previous version, and should provide a much more authentic experience for users who are familiar with the real Loquendo Dave voice. A small fix has already been made to the web TTS service to ensure proper speed reduction during synthesis (the SAGE units slow the voice down by a staggering 40%, which changes Dave's prosody/how fast he speaks messages). If you notice any issues with the new version of Loquendo Dave (failed synthesis being chief among them), please let me know so I can investigate and address these issues as soon as possible. PRO TIP: Some state names are pronounced fully, even when using the abbreviation ("AL" is pronounced "Alabama", for example), so if you are using Loquendo Dave to synthesize a message that includes state abbreviations, be sure to test the output to ensure that it sounds correct. The ENDEC has some kind of processing on it that causes state names to be spaced out (so "AL" is pronounced "A L" instead of "Alabama"), but the web TTS service does not have this processing, so it will pronounce state abbreviations as their full names. This is a known issue with the Loquendo Dave voice, and I am working on a fix for it that will be included in a future web TTS backend update. Simplest solution for now is to just spell the state abbreviation out in the text **with a space between the letters** (for example, "A L" instead of "AL") to ensure that it is pronounced correctly.

- Improve bundled application size significantly to prepare for a massive app size reduction to the native mobile apps (iOS and Android) in the immediate future. The mobile apps will be significantly smaller in size than the current versions, which should make them much easier to download and install on mobile devices. This is part of a larger effort to make the EAS Tools more accessible and usable on a wider range of devices, including those with limited storage space or slower internet connections. The changes should be completely invisible to most users of both the web and mobile apps, but if you notice any issues or bugs after this change, please let me know so I can address them as soon as possible.

- Fix some bugs in the audio splicer tool that were causing issues with certain macros and effects. These bugs were related to the way the tool was handling certain processing steps, and have now been resolved. If you encounter any further issues with the audio splicer tool, please report them so they can be addressed in future updates. Currently, the macro progress bar AND proper application of macro effect bugs reported by TechnoFanaticWX and JP's EAS MocksX in the GWES Discord have **NOT** been fixed, but I am aware of them and am working on a fix that will be uploaded in the VERY near future. Maybe later tonight, or tomorrow if I get caught up in the mobile app optimization work.

- We're now fully self-hosted, end to end! The EAS Tools website has been moved to a Hetzner VPS that I have managed for years now (and will continue to manage), and the entire website is now fully self-hosted on this VPS. This means that all of the code, assets, and data for the EAS Tools website are now hosted on a server that I control, rather than relying on GitHub Pages and their deployment stack. The main reason for this change is simple: storage limit size. GitHub Pages has a hard limit of 1 GB of data for Pages deployments; I expect to exceed this in the near future. This change also allows for greater control over the website's performance, security, and availability. Overall, this change should result in a more stable and reliable experience for users of the EAS Tools website and apps. NOTE: There may be a _small_ delay in changes appearing from GitHub to the live website due to the new deployment process, but this should be resolved in the near future as I continue to optimize the deployment process for this change. If you notice any new issues after this change, especially those concerning performance or availability, please let me know so I can address them as soon as possible.

---

2026-06-30:

- Significantly improve macro rendering times and performance in-browser. If you are still having issues with render times being extremely slow, there is not much I can do about it at this point, everything has been optimized as much as possible. If you **are** still having issues, please let me know what browser, device, and macro you are using, so I can attempt to investigate further. Thanks!

---

2026-06-29:

- MAJOR, MAJOR UPDATE: Audacity 2.4.2 macros and plugins (**pretty much** all plugins, macros) are now present and FULLY functional in the audio splicer tool! This means that you can now use regular Audacity macros and plugins to process audio in the splicer tool, just like you would in Audacity 2.4.2 on a Windows desktop, which opens up a whole new world of possibilities for audio editing and manipulation via EAS Tools. The macros and plugins have been THOROUGHLY tested and verified to work correctly in nearly every single test case, but if you encounter _any_ issues or bugs (things like silent audio output, weird macro behavior that is not normally encountered in Audacity itself), please report them, **_being sure to include the name of the macro you used!!!_**, so they can be addressed ASAP with the next EAS Tools update. This means no more Audacity 2.4.2 installation or portable version is needed to use the macros and plugins that are well known in the EAS community, as they are now _nearly fully_ integrated into the audio splicer tool. This is a huge step forward in terms of functionality and usability for the audio splicer tool, and it should make it much easier for users to process audio files without needing to rely on external software or having a computer. Enjoy!

- Added more macros and valid effects. Updated macro list to try and web fetch the full list of macros when possible. This allows me to add macros without having to "bake them in" twice every single time, so to say.

- Improve accessibility of audio splicer macros, as well as add some effects in that are used in macros but were previously not implemented in the code.

---

2026-06-07:

- Update audio splicer tool in multiple ways, including adding a new, dedicated "60hz Hum" effect and bitcrush/alias effect, un-gate static noise so it's not only available when using a macro (meaning, it can now be used on its own without needing to be part of a macro; this also applies to the new effects), macro render results are now cached (so if you pause/play the audio with a macro active, it does not re-render the entire macro from scratch every time), and various other bug fixes and improvements to the code. Playback is also now seekable rather than only allowing pausing/playing from the beginning, which is a nice quality of life improvement for those that want to listen to certain parts of the audio rather than listening to the entire file.

---

2026-06-05:

- Update WarnGen a bit to prepare for mobile app deployment. These changes should be invisible on web, but they are necessary to ensure that the mobile app can properly load and run WarnGen without any issues.

- Update workflow to add Digital Asset Links file for mobile app deployment. This allows the mobile app to verify that it is associated with the correct website, which is necessary for certain features such as deep linking and app-to-web communication.

---

2026-06-01:

- Update FAQ to add common resource links for users who want to learn more about the EAS, audio/video editing in general, TTS, that kind of thing. Update other page docs as necessary. Thanks to [JP's EAS Mocks](https://www.youtube.com/@jps-EAS-Mocks) for the inspiration for the resources section!

---

2026-05-29:

- Fonix Roger has been superseded by [AcuVoice Roger](https://github.com/wagwan-piffting-blud/AcuVoice-Roger). Same voice as Fonix Roger, MUCH better quality. The web TTS voice list and demos have been updated to reflect this change. AcuVoice Roger is the Desktop version of Fonix Roger, and has a much higher quality than the original Fonix Roger voice. The original Fonix Roger had some weird pronunciation issues, but AcuVoice Roger has much better pronunciation and slightly clearer voice quality. **As a result, Fonix Roger is no longer available from the Web TTS service due to the superior quality of AcuVoice Roger.** Fonix Roger can still be installed locally, however, as a standalone SAPI voice from the link below. Enjoy AcuVoice Roger!

---

2026-05-24:

- Update web TTS voice list and demos. Festvox Kal is now the same version used on the DASDEC, and Fonix Roger has been added. [Fonix Roger](https://github.com/wagwan-piffting-blud/Fonix-Roger) was one of the contenders for CRS-era NOAA Weather Radio voices (~2002), but ultimately lost out to the Speechify lineup. Fonix Roger comes from the same Fonix as the DECTalk lineup after the buyout of Digital Equipment Corporation, and has a similar, robotic voice quality to the DECTalk voices. Fonix Roger is a good addition to the web TTS voice lineup because it provides another option for users who prefer a more "classic" TTS voice, which can be useful for certain types of products or for users who want a "what if" experience with a voice that was considered for use in NOAA Weather Radio during the CRS era. Enjoy!

---

2026-05-23:

- Update phonemizer tool to handle more edge cases (the word "Louisville", for example, no longer causes an error). Thank you to Jasmine in the GWES Discord for reporting this issue.

---

2026-05-21:

- Improve accessibility of the website by adding ARIA labels to interactive elements and ensuring that all content is properly structured for screen readers. This includes adding appropriate roles and labels to buttons, links, and form elements, as well as ensuring that the overall structure of the page is logical and easy to navigate for users with assistive technologies. These improvements will help make the website more inclusive and usable for a wider range of users, including those with visual impairments or other disabilities. **NOTE: If you use a screen reader and notice any issues with the accessibility of the website after this change, please let me know so I can address them!**

---

2026-05-17:

- Add extra 1 second of silence to the beginning and end of NWS_CRS mode. This is because CRS tones have this extra silence built in, so adding it to the generated tones makes them sound more natural and similar to actual CRS tones.

- Update "National Emergency Action Notification" (EAN code) to "National Emergency Message". The FCC made this change in 2022, but the same_us.json file still had the old name. This update ensures that the phrasing of EAN products in the encoder is accurate and consistent with the current terminology used by the FCC.

- Update FE_AREA data from c_16ap26.dbf (3352 rows) and run the partOfParentRegion repair on the geojson. The repair process updates the partOfParentRegion property for each feature in the geojson based on the FE_AREA code from the shapefile. Results can be found in warngen/tools/output/repair_report.md. TL;DR: More accurate "x County in FE_AREA State" phrasing for almost all counties in the continental US. For example, "Scott County in FE_AREA Tennessee". FE_AREA previously was "northeastern", but has since been updated to be "east" because the data was "empirically derived" before, it is now "single source of truth" based on c_16ap26.dbf. This should make the phrasing of affected areas in products more accurate and consistent with the actual FE_AREA codes used by the NWS. The repair process also identified some discrepancies between the original geojson and the shapefile data, which have been corrected in the updated geojson. Overall, this update should improve the accuracy and reliability of the geographic data used in WarnGen for determining affected areas and generating product text.

---

2026-05-07:

- Update GitHub Pages deployment action to remove deprecation warning for Node.js 20.

---

2026-04-26:

- Added WarnGen to tools. WarnGen is a web-based AWIPS CAVE WarnGen clone with a focus on ease of use and accessibility. It is designed to be a lightweight alternative to the original WarnGen, with a simplified interface and reduced feature set compared to AWIPS CAVE (which is a full, desktop-only Java application.) The goal of WarnGen is to provide a tool that can be used by anyone, regardless of their technical expertise, to create and edit AWIPS/VTEC products. WarnGen is built using JavaScript and runs in the browser, making it accessible on a wide range of devices without the need for installation. It includes features such as a map interface for selecting affected areas, a form-based interface for entering product details, and the ability to export products in the standard .kml/.txt format. WarnGen is intended to be a user-friendly tool that can be used by both experienced meteorologists and those new to AWIPS/VTEC product creation. It even uses the same template system as AWIPS CAVE, so users familiar with CAVE will find the interface and workflow familiar. WarnGen is a great option for those who need to create AWIPS/VTEC products but do not have access to the full AWIPS CAVE application or prefer a simpler, more streamlined tool for product creation. NOTE: "Long-fused" products (such as Blizzard Warnings, Severe Thunderstorm/Tornado Watches, etc.) are not currently supported in this version of WarnGen! For now, WarnGen is focused on "short-fused" products (such as Tornado Warnings, Flash Flood Warnings, etc.) that are typically issued with a shorter lead time and require more frequent updates. If demand is high enough, long-fused products may be added in a future update (or made into a separate tool due to the templates/workflow being completely different), but for now, WarnGen is able to provide both CRS and BMH-based products for short-fused events, which are the most commonly used product types in AWIPS/VTEC. If you notice any anachronisms in the product templates (such as outdated office names, etc.) please let me know so I can update them! The templates are based on the most recent versions available in AWIPS CAVE, but there may be some discrepancies due to changes in AWIPS CAVE over time or differences between the template versions used by different offices. If you have any suggestions for improvements or new features, please let me know!

- Updated README to cover WarnGen and provide basic instructions for use.

- Updated FAQ to cover WarnGen and provide answers to common questions about the tool.

---

2026-04-24:

- Introduced CHANGES.md to track changes and updates to the project.

- Updated same-us.json with City of St. Louis, MO (Reordered to make it easier to find the city in the list).

- Updated demos/voice list to match current TTS system status (change 1/2). Change 2/2 will immediately follow this one.

- The aforementioned change 2/2 (add back ScanSoft Tom).
