import { saveFile, responseOk, CODEMIRROR_DARK_THEME_NAME, CODEMIRROR_LIGHT_THEME_NAME, USES_DARK_THEME } from './common-functions.js';
import { gifFrames, parseGif } from './gif-decode.js';
import { isAnimatedImageFile } from './file-types.js';
import { createSendMenu, receive } from './handoff.js';
import { stripArticle as stripEventArticle, unrecognizedEventName } from './custom-events.js';
import { screenSeverity } from './event-severity.js';
import { spanishEventName, stripDiacritics } from './same-spanish.js';
import { E2T, allEndecModes, parseHeaderDetailed, resourcesReady, stateNameForLocation } from '../E2T/EAS2Text-NG.js';
import { EASYCAP_FONTS, EASYCAP_SOURCES, isEasycapSource, normalizeEasycapSettings, easycapDimensions, easycapCharsPerSecond, easycapCrawlActive, easycapGeometry, easycapAreaText, easycapUntilText, easycapZoneName, easycapEventName, easycapMessage, easycapPlainText, wrapEasycapText, easycapHeaderLines, easycapPageLayout, paginateEasycapLines, easycapPageCounter, easycapPageDelayMs, easycapCrawlRow, easycapCrawlHeaderTop, easycapCrawlSpeed } from './easycap-screen.js';
import { Output, Mp4OutputFormat, WebMOutputFormat, BufferTarget, CanvasSource, getFirstEncodableVideoCodec, Input, BlobSource, CanvasSink, ALL_FORMATS } from './mediabunny/mediabunny.min.js';
import { SCREEN_TYPE, SCREEN_TOKENS, MAX_SCREEN_PAGES, EVERY_PAGE, openScreenBuilder, listScreens, getScreen, adoptScreen, saveScreen, deleteScreen, parseScreenJson, normalizeScreen, createScreenTemplate, renderScreenCanvas, screenElementBounds, renderScreenFrames, screenTopLeft, screenTextLines, templateChoices, currentFontFamily, renamedFontFamilies } from './crawl-screen-builder.js';

async function initCrawlEditor() {
    let crawlTextEditor = null;

    function initCrawlTextEditor() {
        if (crawlTextEditor || !window.CodeMirror) return crawlTextEditor;

        const crawlTextArea = document.getElementById('crawlText');
        if (!crawlTextArea) return null;

        const crawlEditor = CodeMirror.fromTextArea(crawlTextArea, {
            lineNumbers: true,
            mode: 'text/xml',
            matchBrackets: true,
            theme: USES_DARK_THEME ? CODEMIRROR_DARK_THEME_NAME : CODEMIRROR_LIGHT_THEME_NAME,
            lineWrapping: true,
        });

        crawlEditor.getInputField().setAttribute('aria-label', 'Text to display in the scrolling crawl');
        crawlEditor.setSize('27vw', '15rem');

        const crawlWrapper = crawlEditor.getWrapperElement();
        crawlWrapper.classList.add('ttsText', 'ttsText--editor', 'crawl-text');

        crawlEditor.on('change', () => {
            crawlEditor.save();
        });

        crawlTextEditor = crawlEditor;
        return crawlEditor;
    }

    window.crawlEditor = initCrawlTextEditor();
    window.crawlEditor.refresh();
}

(function () {
    const MOBILE_CANVAS_MEDIA_QUERY = '(max-width: 1079px)';
    const MOBILE_CANVAS_WIDTH_RATIO = 0.9;
    const MOBILE_CANVAS_HEIGHT_RATIO = 0.3;
    const DESKTOP_CANVAS_HEIGHT_RATIO = 0.7;
    const mobileCanvasMediaQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(MOBILE_CANVAS_MEDIA_QUERY)
        : null;

    function isMobileCanvasViewport() {
        return Boolean(mobileCanvasMediaQuery && mobileCanvasMediaQuery.matches);
    }

    function getMobileCanvasLimits() {
        const docElement = typeof document !== 'undefined' ? document.documentElement : null;
        const viewportWidth = Math.max(0, window.innerWidth || 0, docElement ? docElement.clientWidth : 0);
        const viewportHeight = Math.max(0, window.innerHeight || 0, docElement ? docElement.clientHeight : 0);

        return {
            width: Math.max(1, Math.round(viewportWidth * MOBILE_CANVAS_WIDTH_RATIO)),
            height: Math.max(1, Math.round(viewportHeight * MOBILE_CANVAS_HEIGHT_RATIO))
        };
    }

    function getDesktopCanvasLimits(canvas) {
        const container = canvas && canvas.parentElement;
        const width = container ? container.clientWidth : 0;
        const docElement = typeof document !== 'undefined' ? document.documentElement : null;
        const viewportHeight = Math.max(0, window.innerHeight || 0, docElement ? docElement.clientHeight : 0);
        if (!width || !viewportHeight) {
            return null;
        }
        return {
            width,
            height: Math.max(1, Math.round(viewportHeight * DESKTOP_CANVAS_HEIGHT_RATIO))
        };
    }

    function calculateResponsiveCanvasSize(width, height, canvas) {
        const mobile = isMobileCanvasViewport();
        const safeWidth = Number.isFinite(width) && width > 0 ? width : 0;
        const safeHeight = Number.isFinite(height) && height > 0 ? height : 0;
        if (!safeWidth || !safeHeight) {
            return null;
        }

        const limits = mobile ? getMobileCanvasLimits() : getDesktopCanvasLimits(canvas);
        if (!limits || !limits.width || !limits.height) {
            return null;
        }
        const { width: maxWidth, height: maxHeight } = limits;

        const widthScale = maxWidth / safeWidth;
        const heightScale = maxHeight / safeHeight;
        const scale = Math.min(1, widthScale, heightScale);
        if (!Number.isFinite(scale) || scale <= 0 || (!mobile && scale >= 1)) {
            return null;
        }

        return {
            width: Math.max(1, Math.round(safeWidth * scale)),
            height: Math.max(1, Math.round(safeHeight * scale))
        };
    }

    function applyCanvasDisplaySize(canvas, width, height) {
        if (!canvas || !Number.isFinite(width) || !Number.isFinite(height)) {
            return;
        }
        const responsiveSize = calculateResponsiveCanvasSize(width, height, canvas);
        if (responsiveSize) {
            canvas.style.width = `${responsiveSize.width}px`;
            canvas.style.height = `${responsiveSize.height}px`;
            canvas.classList.add('crawl-canvas--responsive');
            return;
        }
        canvas.style.removeProperty('width');
        canvas.style.removeProperty('height');
        canvas.classList.remove('crawl-canvas--responsive');
    }

    const TARGET_FRAME_MS = 1000 / 60;
    const TARGET_FRAMES_PER_SECOND = 1000 / TARGET_FRAME_MS;
    const PREMADE_BACKGROUND_LAYOUTS = Object.freeze({
        'assets/screens/xfinity.png': { topLeft: { x: 0, y: 475 } },
        'assets/screens/directv.jpg': { topLeft: { x: 0, y: 1200 } },
        'easyplus': { topLeft: { x: 0, y: 175 } },
        'easyplus_gray': { topLeft: { x: 0, y: 720 } },
        'easyplus_gray_2plus': { topLeft: { x: 0, y: 820 } },
        'easyplus_green': { topLeft: { x: 0, y: 453 } },
        'dasdec': { topLeft: { x: 9999, y: 9999 } },
        'dasdec_black': { topLeft: { x: 9999, y: 9999 } },
        'dasdec_blue': { topLeft: { x: 9999, y: 9999 } },
        'eas_1cg': { topLeft: { x: 9999, y: 9999 } },
        'atari_800xl': { topLeft: { x: 9999, y: 9999 } },
        'psc_902': { topLeft: { x: 0, y: 318 } },
        'easycap': { topLeft: { x: 9999, y: 9999 } },
        'easycap_sdi': { topLeft: { x: 9999, y: 9999 } }
    });

    const DASDEC_RENDER_DIMENSIONS = Object.freeze({ width: 640, height: 480 });
    const DASDEC_SAFE_MARGIN = 16;
    const DASDEC_LEGACY_COLUMNS = 35;
    const DASDEC_TITLE_LINE = 'Emergency Alert System';
    const DASDEC_STYLES = Object.freeze({
        dasdec: Object.freeze({
            backgroundImage: 'assets/screens/dasdec.png',
            backgroundColor: '#454563',
            fontFamily: 'Luxi Mono',
            fontSize: 25,
            tracking: 0,
            wrap: 'width',
            columns: 0,
            wrapWidth: 576,
            title: '',
            bodyLines: 10,
            titleY: 35,
            bodyY: 79,
            lineHeight: 34,
            counterY: 427,
            textBaseline: 'alphabetic',
            flowingText: true
        }),
        dasdec_black: Object.freeze({
            backgroundImage: '',
            backgroundColor: '#000000',
            fontFamily: 'Luxi Mono',
            fontSize: 25,
            tracking: 0,
            wrap: 'columns',
            columns: 36,
            wrapWidth: 0,
            title: DASDEC_TITLE_LINE,
            bodyLines: 11,
            titleY: 77,
            bodyY: 112,
            lineHeight: 30,
            counterY: 450,
            flowingText: true
        }),
        dasdec_blue: Object.freeze({
            backgroundImage: '',
            backgroundColor: '#0000FF',
            fontFamily: 'Arial Bold',
            fontSize: 25,
            tracking: 0,
            wrap: 'width',
            columns: 0,
            wrapWidth: 576,
            title: DASDEC_TITLE_LINE,
            bodyLines: 12,
            titleY: 33,
            bodyY: 77,
            lineHeight: 31,
            counterY: 453,
            flowingText: true
        })
    });

    function isDasdecSource(source) {
        return typeof source === 'string' && Object.prototype.hasOwnProperty.call(DASDEC_STYLES, source);
    }
    const EAS_1CG_RENDER_DIMENSIONS = Object.freeze({ width: 640, height: 480 });
    const EAS_1CG_BACKGROUND_COLOR = '#545454';
    const EAS_1CG_TEXT_COLOR = '#FFFFFF';
    const EAS_1CG_OUTLINE_COLOR = '#000000';
    const EAS_1CG_OUTLINE_WIDTH = 2;
    const EAS_1CG_SAFE_AREA_RATIO = 0.1;
    const EAS_1CG_COLUMNS = 31;
    const EAS_1CG_ROWS = 8;
    const EAS_1CG_FONT_FAMILY = 'EAS-1CG Neue';
    const EAS_1CG_HEADER_LINE = '***EMERGENCY DETAILS Page 1***';

    const ATARI_RENDER_DIMENSIONS = Object.freeze({ width: 640, height: 480 });
    const ATARI_FONT_FAMILY = 'Atari 800XL';
    const ATARI_HEADER_LINE = 'EMERGENCY ALERT SYSTEM';
    const ATARI_COLUMNS = 24;
    const ATARI_SAFE_WIDTH_RATIO = 0.85;
    const ATARI_LINE_SPACING_RATIO = 0.0684;
    const ATARI_EAS_LINE_Y_RATIO = 0.1175;
    const ATARI_EVENT_CENTER_Y_RATIO = 0.3867;
    const ATARI_LOCATION_CENTER_Y_RATIO = 0.6433;
    const ATARI_SENDER_Y_RATIO = 0.8339;
    const ATARI_BACKGROUND_COLOR = '#000000';
    const ATARI_BROWN = '#A57E42';
    const ATARI_WHITE = '#FFFFFF';
    const ATARI_EVENT_COLORS = Object.freeze({
        warning: '#FF2A10',
        watch: '#FF8000',
        advisory: '#02D306'
    });
    const PSC_902_SOURCE = 'psc_902';
    const PSC_902_RENDER_DIMENSIONS = Object.freeze({ width: 640, height: 480 });
    const PSC_902_FONT_FAMILY = 'Texscan PSC-902';
    const PSC_902_BACKGROUND_COLOR = '#001AC6';
    const PSC_902_TEXT_COLOR = '#FFFFFF';
    const PSC_902_SHADOW_COLOR = '#000000';
    const PSC_902_BAND_COLORS = Object.freeze({
        warning: '#F40728',
        watch: '#FF9100',
        advisory: '#49D831'
    });
    const PSC_902_CELL = Object.freeze({ width: 32, height: 64, capCenterRow: 26 });
    const PSC_902_HEADLINE = Object.freeze({ text: 'EMERGENCY ALERT SYSTEM', centerY: 112, scaleX: 0.64, scaleY: 0.55, shadow: 2 });
    const PSC_902_EVENT = Object.freeze({ lastLineY: 290, lineSpacing: 65, scaleX: 1.25, scaleY: 1.25, shadow: 3, maxLines: 3, columns: 16 });
    const PSC_902_BAND = Object.freeze({ y: 328, height: 61 });
    const PSC_902_CRAWL_FONT_SIZE = 80;
    const PSC_902_CRAWL_SHADOW = 3;
    const EASYPLUS_GREEN_SOURCE = 'easyplus_green';
    const EASYPLUS_GREEN_PREMADE = `easyplus:${EASYPLUS_GREEN_SOURCE}`;
    const EASYPLUS_GREEN_LABEL = 'EASyPLUS Green (4:3, English/Spanish)';
    const EASYPLUS_GREEN_FONT_FAMILY = 'STV5730A';
    const EASYPLUS_GREEN_DIMENSIONS = Object.freeze({ width: 640, height: 480 });
    const EASYPLUS_GREEN_DOT = Object.freeze({ width: 1.737, titleWidth: 1.80, height: 1.95, columns: 12, rows: 18 });
    const EASYPLUS_GREEN_COLORS = Object.freeze({
        screen: '#005600',
        text: '#F3F4F2',
        border: '#000000',
        prerollScreen: '#00078D',
        prerollTitle: '#CB9F32',
        prerollBand: '#000000'
    });
    const EASYPLUS_GREEN_LAYOUT = Object.freeze({ centerX: 323.5, titleTop: 31, eventTop: 124, lineStep: 41.5, blockGap: 93, columns: 22, crawlFontSize: 16, crawlTextWidth: 85 });
    const EASYPLUS_GREEN_PREROLL = Object.freeze({
        titleTop: 144,
        titleCenterX: 344,
        bandTop: 324,
        messageTop: 350,
        messageCenterX: 331.5,
        columns: 28,
        seconds: 9,
        maxSeconds: 60,
        title: 'Community Announcement',
        message: 'Please standby for the audio portion of this message'
    });
    const ATARI_FLASH_INTERVAL_MS = 500;
    const ATARI_GENERIC_AREA = 'YOUR AREA';
    const ATARI_INDEFINITE = 'FURTHER NOTICE';
    const ALLOWED_CRAWL_BACKGROUND_MODES = new Set(['solid', 'transparent', 'image', 'video', 'premade']);
    const CRAWL_VIDEO_FITS = new Set(['stretch', 'contain', 'cover']);

    function normalizeCrawlBackgroundMode(value) {
        return ALLOWED_CRAWL_BACKGROUND_MODES.has(value) ? value : 'solid';
    }

    const fontLoader = async () => {
        const fontDir = './assets/fonts/';
        const fontsToLoad = [
            { family: 'Arial', file: 'arial.ttf', description: 'a default Windows font' },
            { family: 'Verdana', file: 'verdana.ttf', description: 'a default Windows font' },
            { family: 'Helvetica', file: 'helvetica.ttf', description: 'a default Windows font' },
            { family: 'Times New Roman', file: 'times.ttf', description: 'a default Windows font' },
            { family: 'Courier New', file: 'couriernew.ttf', description: 'a default Windows font' },
            { family: 'Georgia', file: 'georgia.ttf', description: 'a default Windows font' },
            { family: 'Trebuchet MS', file: 'trebuchetms.ttf', description: 'a default Windows font' },
            { family: 'Impact', file: 'impact.ttf', description: 'a default Windows font' },
            { family: 'Comic Sans MS', file: 'comic.ttf', description: 'a default Windows font' },
            { family: 'STV5730A', file: 'stv5730a.ttf', description: 'mod of "VCR EAS"/EASyPLUS font' },
            { family: 'Geneva Blue', file: 'GenevaBlueBold.ttf', description: 'alternative small-caps Texscan font' },
            { family: 'Akzidenz', file: 'Akzidenz.ttf', description: 'sans-serif font used on Verizon crawls' },
            { family: 'Helvetica Narrow', file: 'helvn.ttf', description: 'narrower version of Helvetica' },
            { family: 'Swiss721', file: 'Swiss721.ttf', description: 'modern sans-serif font used on VDS crawls' },
            { family: 'UPD6465', file: 'UPD6465.ttf', description: 'font from the UPD6465 chipset' },
            { family: 'VCREAS_4.5', file: 'VCREAS_4.5.ttf', description: 'serif font used on EASyPLUS screens/crawls' },
            { family: 'PJF CharGen', file: 'pjf-chargen.ttf', description: 'PajamaFrix\'s font based on the Ross MC1 chargen' },
            { family: 'Luxi Mono', file: 'luximb.ttf', description: 'monospace font used on DASDECs' },
            { family: 'Bitstream Vera Sans', file: 'VeraBd.ttf', description: 'sans-serif font used on EASyCAP screens' },
            { family: 'Bitstream Vera Serif', file: 'VeraSeBd.ttf', description: 'serif font used on EASyCAP screens' },
            { family: 'Bitstream Vera Sans Mono', file: 'VeraMoBd.ttf', description: 'monospace font used on EASyCAP screens' },
            { family: 'Texscan', file: 'texscan.ttf', description: 'older style of sans-serif crawl font' },
            { family: 'Arial Bold', file: 'arialbd.ttf', description: 'sans-serif font used on Bevelled scrolls' },
            { family: 'EAS-1CG Neue', file: 'eas-1cg-neue.otf', description: 'font used on Gorman Redlich EAS-1CG crawls' },
            { family: 'VDSwiss V1.2', file: 'vdswiss-v1.ttf', description: 'sans-serif font used on VDS crawls (made by GigabyteEAS)' },
            { family: 'XBOB-4 8x13', file: 'BDF-8x13.ttf', description: 'bitmap font used on XBOB-4 crawls' },
            { family: 'Atari 800XL', file: 'atari-800xl.ttf', description: 'Atari Classic font used on Atari 800XL override screens' },
            { family: 'Texscan PSC-902', file: 'texscan-psc902.ttf', description: 'Trilithic PSC-902 / Texscan-MSI SpectraGen font, from the character generator ROM' },
            { family: 'User-Upload', file: 'user-upload.ttf', description: 'upload your own font to use!' }
        ];
        window.crawlFontsToLoad = fontsToLoad;

        const fontSelect = document.getElementById('crawlFontFamily');
        if (!fontSelect) return;

        let chosenDuringLoad = false;
        fontSelect.addEventListener('change', () => { chosenDuringLoad = true; }, { once: true });

        const results = await Promise.allSettled(
            fontsToLoad.map(({ family, file, description }) => {
                if (family === 'User-Upload') {
                    return Promise.resolve();
                }
                const font = new FontFace(family, `url(${fontDir}${file})`);
                return font.load().then((loaded) => {
                    document.fonts.add(loaded);
                    fontSelect.appendChild(new Option(`${family} (${description})`, family));
                });
            })
        );
        results.forEach((result, index) => {
            if (result.status === 'rejected') {
                console.error(`Failed to load crawl font ${fontsToLoad[index].file}`, result.reason);
            }
        });
        const upload = fontsToLoad.find(({ family }) => family === 'User-Upload');
        fontSelect.appendChild(new Option(`${upload.family} (${upload.description})`, upload.family));

        const previousValue = chosenDuringLoad ? fontSelect.value : 'Arial';
        const sortedOptions = Array.from(fontSelect.options).sort((a, b) =>
            a.text.localeCompare(b.text, undefined, { sensitivity: 'base' })
        );
        const frag = document.createDocumentFragment();
        sortedOptions.forEach((option) => frag.appendChild(option));
        fontSelect.replaceChildren(frag);

        const fallback = sortedOptions.find((option) => option.value !== 'User-Upload');
        if (sortedOptions.some((option) => option.value === previousValue)) {
            fontSelect.value = previousValue;
        } else if (fallback) {
            fontSelect.value = fallback.value;
        } else if (fontSelect.options.length) {
            fontSelect.selectedIndex = 0;
        }
    };

    const fontLoaderPromise = fontLoader().catch((err) => {
        console.error('Failed to load fonts', err);
    });

    async function ensureFontsReady() {
        try {
            await fontLoaderPromise;
        } catch (err) { /* ignore */ }
    }

    const USER_UPLOAD_FONT_FAMILY = 'User-Upload';
    let uploadedCrawlFontFace = null;
    let uploadedCrawlFontObjectUrl = null;
    let uploadedCrawlFontSignature = '';

    function buildUploadedFontSignature(file) {
        if (!file) {
            return '';
        }
        return `${file.name}|${file.size}|${file.lastModified}`;
    }

    function sanitizeUploadedFontName(fileName) {
        const baseName = typeof fileName === 'string' ? fileName.replace(/\.[^.]+$/, '') : '';
        const trimmed = baseName.trim();
        if (!trimmed) {
            return USER_UPLOAD_FONT_FAMILY;
        }
        const cleaned = trimmed.replace(/[^a-zA-Z0-9 _-]/g, ' ').replace(/\s+/g, ' ').trim();
        return cleaned || USER_UPLOAD_FONT_FAMILY;
    }

    async function loadAndRenderUserUploadedCrawlFont(file) {
        if (!file) {
            throw new Error('No custom font file selected.');
        }

        const signature = buildUploadedFontSignature(file);
        if (uploadedCrawlFontFace && uploadedCrawlFontSignature === signature) {
            return uploadedCrawlFontFace.family || USER_UPLOAD_FONT_FAMILY;
        }

        if (uploadedCrawlFontFace) {
            document.fonts.delete(uploadedCrawlFontFace);
            uploadedCrawlFontFace = null;
        }
        if (uploadedCrawlFontObjectUrl) {
            URL.revokeObjectURL(uploadedCrawlFontObjectUrl);
            uploadedCrawlFontObjectUrl = null;
        }

        const family = sanitizeUploadedFontName(file.name);
        uploadedCrawlFontObjectUrl = URL.createObjectURL(file);
        const fontFace = new FontFace(family, `url(${uploadedCrawlFontObjectUrl})`);
        uploadedCrawlFontFace = await fontFace.load();
        document.fonts.add(uploadedCrawlFontFace);
        uploadedCrawlFontSignature = signature;
        return uploadedCrawlFontFace.family || family;
    }

    async function resolveCrawlFontFamily(selectedFontFamily) {
        if (selectedFontFamily !== USER_UPLOAD_FONT_FAMILY) {
            return selectedFontFamily;
        }
        const customFontInput = document.getElementById('crawlCustomFontFile');
        const file = customFontInput && customFontInput.files ? customFontInput.files[0] : null;
        return loadAndRenderUserUploadedCrawlFont(file);
    }

    window.EAS2TextModulePromise = window.EAS2TextModulePromise || new Promise((resolve) => {
        window.addEventListener('EAS2TextModuleReady', (event) => resolve(event.detail), { once: true });
    });

    const clearButton = document.getElementById('clr-crawl');
    const localStorageKey = 'eas-tools-crawl-settings';

    if (clearButton) {
        clearButton.addEventListener('click', () => resetStatus());
    }

    function zero_pad_int(num, totalLength) {
        return num.toString().padStart(totalLength, '0');
    }

    var statuselem = document.getElementById("status-crawl");

    function addStatus(stat, type = "LOG") {
        var new_status = document.createElement("div");
        var d = new Date();
        new_status.innerHTML = zero_pad_int(d.getHours().toString() % 12 || 12, 2) + ":" + zero_pad_int(d.getMinutes().toString(), 2) + ":" + zero_pad_int(d.getSeconds().toString(), 2) + " " + (d.getHours() >= 12 ? "PM" : "AM") + " [" + type + "]: " + stat;
        statuselem.appendChild(new_status);
        clearButton.style.display = "inline-block";
    }

    function resetStatus() {
        statuselem.innerHTML = "";
        clearButton.disabled = true;
    }

    function vdsCharacterFits(charLeft, charRight, viewportLeft, viewportRight) {
        return charLeft >= viewportLeft - 1e-6 && charRight <= viewportRight + 1e-6;
    }

    function createVdsExportState(ctx, lines, scaleX) {
        const normalizedLines = Array.isArray(lines) ? lines : [];
        const charMetrics = [];
        const lineWidths = [];

        normalizedLines.forEach((line) => {
            const metrics = [];
            const characters = Array.from(line);
            let cursor = 0;

            characters.forEach((char) => {
                const glyph = char === '' ? ' ' : char;
                const width = measureScaledWidth(ctx, glyph, scaleX);
                metrics.push({
                    char,
                    offset: cursor,
                    width,
                    state: 'hidden'
                });
                cursor += width;
            });

            charMetrics.push(metrics);
            lineWidths.push(cursor);
        });

        const maxLineWidth = lineWidths.reduce((maxWidth, width) => Math.max(maxWidth, width), 0);

        return {
            lines: normalizedLines.slice(),
            charMetrics,
            lineWidths,
            maxLineWidth
        };
    }

    function resetVdsExportState(state) {
        if (!state) return;
        state.charMetrics.forEach((metrics) => {
            metrics.forEach((metric) => {
                metric.state = 'hidden';
            });
        });
    }

    function updateVdsExportState(state, offsetX, viewportWidth, viewportInset = 0) {
        if (!state) return;
        const inset = Number.isFinite(viewportInset) ? viewportInset : 0;
        const safeWidth = Math.max(0, Number(viewportWidth) || 0);
        const viewportLeft = inset;
        const viewportRight = inset + safeWidth;

        state.charMetrics.forEach((metrics, lineIdx) => {
            const width = state.lineWidths[lineIdx] || 0;
            const lineLeft = offsetX - width / 2;

            metrics.forEach((metric) => {
                const charLeft = lineLeft + metric.offset;
                const charRight = charLeft + metric.width;
                metric.state = vdsCharacterFits(charLeft, charRight, viewportLeft, viewportRight) ? 'visible' : 'hidden';
            });
        });
    }

    function drawVdsExportFrame(ctx, state, offsetX, centerY, fontSize, renderText) {
        if (!state) return;
        const lineHeight = fontSize + 10;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const drawChar = (typeof renderText === 'function')
            ? renderText
            : (text, x, y) => ctx.fillText(text, x, y);

        state.charMetrics.forEach((metrics, lineIdx) => {
            const verticalOffset = lineIdx - (state.lines.length - 1) / 2;
            const y = centerY + verticalOffset * lineHeight;
            const width = state.lineWidths[lineIdx] || 0;
            const lineLeft = offsetX - width / 2;

            metrics.forEach((metric) => {
                if (metric.state !== 'visible') return;
                drawChar(metric.char, lineLeft + metric.offset, y);
            });
        });
    }

    const DEFAULT_TEXT_WIDTH_PERCENT = 100;

    const MIN_TEXT_WIDTH_PERCENT = 0;
    const MAX_TEXT_WIDTH_PERCENT = 200;

    // Number(null) and Number('') are both 0, and 0 is now a legal width, so an empty or
    // missing control has to be caught before the numeric coercion or clearing the box
    // would render the crawl invisible.
    function clampTextWidthPercent(percent) {
        if (percent === null || percent === undefined || percent === '') {
            return DEFAULT_TEXT_WIDTH_PERCENT;
        }
        const parsed = Number(percent);
        if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_TEXT_WIDTH_PERCENT;
        return Math.min(MAX_TEXT_WIDTH_PERCENT, Math.max(MIN_TEXT_WIDTH_PERCENT, parsed));
    }

    // A scale of exactly 0 makes the canvas matrix non-invertible, which silently kills
    // every later draw on that context, so the narrowest setting still keeps a sliver.
    function normalizeTextScale(percent) {
        return Math.max(0.001, clampTextWidthPercent(percent) / 100);
    }

    function measureScaledWidth(ctx, text, scaleX) {
        return ctx.measureText(text).width * (Number.isFinite(scaleX) ? scaleX : 1);
    }

    function createTextRenderer(ctx, outlineColor, outlineWidth, scaleX, shadow) {
        const parsedWidth = Number(outlineWidth);
        const hasOutline = Boolean(outlineColor) && Number.isFinite(parsedWidth) && parsedWidth > 0;
        const sx = Number.isFinite(scaleX) && scaleX > 0 ? scaleX : 1;
        const stretched = sx !== 1;
        const shadowOffset = shadow && Number(shadow.offset) > 0 ? Number(shadow.offset) : 0;

        if (hasOutline) {
            ctx.strokeStyle = outlineColor;
            ctx.lineWidth = parsedWidth;
        }

        const paintText = hasOutline
            ? (stringText, x, y) => { ctx.strokeText(stringText, x, y); ctx.fillText(stringText, x, y); }
            : (stringText, x, y) => { ctx.fillText(stringText, x, y); };
        const paint = shadowOffset
            ? (stringText, x, y) => {
                const fill = ctx.fillStyle;
                ctx.fillStyle = shadow.color;
                ctx.fillText(stringText, x + shadowOffset / sx, y + shadowOffset);
                ctx.fillStyle = fill;
                paintText(stringText, x, y);
            }
            : paintText;

        return (text, x, y) => {
            if (text === undefined || text === null) return;
            const stringText = typeof text === 'string' ? text : String(text);
            if (!stringText) return;
            if (!stretched) { paint(stringText, x, y); return; }
            ctx.save();
            ctx.translate(x, 0);
            ctx.scale(sx, 1);
            paint(stringText, 0, y);
            ctx.restore();
        };
    }

    function clearContextFully(ctx, width, height) {
        if (!ctx) {
            return;
        }
        const canvas = ctx.canvas;
        const fallbackWidth = canvas && Number.isFinite(canvas.width) && canvas.width > 0 ? canvas.width : 0;
        const fallbackHeight = canvas && Number.isFinite(canvas.height) && canvas.height > 0 ? canvas.height : 0;
        const targetWidth = Number.isFinite(width) && width > 0 ? width : fallbackWidth;
        const targetHeight = Number.isFinite(height) && height > 0 ? height : fallbackHeight;
        if (!targetWidth || !targetHeight) {
            return;
        }
        ctx.save();
        if (typeof ctx.resetTransform === 'function') {
            ctx.resetTransform();
        } else {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
        }
        const previousComposite = ctx.globalCompositeOperation;
        const previousFill = ctx.fillStyle;
        ctx.globalCompositeOperation = 'copy';
        ctx.fillStyle = 'rgba(0, 0, 0, 0)';
        ctx.fillRect(0, 0, targetWidth, targetHeight);
        ctx.globalCompositeOperation = previousComposite;
        ctx.fillStyle = previousFill;
        ctx.restore();
    }

    function mediaDimensions(media) {
        if (!media) {
            return { width: 0, height: 0 };
        }
        return {
            width: media.videoWidth || media.naturalWidth || media.displayWidth || media.width || 0,
            height: media.videoHeight || media.naturalHeight || media.displayHeight || media.height || 0
        };
    }

    function videoLetterboxFill(generator) {
        return generator && !generator._transparentBg && generator.bgColor ? generator.bgColor : '#000000';
    }

    function drawMediaFitted(ctx, media, width, height, fit, fill) {
        const source = mediaDimensions(media);
        if (!source.width || !source.height || !CRAWL_VIDEO_FITS.has(fit) || fit === 'stretch') {
            ctx.drawImage(media, 0, 0, width, height);
            return;
        }
        const scale = fit === 'cover'
            ? Math.max(width / source.width, height / source.height)
            : Math.min(width / source.width, height / source.height);
        const drawWidth = source.width * scale;
        const drawHeight = source.height * scale;
        if (fit === 'contain') {
            const previousFill = ctx.fillStyle;
            ctx.fillStyle = fill || '#000000';
            ctx.fillRect(0, 0, width, height);
            ctx.fillStyle = previousFill;
        }
        ctx.drawImage(media, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
    }

    const CRAWL_BAR_POSITIONS = Object.freeze(['top', 'bottom', 'custom', 'safe_top', 'safe_bottom']);
    const CRAWL_BAR_SAFE_FRACTION = 0.1;

    function drawCrawlBar(ctx, bar, scaleX, scaleY) {
        if (!ctx || !bar || !(bar.opacity > 0) || !(bar.height > 0) || !(bar.width > 0)) {
            return;
        }
        const sx = Number.isFinite(scaleX) && scaleX > 0 ? scaleX : 1;
        const sy = Number.isFinite(scaleY) && scaleY > 0 ? scaleY : 1;
        const left = Math.round(bar.x * sx);
        ctx.save();
        ctx.globalAlpha = bar.opacity;
        ctx.fillStyle = bar.color;
        ctx.fillRect(left, Math.round(bar.y * sy), Math.round((bar.x + bar.width) * sx) - left, Math.round(bar.height * sy));
        ctx.restore();
    }

    function seekVideoElement(video, time) {
        return new Promise((resolve) => {
            let timer = null;
            const done = () => {
                clearTimeout(timer);
                video.removeEventListener('seeked', done);
                video.removeEventListener('error', done);
                resolve();
            };
            timer = setTimeout(done, 3000);
            video.addEventListener('seeked', done);
            video.addEventListener('error', done);
            video.currentTime = time;
        });
    }

    function waitForVideoData(video) {
        return new Promise((resolve) => {
            const haveCurrentData = typeof HTMLMediaElement !== 'undefined' ? HTMLMediaElement.HAVE_CURRENT_DATA : 2;
            if (video.readyState >= haveCurrentData) {
                resolve(true);
                return;
            }
            const finish = (ok) => {
                video.removeEventListener('loadeddata', onData);
                video.removeEventListener('error', onError);
                resolve(ok);
            };
            const onData = () => finish(true);
            const onError = () => finish(false);
            video.addEventListener('loadeddata', onData);
            video.addEventListener('error', onError);
        });
    }

    function backgroundVideoHolder() {
        let holder = document.getElementById('crawlBackgroundVideoHolder');
        if (!holder) {
            holder = document.createElement('div');
            holder.id = 'crawlBackgroundVideoHolder';
            holder.setAttribute('aria-hidden', 'true');
            holder.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;';
            (document.getElementById('crawl-panel') || document.body).appendChild(holder);
        }
        return holder;
    }

    function createBackgroundVideoElement(url) {
        const video = document.createElement('video');
        video.muted = true;
        video.defaultMuted = true;
        video.loop = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.disablePictureInPicture = true;
        video.setAttribute('playsinline', '');
        video.setAttribute('disablepictureinpicture', '');
        video.setAttribute('tabindex', '-1');
        video.style.cssText = 'display:block;width:1px;height:1px;';
        backgroundVideoHolder().appendChild(video);
        video.src = url;
        return video;
    }

    const gifVideoCache = new WeakMap();

    function gifToVideoFile(file) {
        if (gifVideoCache.has(file)) return gifVideoCache.get(file);
        const task = (async () => {
            const gif = parseGif(new Uint8Array(await file.arrayBuffer()));
            const width = gif.width + (gif.width & 1);
            const height = gif.height + (gif.height & 1);
            const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'vp8'], { width, height });
            if (!codec) {
                throw new Error('this browser cannot turn a GIF into video');
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            const image = new ImageData(gif.width, gif.height);
            const mp4 = codec === 'avc';
            const output = new Output({ format: mp4 ? new Mp4OutputFormat() : new WebMOutputFormat(), target: new BufferTarget() });
            const source = new CanvasSource(canvas, { codec, bitrate: 6e6 });
            output.addVideoTrack(source);
            await output.start();
            let timestamp = 0;
            for (const frame of gifFrames(gif)) {
                image.data.set(frame.rgba);
                ctx.fillStyle = '#000';
                ctx.fillRect(0, 0, width, height);
                ctx.putImageData(image, 0, 0);
                const duration = frame.delay / 1000;
                await source.add(timestamp, duration);
                timestamp += duration;
            }
            source.close();
            await output.finalize();
            const ext = mp4 ? 'mp4' : 'webm';
            return new File([output.target.buffer], `${String(file.name || 'background').replace(/\.gif$/i, '')}.${ext}`, { type: `video/${ext}` });
        })();
        gifVideoCache.set(file, task);
        task.catch(() => gifVideoCache.delete(file));
        return task;
    }

    async function loadBackgroundVideoFromFile(file) {
        if (!file) return null;
        if (isAnimatedImageFile(file)) {
            try {
                file = await gifToVideoFile(file);
            } catch (err) {
                addStatus(`Could not use that GIF as a background video: ${err && err.message ? err.message : err}.`, 'ERROR');
                return null;
            }
        }
        const url = URL.createObjectURL(file);
        const video = createBackgroundVideoElement(url);
        video.__objectUrl = url;
        video.__sourceFile = file;
        const ok = await waitForVideoData(video);
        if (!ok || !video.videoWidth || !video.videoHeight) {
            releaseBackgroundVideo(video);
            addStatus('Could not play that video file in this browser. Try an MP4 (H.264) or WebM (VP9) file.', 'ERROR');
            return null;
        }
        return video;
    }

    function releaseBackgroundVideo(video) {
        if (!video) return;
        try { video.pause(); } catch (err) { }
        video.removeAttribute('src');
        try { video.load(); } catch (err) { }
        video.remove();
        if (video.__objectUrl) {
            URL.revokeObjectURL(video.__objectUrl);
            video.__objectUrl = null;
        }
    }

    function resolveBgVideoRange(range, duration) {
        const total = Number.isFinite(duration) && duration > 0 ? duration : 0;
        const rawStart = range ? Number(range.start) : 0;
        const rawEnd = range ? Number(range.end) : 0;
        let start = Number.isFinite(rawStart) && rawStart > 0 ? rawStart : 0;
        if (total && start >= total) start = 0;
        let end = Number.isFinite(rawEnd) && rawEnd > start ? rawEnd : total;
        if (total && end > total) end = total;
        return { start, end, stopAtEnd: Boolean(range && range.stopAtEnd) };
    }

    function createVideoFrameProvider(video, fps, totalFrames, range = null) {
        const provider = { current: null, prepare, dispose };
        let opening = null;
        let decoder = null;
        let iterator = null;
        let iteratorNext = -1;
        let fallbackVideo = null;

        async function openDecoder() {
            const file = video.__sourceFile;
            if (!file || typeof VideoDecoder === 'undefined') return null;
            let input = null;
            try {
                input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
                const track = await input.getPrimaryVideoTrack();
                if (!track || !(await track.canDecode())) {
                    input.dispose();
                    return null;
                }
                const start = await track.getFirstTimestamp();
                const duration = (await track.computeDuration()) - start;
                if (!(duration > 0)) {
                    input.dispose();
                    return null;
                }
                return { input, sink: new CanvasSink(track, { poolSize: 2 }), start, duration };
            } catch (err) {
                console.warn('Falling back to seeking for the background video:', err);
                if (input) {
                    try { input.dispose(); } catch (disposeErr) { }
                }
                return null;
            }
        }

        async function closeIterator() {
            if (!iterator) return;
            const previous = iterator;
            iterator = null;
            try { await previous.return(); } catch (err) { }
        }

        async function prepareDecoded(index) {
            if (!iterator || index !== iteratorNext) {
                await closeIterator();
                const { start, duration } = decoder;
                const clip = resolveBgVideoRange(range, duration);
                const span = clip.end - clip.start;
                const timestamps = function* () {
                    for (let i = index; i < Math.max(totalFrames, index + 1); i++) {
                        yield start + clip.start + ((i / fps) % span);
                    }
                };
                iterator = decoder.sink.canvasesAtTimestamps(timestamps());
            }
            const { value } = await iterator.next();
            iteratorNext = index + 1;
            if (value && value.canvas) {
                provider.current = value.canvas;
            }
        }

        async function prepareSeeked(index) {
            if (!fallbackVideo) {
                fallbackVideo = createBackgroundVideoElement(video.currentSrc || video.src);
                fallbackVideo.loop = false;
                await waitForVideoData(fallbackVideo);
            }
            const duration = Number.isFinite(fallbackVideo.duration) && fallbackVideo.duration > 0 ? fallbackVideo.duration : 0;
            const clip = resolveBgVideoRange(range, duration);
            await seekVideoElement(fallbackVideo, duration ? clip.start + ((index / fps) % (clip.end - clip.start)) : 0);
            provider.current = fallbackVideo;
        }

        async function prepare(index) {
            if (!opening) opening = openDecoder();
            decoder = await opening;
            if (decoder) {
                await prepareDecoded(index);
            } else {
                await prepareSeeked(index);
            }
        }

        function dispose() {
            closeIterator();
            if (decoder && decoder.input) {
                try { decoder.input.dispose(); } catch (err) { }
            }
            decoder = null;
            if (fallbackVideo) {
                try { fallbackVideo.pause(); } catch (err) { }
                fallbackVideo.removeAttribute('src');
                fallbackVideo.remove();
                fallbackVideo = null;
            }
            provider.current = null;
        }

        return provider;
    }

    function drawGeneratorBackground(ctx, generator, width, height) {
        if (!ctx || !generator) {
            return;
        }
        const fallbackWidth = ctx.canvas && Number.isFinite(ctx.canvas.width) && ctx.canvas.width > 0
            ? ctx.canvas.width
            : 0;
        const fallbackHeight = ctx.canvas && Number.isFinite(ctx.canvas.height) && ctx.canvas.height > 0
            ? ctx.canvas.height
            : 0;
        const safeWidth = Number.isFinite(width) && width > 0 ? width : fallbackWidth;
        const safeHeight = Number.isFinite(height) && height > 0 ? height : fallbackHeight;
        const clearWidth = safeWidth || fallbackWidth;
        const clearHeight = safeHeight || fallbackHeight;
        const clearCanvas = () => clearContextFully(ctx, clearWidth, clearHeight);
        if (!safeWidth || !safeHeight) {
            clearCanvas();
            return;
        }
        const video = generator.bgVideo;
        const image = generator.bgImage;
        if (video) {
            const haveCurrentData = typeof HTMLMediaElement !== 'undefined'
                ? HTMLMediaElement.HAVE_CURRENT_DATA
                : 2;
            if (video.readyState >= haveCurrentData) {
                drawMediaFitted(ctx, video, safeWidth, safeHeight, generator.bgVideoFit, videoLetterboxFill(generator));
                return;
            }
        }
        if (image) {
            ctx.drawImage(image, 0, 0, safeWidth, safeHeight);
            return;
        }
        if (generator._transparentBg) {
            clearCanvas();
            return;
        }
        const fill = generator.bgColor || '#000000';
        ctx.fillStyle = fill;
        ctx.fillRect(0, 0, safeWidth, safeHeight);
    }

    function getGeneratorSpeedPerSecond(generator) {
        if (!generator) {
            return 0;
        }
        const cached = generator._speedPerSecond;
        if (Number.isFinite(cached)) {
            return cached;
        }
        const raw = Number(generator.speed);
        return Number.isFinite(raw) ? raw * TARGET_FRAMES_PER_SECOND : 0;
    }

    function waitForBackgroundImageLoad(image) {
        return new Promise((resolve) => {
            if (image.complete && image.naturalWidth > 0 && image.naturalHeight > 0) {
                resolve();
                return;
            }
            image.addEventListener('load', resolve, { once: true });
            image.addEventListener('error', resolve, { once: true });
        });
    }

    function createPageRotationState(pages, delayMs, image, pageDelaysMs = null) {
        return {
            timer: null,
            delay: delayMs,
            pageDelays: Array.isArray(pageDelaysMs) ? pageDelaysMs : null,
            pages,
            image,
            index: 0,
            paused: false,
            destroyed: false,
            stop() {
                this.destroyed = true;
                this.paused = true;
                if (this.timer) {
                    clearTimeout(this.timer);
                    this.timer = null;
                }
            },
            pause() {
                if (this.paused) {
                    return;
                }
                this.paused = true;
                if (this.timer) {
                    clearTimeout(this.timer);
                    this.timer = null;
                }
            },
            resume() {
                if (this.destroyed) {
                    return;
                }
                const wasPaused = this.paused;
                this.paused = false;
                if (wasPaused || !this.timer) {
                    this._scheduleNext();
                }
            },
            step(stepDelta) {
                if (!Array.isArray(this.pages) || !this.pages.length) {
                    return;
                }
                const len = this.pages.length;
                if (len === 1) {
                    this.index = 0;
                    this.image.src = this.pages[0].src;
                    return;
                }
                const delta = Number(stepDelta);
                if (!Number.isFinite(delta)) {
                    return;
                }
                const normalized = ((Math.trunc(delta) % len) + len) % len;
                if (normalized === 0) {
                    this._restartTimer();
                    return;
                }
                this.index = (this.index + normalized) % len;
                this.image.src = this.pages[this.index].src;
                this._restartTimer();
            },
            _restartTimer() {
                if (this.timer) {
                    clearTimeout(this.timer);
                    this.timer = null;
                }
                this._scheduleNext();
            },
            _delayFor(index) {
                const own = this.pageDelays ? Number(this.pageDelays[index]) : NaN;
                return Number.isFinite(own) && own > 0 ? own : this.delay;
            },
            _scheduleNext() {
                if (this.destroyed || this.paused || !Array.isArray(this.pages) || this.pages.length <= 1) {
                    return;
                }
                this.timer = setTimeout(() => {
                    if (this.destroyed || this.paused) {
                        this.timer = null;
                        return;
                    }
                    this.index = (this.index + 1) % this.pages.length;
                    this.image.src = this.pages[this.index].src;
                    this._scheduleNext();
                }, this._delayFor(this.index));
            }
        };
    }

    function getDasdecRotationState() {
        const state = window.__dasdecRotationState;
        return state && typeof state === 'object' ? state : null;
    }

    function stopDasdecRotationState() {
        const state = getDasdecRotationState();
        if (state && typeof state.stop === 'function') {
            state.stop();
        }
        window.__dasdecRotationState = null;
    }

    function pauseDasdecRotationState() {
        const state = getDasdecRotationState();
        if (state && typeof state.pause === 'function') {
            state.pause();
        }
    }

    function resumeDasdecRotationState() {
        const state = getDasdecRotationState();
        if (state && typeof state.resume === 'function') {
            state.resume();
        }
    }

    function stepDasdecRotationState(step) {
        const state = getDasdecRotationState();
        if (state && typeof state.step === 'function') {
            state.step(step);
            return true;
        }
        return false;
    }

    function setProgressBarValue(progressBar, ratio) {
        if (!progressBar) {
            return;
        }
        const normalized = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
        progressBar.value = normalized;
        progressBar.setAttribute('value', normalized);
    }

    const PROGRESS_MINIMUM_STEP = 0.0005;
    const PROGRESS_RATIO_EPSILON = 1e-6;

    function resolveProgressStepRatio(increment) {
        const numeric = Number(increment);
        if (!Number.isFinite(numeric) || numeric <= 0) {
            return 0.01;
        }
        const normalized = numeric <= 1 ? numeric : numeric / 100;
        return Math.min(1, Math.max(PROGRESS_MINIMUM_STEP, normalized));
    }

    function resolveProgressFractionDigits(stepRatio) {
        const percentStep = stepRatio * 100;
        if (percentStep >= 1) {
            return 0;
        }
        const digits = Math.ceil(Math.abs(Math.log10(percentStep)));
        return Math.max(1, Math.min(3, digits));
    }

    function formatProgressPercent(ratio, fractionDigits) {
        if (ratio <= 0) {
            return '0%';
        }
        if (ratio >= 1 - PROGRESS_RATIO_EPSILON) {
            return '100%';
        }
        const percent = ratio * 100;
        if (!Number.isFinite(fractionDigits) || fractionDigits <= 0) {
            return `${Math.round(percent)}%`;
        }
        return `${percent.toFixed(fractionDigits)}%`;
    }

    function createExportProgressReporter(label, increment = 0.001) {
        const step = resolveProgressStepRatio(increment);
        const fractionDigits = resolveProgressFractionDigits(step);

        const progressBar = document.getElementById('crawlExportProgress');
        const progressDiv = document.getElementById('crawlExportProgressDiv');
        const progressLabel = document.getElementById('crawlExportProgressLabel');
        const labelDiv = document.querySelector('label[for="crawlExportProgress"]');

        if (!(progressBar && progressDiv && progressLabel)) {
            return () => { };
        }

        if (labelDiv && typeof label === 'string') {
            const span = labelDiv.querySelector('#crawlExportProgressLabel');
            if (span) {
                labelDiv.firstChild && (labelDiv.firstChild.textContent = `${label}: `);
            } else {
                labelDiv.textContent = label;
            }
        }

        setProgressBarValue(progressBar, 0);
        progressDiv.style.display = 'block';
        progressLabel.textContent = '0%';

        let nextThreshold = step;
        return (value) => {
            const raw = Number(value);
            if (!Number.isFinite(raw)) return;

            const ratio = raw <= 1 ? raw : raw / 100;
            const clampedRatio = Math.max(0, Math.min(1, ratio));

            setProgressBarValue(progressBar, clampedRatio);
            if (clampedRatio + PROGRESS_RATIO_EPSILON >= nextThreshold || clampedRatio >= 1 - PROGRESS_RATIO_EPSILON) {
                progressLabel.textContent = formatProgressPercent(clampedRatio, fractionDigits);
                nextThreshold = Math.min(1, clampedRatio + step);
            }
        };
    }

    const crawlExportController = (() => {
        const progressDiv = document.getElementById('crawlExportProgressDiv');
        const progressBar = document.getElementById('crawlExportProgress');
        const progressLabel = document.getElementById('crawlExportProgressLabel');
        const cancelButton = document.getElementById('cancelCrawlExport');
        let activeToken = null;

        const hideProgress = () => {
            if (progressDiv) {
                progressDiv.style.display = 'none';
            }
            setProgressBarValue(progressBar, 0);
            if (progressLabel) {
                progressLabel.textContent = '0%';
            }
        };

        if (cancelButton) {
            cancelButton.disabled = true;
            cancelButton.addEventListener('click', () => {
                if (activeToken && typeof activeToken.cancel === 'function') {
                    activeToken.cancel();
                }
            });
        }
        hideProgress();

        return {
            createToken(onCancel) {
                const token = {
                    cancelled: false,
                    cancel() {
                        if (this.cancelled) {
                            return;
                        }
                        this.cancelled = true;
                        if (cancelButton && activeToken === token) {
                            cancelButton.disabled = true;
                        }
                        if (typeof onCancel === 'function') {
                            try {
                                onCancel();
                            } catch (error) {
                                console.error('Error cancelling crawl export:', error);
                            }
                        }
                    }
                };
                activeToken = token;
                if (cancelButton) {
                    cancelButton.disabled = typeof onCancel !== 'function';
                }
                return token;
            },
            clear(token) {
                if (token && token !== activeToken) {
                    return;
                }
                activeToken = null;
                if (cancelButton) {
                    cancelButton.disabled = true;
                }
                hideProgress();
            },
            isCancelled(token) {
                return Boolean(token && token.cancelled);
            }
        };
    })();

    const VIDEO_EXPORT_FPS_OPTIONS = [1, 2, 5, 24, 30, 60, 'changed'];
    const GIF_EXPORT_FPS_OPTIONS = [20, 25, 50];
    const VIDEO_EXPORT_FORMAT_OPTIONS = ['auto', 'mp4', 'webm'];
    const NATIVE_EXPORT_MAX_WIDTH = 1280;
    const NATIVE_EXPORT_MAX_HEIGHT = 720;
    const EXPORT_FRAMES_PER_YIELD = 8;

    function isNativePlatform() {
        return Boolean(window.Capacitor?.isNativePlatform?.());
    }

    function readExportSelect(id, allowed, fallback) {
        const element = document.getElementById(id);
        if (!element) return fallback;
        const raw = element.value;
        const numeric = Number(raw);
        if (allowed.includes(numeric)) return numeric;
        if (allowed.includes(raw)) return raw;
        return fallback;
    }

    function yieldToBrowser() {
        if (globalThis.scheduler && typeof globalThis.scheduler.yield === 'function') {
            return globalThis.scheduler.yield();
        }
        return new Promise((resolve) => {
            const channel = new MessageChannel();
            channel.port1.onmessage = () => {
                channel.port1.close();
                resolve();
            };
            channel.port2.postMessage(null);
        });
    }

    function setExportProgressPrefix(label) {
        const labelEl = document.querySelector('label[for="crawlExportProgress"]');
        const pctSpan = document.getElementById('crawlExportProgressLabel');
        if (!labelEl || !pctSpan || typeof label !== 'string') return;
        const firstTextNode = Array.from(labelEl.childNodes).find((n) => n.nodeType === Node.TEXT_NODE);
        if (firstTextNode) {
            firstTextNode.textContent = `${label}: `;
        } else {
            labelEl.insertBefore(document.createTextNode(`${label}: `), pctSpan);
        }
    }

    function formatEtaSeconds(seconds) {
        const total = Math.max(0, Math.round(seconds));
        if (total < 60) return `${total}s`;
        const minutes = Math.floor(total / 60);
        const rest = total % 60;
        if (minutes < 60) return `${minutes}m ${String(rest).padStart(2, '0')}s`;
        const hours = Math.floor(minutes / 60);
        return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`;
    }

    function createExportEtaTracker(label, totalFrames) {
        const startedAt = performance.now();
        let lastUpdate = 0;
        return (framesDone) => {
            const now = performance.now();
            if (now - lastUpdate < 1000) return;
            lastUpdate = now;
            const elapsed = (now - startedAt) / 1000;
            if (elapsed < 2 || framesDone <= 0) {
                setExportProgressPrefix(label);
                return;
            }
            const remaining = (totalFrames - framesDone) * (elapsed / framesDone);
            setExportProgressPrefix(`${label} (about ${formatEtaSeconds(remaining)} left)`);
        };
    }

    function resolveWorkerUrl(relativePath) {
        return new URL(relativePath, import.meta.url);
    }

    function toEvenExportDimension(value) {
        const rounded = Math.round(value);
        return Math.max(2, rounded - (rounded % 2));
    }

    function createCrawlFrameSource(generator, sourceCanvas, options = {}) {
        const fps = Number(options.fps) > 0 ? Number(options.fps) : 60;
        const frameDelayMs = 1000 / fps;
        const maxWidth = Number(options.maxWidth) || 0;
        const maxHeight = Number(options.maxHeight) || 0;
        const fitScale = (maxWidth > 0 && maxHeight > 0)
            ? Math.min(1, maxWidth / sourceCanvas.width, maxHeight / sourceCanvas.height)
            : 1;
        const width = toEvenExportDimension(sourceCanvas.width * fitScale);
        const height = toEvenExportDimension(sourceCanvas.height * fitScale);
        const scaleX = width / sourceCanvas.width;
        const scaleY = height / sourceCanvas.height;
        const scale = Math.min(scaleX, scaleY);

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.style.position = 'fixed';
        canvas.style.pointerEvents = 'none';
        canvas.style.opacity = '0';
        canvas.style.left = '-10000px';
        canvas.style.top = '-10000px';
        document.body.appendChild(canvas);
        const ctx = options.readPixels
            ? canvas.getContext('2d', { willReadFrequently: true })
            : canvas.getContext('2d');

        const text = generator.text || '';
        const lines = text.split('\n');
        const fontSize = Number(generator.fontSize) || 24;
        const textColor = generator.textColor || '#FFFFFF';
        const useVdsMode = Boolean(generator.vdsMode) && !options.ignoreVds;
        const fontStyle = generator.fontStyle || 'normal';
        const fontFamily = generator.fontFamily || 'Arial';
        const sanitizedFontFamily = /[^a-zA-Z0-9_-]/.test(fontFamily)
            ? `"${fontFamily.replace(/(["\\])/g, '\\$1')}"`
            : fontFamily;
        const scaledFontSize = scale === 1 ? fontSize : Math.max(8, Math.round(fontSize * scale));
        const font = `${fontStyle} ${scaledFontSize}px ${sanitizedFontFamily}`;
        const lineHeight = scaledFontSize + (scale === 1 ? 10 : Math.round(10 * scale));

        ctx.font = font;
        ctx.textAlign = useVdsMode ? 'left' : 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = generator.outlineJoin || 'round';

        const kerningPercent = Number(generator.kerningPercent) || 0;
        if (kerningPercent) {
            ctx.letterSpacing = `${(kerningPercent / 100) * scaledFontSize}px`;
        }

        const outlineWidth = Number(generator.outlineWidth);
        const scaledOutlineWidth = Number.isFinite(outlineWidth)
            ? (scale === 1 ? outlineWidth : Math.max(1, Math.round(outlineWidth * scale)))
            : undefined;
        const textScaleX = normalizeTextScale(generator.textWidthPercent);
        const exportShadow = generator.textShadow
            ? { color: generator.textShadow.color, offset: scale === 1 ? generator.textShadow.offset : Math.max(1, Math.round(generator.textShadow.offset * scale)) }
            : null;
        const renderText = createTextRenderer(ctx, generator.outlineColor, scaledOutlineWidth, textScaleX, exportShadow);
        const vdsState = useVdsMode ? createVdsExportState(ctx, lines, textScaleX) : null;

        const maxLineWidth = lines.reduce((maxWidth, line) => {
            const lineWidth = measureScaledWidth(ctx, line, textScaleX);
            return lineWidth > maxWidth ? lineWidth : maxWidth;
        }, 0);
        const translation = (typeof generator._computeTopLeftTranslation === 'function')
            ? generator._computeTopLeftTranslation(maxLineWidth, lines.length)
            : { x: 0, y: 0 };
        const rawTranslationX = Number.isFinite(translation.x) ? translation.x : 0;
        const translationX = rawTranslationX * scaleX;
        const translationY = (Number.isFinite(translation.y) ? translation.y : 0) * scaleY;

        const bounds = (typeof generator._computeCrawlBounds === 'function')
            ? generator._computeCrawlBounds(maxLineWidth)
            : null;
        const inset = Math.max(0, Math.round((bounds ? bounds.inset : 0) * scaleX));
        const halfLineWidth = maxLineWidth / 2;
        const startOffset = bounds && Number.isFinite(bounds.start) ? bounds.start : sourceCanvas.width + halfLineWidth;
        const endOffset = bounds && Number.isFinite(bounds.end) ? bounds.end : -halfLineWidth;
        const adjustedStartOffset = (startOffset - rawTranslationX) * scaleX;
        const adjustedEndOffset = (endOffset - rawTranslationX) * scaleX;
        const travelDistance = adjustedStartOffset - adjustedEndOffset || width;

        const speedPerSecond = getGeneratorSpeedPerSecond(generator);
        const pxPerSecond = Math.max(0.5, Math.abs(speedPerSecond));
        const pxPerFrameMagnitude = (pxPerSecond / fps) * scaleX;
        const pxPerFrameSigned = speedPerSecond >= 0 ? pxPerFrameMagnitude : -pxPerFrameMagnitude;

        const framesNeeded = Math.max(1, Math.ceil(travelDistance / Math.max(pxPerFrameMagnitude, 0.01)));
        const restartDelayMs = Number(generator.crawlRestartDelay);
        const restartDelayFrames = (Number.isFinite(restartDelayMs) && restartDelayMs > 0)
            ? Math.max(1, Math.round(restartDelayMs / frameDelayMs))
            : 0;
        const rawRepetitionInput = (typeof generator.crawlRepetitions !== 'undefined')
            ? Number(generator.crawlRepetitions)
            : Number(generator.repetitions);
        const repetitions = Math.max(1, Math.min(10, Math.round(rawRepetitionInput || 0)));
        const framesPerCycle = framesNeeded + restartDelayFrames;
        let totalFrames = framesPerCycle * repetitions;

        const dasdecBackground = window.__dasdecBackground;
        const dasdecPages = dasdecBackground && Array.isArray(dasdecBackground.pages) ? dasdecBackground.pages : null;
        const dasdecRotationDelay = dasdecBackground && Number.isFinite(dasdecBackground.rotationDelayMs)
            ? dasdecBackground.rotationDelayMs
            : null;
        const dasdecRepetitionOverride = dasdecBackground && Number.isFinite(dasdecBackground.repetitions)
            ? Math.max(1, Math.min(10, Math.round(dasdecBackground.repetitions)))
            : repetitions;
        const dasdecTotalDisplays = (dasdecPages && dasdecPages.length && dasdecRotationDelay)
            ? Math.max(1, Number(dasdecBackground.totalDisplays) || (dasdecRepetitionOverride * dasdecPages.length))
            : 0;
        const dasdecFramesPerPageExact = dasdecRotationDelay ? (dasdecRotationDelay * fps) / 1000 : null;
        const dasdecFramesPerPage = dasdecFramesPerPageExact
            ? Math.max(1, Math.round(dasdecFramesPerPageExact))
            : null;
        const dasdecPageDelays = dasdecPages && dasdecRotationDelay && Array.isArray(dasdecBackground.pageDelaysMs)
            && dasdecBackground.pageDelaysMs.length === dasdecPages.length
            ? dasdecBackground.pageDelaysMs.map((ms) => (Number(ms) > 0 ? Number(ms) : dasdecRotationDelay))
            : null;
        const framesAreWhole = (frames) => frames >= 1 && Math.abs(frames - Math.round(frames)) < 1e-6;
        const inexactPageDelay = dasdecPageDelays
            ? dasdecPageDelays.find((ms) => !framesAreWhole((ms * fps) / 1000))
            : (dasdecFramesPerPageExact && !framesAreWhole(dasdecFramesPerPageExact) ? dasdecRotationDelay : undefined);
        const dasdecPageTimingExact = inexactPageDelay === undefined;
        const dasdecPageStarts = dasdecPageDelays
            ? dasdecPageDelays.reduce((starts, ms) => {
                starts.push(starts[starts.length - 1] + (ms * fps) / 1000);
                return starts;
            }, [0])
            : null;
        const dasdecCycleFrames = dasdecPageStarts ? dasdecPageStarts[dasdecPageStarts.length - 1] : 0;
        const dasdecDrivesTotalFrames = Boolean(dasdecBackground && dasdecBackground.drivesTotalFrames);
        const pageIndexInCycle = (position) => {
            let index = 0;
            while (index < dasdecPageDelays.length - 1 && dasdecPageStarts[index + 1] <= position + 1e-9) {
                index++;
            }
            return index;
        };
        const getDasdecPageForFrame = (dasdecPages && dasdecFramesPerPage)
            ? (frameIndex) => {
                if (dasdecPageStarts) {
                    const lastCycle = dasdecDrivesTotalFrames ? dasdecRepetitionOverride * dasdecCycleFrames - 1e-6 : Infinity;
                    const position = Math.min(frameIndex, lastCycle) % dasdecCycleFrames;
                    return dasdecPages[pageIndexInCycle(position)];
                }
                const rawDisplayIndex = Math.floor(frameIndex / dasdecFramesPerPageExact + 1e-9);
                const displayIndex = dasdecDrivesTotalFrames
                    ? Math.min(dasdecTotalDisplays - 1, rawDisplayIndex)
                    : rawDisplayIndex;
                return dasdecPages[displayIndex % dasdecPages.length];
            }
            : null;
        if (getDasdecPageForFrame && dasdecDrivesTotalFrames) {
            totalFrames = dasdecPageStarts
                ? Math.max(1, Math.round(dasdecRepetitionOverride * dasdecCycleFrames))
                : Math.max(1, Math.round(dasdecTotalDisplays * dasdecFramesPerPageExact));
        }
        const dasdecPageStartFrame = (page) => (dasdecPageStarts
            ? Math.round(dasdecPageStarts[page] || 0)
            : page * (dasdecFramesPerPage || 0));

        const isTransparentBackground = Boolean(
            generator._transparentBg ||
            (typeof generator._isTransparentColor === 'function' && generator._isTransparentColor(generator.bgColor))
        );
        const hasGeneratorMedia = Boolean(generator.bgVideo || generator.bgImage);
        const transparentOutput = Boolean(options.transparent) && isTransparentBackground && !hasGeneratorMedia && !getDasdecPageForFrame;
        const shouldDrawGeneratorBackground = !isTransparentBackground || hasGeneratorMedia;

        const clipWidth = width - inset * 2;
        const shouldClip = inset > 0 && clipWidth > 0;
        const videoClip = generator.bgVideo && !getDasdecPageForFrame
            ? resolveBgVideoRange(generator.bgVideoRange, generator.bgVideo.duration)
            : null;
        if (videoClip && videoClip.stopAtEnd && videoClip.end > videoClip.start) {
            totalFrames = Math.max(1, Math.round((videoClip.end - videoClip.start) * fps));
        }
        const videoFrames = videoClip
            ? createVideoFrameProvider(generator.bgVideo, fps, totalFrames, generator.bgVideoRange)
            : null;
        const overlayBar = generator.overlayBar && (generator.bgVideo || generator.bgImage) && typeof generator._overlayBarRect === 'function'
            ? generator._overlayBarRect()
            : null;
        const introImage = !getDasdecPageForFrame && !videoFrames && generator.introImage && generator.introMs > 0
            ? generator.introImage
            : null;
        const introFrames = introImage ? Math.max(1, Math.round((generator.introMs * fps) / 1000)) : 0;
        totalFrames += introFrames;

        const clearFrame = (frameIndex) => {
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.globalAlpha = 1;
            if (transparentOutput) {
                ctx.globalCompositeOperation = 'copy';
                ctx.fillStyle = 'rgba(0, 0, 0, 0)';
            } else {
                ctx.globalCompositeOperation = 'source-over';
                ctx.fillStyle = '#000000';
            }
            ctx.fillRect(0, 0, width, height);
            let drewCustomBackground = false;
            if (getDasdecPageForFrame) {
                const dasdecPage = getDasdecPageForFrame(frameIndex);
                if (dasdecPage) {
                    ctx.drawImage(dasdecPage, 0, 0, width, height);
                    drewCustomBackground = true;
                }
            }
            if (!drewCustomBackground && videoFrames && videoFrames.current) {
                drawMediaFitted(ctx, videoFrames.current, width, height, generator.bgVideoFit, videoLetterboxFill(generator));
                drewCustomBackground = true;
            }
            if (!drewCustomBackground && shouldDrawGeneratorBackground) {
                drawGeneratorBackground(ctx, generator, width, height);
            }
            if (overlayBar) {
                drawCrawlBar(ctx, overlayBar, scaleX, scaleY);
            }
            ctx.restore();
            ctx.globalCompositeOperation = 'source-over';
        };

        let offsetX = adjustedStartOffset;
        let delayFramesRemaining = 0;
        let nextIndex = 0;

        const reset = () => {
            offsetX = adjustedStartOffset;
            delayFramesRemaining = 0;
            nextIndex = 0;
            resetVdsExportState(vdsState);
        };

        const advance = () => {
            if (delayFramesRemaining > 0) {
                delayFramesRemaining--;
                if (delayFramesRemaining === 0) {
                    offsetX = adjustedStartOffset;
                    resetVdsExportState(vdsState);
                }
                return;
            }
            offsetX -= pxPerFrameSigned;
            const passedEnd = (pxPerFrameSigned >= 0 && offsetX < adjustedEndOffset) ||
                (pxPerFrameSigned < 0 && offsetX > adjustedEndOffset);
            if (passedEnd) {
                if (restartDelayFrames > 0) {
                    offsetX = adjustedEndOffset;
                    delayFramesRemaining = restartDelayFrames;
                } else {
                    offsetX = adjustedStartOffset;
                    resetVdsExportState(vdsState);
                }
            }
        };

        const paint = (frameIndex) => {
            if (frameIndex < introFrames) {
                ctx.save();
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.globalAlpha = 1;
                ctx.globalCompositeOperation = 'source-over';
                ctx.drawImage(introImage, 0, 0, width, height);
                ctx.restore();
                return;
            }
            clearFrame(frameIndex);
            ctx.fillStyle = textColor;
            ctx.font = font;
            const translatedOffsetX = offsetX + translationX;
            const centerY = height / 2 + translationY;

            if (shouldClip) {
                ctx.save();
                ctx.beginPath();
                ctx.rect(inset, 0, clipWidth, height);
                ctx.clip();
            }
            if (useVdsMode) {
                updateVdsExportState(vdsState, translatedOffsetX, Math.max(0, width - inset * 2), inset);
                drawVdsExportFrame(ctx, vdsState, translatedOffsetX, centerY, scaledFontSize, renderText);
            } else {
                lines.forEach((line, index) => {
                    const verticalOffset = index - (lines.length - 1) / 2;
                    renderText(line, translatedOffsetX, centerY + verticalOffset * lineHeight);
                });
            }
            if (shouldClip) {
                ctx.restore();
            }
        };

        const drawFrame = async (frameIndex) => {
            if (frameIndex !== nextIndex) {
                throw new Error(`Frames must be drawn in order (expected ${nextIndex}, got ${frameIndex})`);
            }
            if (videoFrames) {
                await videoFrames.prepare(frameIndex);
            }
            paint(frameIndex);
            if (frameIndex >= introFrames) advance();
            nextIndex++;
        };

        const renderAt = async (frameIndex) => {
            if (videoFrames) {
                await videoFrames.prepare(frameIndex);
            }
            reset();
            for (let i = introFrames; i < frameIndex; i++) advance();
            paint(frameIndex);
            reset();
        };

        const destroy = () => {
            if (videoFrames) {
                videoFrames.dispose();
            }
            if (canvas.parentNode) {
                canvas.parentNode.removeChild(canvas);
            }
        };

        reset();

        return {
            canvas,
            ctx,
            width,
            height,
            fps,
            frameDelayMs,
            totalFrames,
            framesPerCycle,
            repetitions,
            introFrames,
            transparentOutput,
            dasdecPageCount: dasdecPages ? dasdecPages.length : 0,
            dasdecFramesPerPage: dasdecFramesPerPage || 0,
            dasdecPageStartFrame,
            dasdecRotationDelayMs: getDasdecPageForFrame ? (inexactPageDelay || dasdecRotationDelay) : 0,
            dasdecPageTimingExact: !getDasdecPageForFrame || dasdecPageTimingExact,
            drawFrame,
            renderAt,
            reset,
            destroy
        };
    }

    function createGifWorkerPool(count) {
        const workers = [];
        const pending = new Map();
        let nextId = 1;
        let paletteResolver = null;

        for (let i = 0; i < count; i++) {
            const worker = new Worker(resolveWorkerUrl('./crawl-gif-worker.js'), { type: 'module' });
            worker.busy = 0;
            worker.onmessage = (event) => {
                const msg = event.data || {};
                if (msg.type === 'palette' && paletteResolver) {
                    paletteResolver.resolve(msg);
                    paletteResolver = null;
                    worker.busy--;
                    return;
                }
                const entry = pending.get(msg.id);
                if (!entry) return;
                pending.delete(msg.id);
                worker.busy--;
                if (msg.type === 'fatal') {
                    entry.reject(new Error(msg.error || 'GIF worker failed'));
                } else {
                    entry.resolve(msg);
                }
            };
            worker.onerror = (event) => {
                const error = new Error(event.message || 'GIF worker crashed');
                pending.forEach((entry) => entry.reject(error));
                pending.clear();
                if (paletteResolver) {
                    paletteResolver.reject(error);
                    paletteResolver = null;
                }
            };
            workers.push(worker);
        }

        const pickWorker = () => workers.reduce((best, w) => (w.busy < best.busy ? w : best), workers[0]);

        return {
            size: workers.length,
            buildPalette(buffers, width, height, transparent) {
                const worker = pickWorker();
                worker.busy++;
                return new Promise((resolve, reject) => {
                    paletteResolver = { resolve, reject };
                    worker.postMessage({ type: 'palette', buffers, width, height, transparent }, buffers);
                });
            },
            encodeChunk(payload) {
                const worker = pickWorker();
                const id = nextId++;
                worker.busy++;
                return new Promise((resolve, reject) => {
                    pending.set(id, { resolve, reject });
                    worker.postMessage({ type: 'chunk', id, ...payload }, payload.frames);
                });
            },
            terminate() {
                workers.forEach((w) => { try { w.terminate(); } catch (_) { } });
                pending.clear();
            }
        };
    }

    async function exportAsGIF(canvas, filename) {
        if (!window.crawlGenerator) {
            addStatus('The crawl is still loading. Try the export again in a moment.', 'WARN');
            return;
        }

        addStatus('Exporting crawl as GIF... Please wait.');
        const startTime = performance.now();
        const showTime = localStorage["showTime"];
        const generator = window.crawlGenerator;
        const native = isNativePlatform();
        const fps = readExportSelect('crawlExportGifFps', GIF_EXPORT_FPS_OPTIONS, 50);
        const sourceOptions = {
            fps,
            transparent: true,
            readPixels: true,
            maxWidth: native ? NATIVE_EXPORT_MAX_WIDTH : 0,
            maxHeight: native ? NATIVE_EXPORT_MAX_HEIGHT : 0
        };

        let cancelled = false;
        const token = crawlExportController.createToken(() => { cancelled = true; });
        const isCancelled = () => cancelled || crawlExportController.isCancelled(token);

        const frameSource = createCrawlFrameSource(generator, canvas, sourceOptions);
        const { width, height, totalFrames, transparentOutput } = frameSource;
        const workerCount = native ? 1 : Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
        const pool = createGifWorkerPool(workerCount);
        let paletteSource = null;

        const reportProgress = createExportProgressReporter('GIF export');
        const updateEta = createExportEtaTracker('GIF export', totalFrames);
        reportProgress(0);

        const cleanup = () => {
            pool.terminate();
            frameSource.destroy();
            if (paletteSource) paletteSource.destroy();
        };

        try {
            paletteSource = createCrawlFrameSource(generator, canvas, { ...sourceOptions, ignoreVds: true });
            const sampleIndices = new Set([0, paletteSource.introFrames + Math.floor(Math.max(1, paletteSource.framesPerCycle) / 2)]);
            for (let page = 0; page < Math.min(4, paletteSource.dasdecPageCount); page++) {
                sampleIndices.add(Math.min(totalFrames - 1, paletteSource.dasdecPageStartFrame(page)));
            }
            const sampleBuffers = [];
            for (const index of sampleIndices) {
                await paletteSource.renderAt(index);
                sampleBuffers.push(paletteSource.ctx.getImageData(0, 0, width, height).data.buffer);
            }
            paletteSource.destroy();
            paletteSource = null;

            const paletteResult = await pool.buildPalette(sampleBuffers, width, height, transparentOutput);
            if (isCancelled()) throw new Error('CANCELLED');
            const palette = paletteResult.palette;
            const format = paletteResult.format;
            let transparentIndex = -1;
            if (transparentOutput) {
                transparentIndex = palette.findIndex((color) => color.length > 3 && color[3] === 0);
            }
            const useTransparency = transparentIndex >= 0;

            const delay = Math.round(1000 / fps);
            const repeat = frameSource.repetitions <= 1 ? -1 : frameSource.repetitions - 1;
            const frameBytes = width * height * 4;
            const memoryBudget = native ? 48 * 1024 * 1024 : 192 * 1024 * 1024;
            const maxInFlightChunks = pool.size * 2;
            const maxInFlightFrames = Math.max(maxInFlightChunks, Math.floor(memoryBudget / frameBytes));
            const chunkSize = Math.max(1, Math.min(16, Math.floor(maxInFlightFrames / maxInFlightChunks)));

            const chunkResults = [];
            const inFlight = new Set();
            let framesDone = 0;
            let workerError = null;

            const waitForSlot = async () => {
                while (inFlight.size >= maxInFlightChunks && !workerError) {
                    await Promise.race(inFlight);
                }
                if (workerError) throw workerError;
            };

            for (let chunkStart = 0, chunkIndex = 0; chunkStart < totalFrames; chunkStart += chunkSize, chunkIndex++) {
                if (isCancelled()) throw new Error('CANCELLED');
                await waitForSlot();
                const frames = [];
                const chunkEnd = Math.min(totalFrames, chunkStart + chunkSize);
                for (let i = chunkStart; i < chunkEnd; i++) {
                    await frameSource.drawFrame(i);
                    frames.push(frameSource.ctx.getImageData(0, 0, width, height).data.buffer);
                }
                const slot = chunkIndex;
                const job = pool.encodeChunk({
                    frames,
                    width,
                    height,
                    palette,
                    format,
                    delay,
                    repeat,
                    first: chunkStart === 0,
                    transparent: useTransparency,
                    transparentIndex: useTransparency ? transparentIndex : 0
                }).then((result) => {
                    chunkResults[slot] = new Uint8Array(result.buffer);
                    framesDone += result.frames;
                    reportProgress(framesDone / totalFrames);
                    updateEta(framesDone);
                }).catch((error) => {
                    workerError = workerError || error;
                }).finally(() => {
                    inFlight.delete(job);
                });
                inFlight.add(job);
                await yieldToBrowser();
            }

            await Promise.all(Array.from(inFlight));
            if (workerError) throw workerError;
            if (isCancelled()) throw new Error('CANCELLED');

            const totalBytes = chunkResults.reduce((sum, part) => sum + part.length, 0) + 1;
            const out = new Uint8Array(totalBytes);
            let cursor = 0;
            chunkResults.forEach((part) => {
                out.set(part, cursor);
                cursor += part.length;
            });
            out[cursor] = 0x3B;
            chunkResults.length = 0;
            const blob = new Blob([out], { type: 'image/gif' });

            const reportSaveProgress = createExportProgressReporter('GIF save');
            reportSaveProgress(0);
            await saveFile(filename, blob, 'image/gif', {
                onProgress: (ratio) => reportSaveProgress(ratio),
                isCancelled,
            });
            crawlExportController.clear(token);
            reportSaveProgress(1);
            addStatus(
                'Crawl exported successfully!' +
                (showTime ? ` (Took: ${((performance.now() - startTime) / 1000).toFixed(2)} seconds)` : ''),
                'SUCCESS'
            );
        } catch (error) {
            const wasCancelled = isCancelled() || String(error?.message || error).includes('CANCELLED');
            crawlExportController.clear(token);
            if (wasCancelled) {
                addStatus('GIF export canceled.', 'WARN');
            } else {
                console.error('GIF export failed:', error);
                addStatus(`GIF export failed: ${error?.message || error}`, 'ERROR');
            }
        } finally {
            cleanup();
        }
    }

    function computeVideoBitrate(width, height, fps) {
        const estimated = Math.floor(width * height * fps * 0.3);
        return Math.max(2_000_000, Math.min(25_000_000, estimated));
    }

    const ENCODER_FRAME_STALL_MS = 15000;
    const ENCODER_FINALIZE_STALL_MS = 60000;

    function withEncoderWatchdog(promise, ms) {
        let timer = null;
        const watchdog = new Promise((_, reject) => {
            timer = setTimeout(() => {
                const error = new Error('The video encoder stopped responding.');
                error.encoderStalled = true;
                reject(error);
            }, ms);
        });
        return Promise.race([promise, watchdog]).finally(() => clearTimeout(timer));
    }

    function sameFramePixels(a, b) {
        if (!a || !b || a.length !== b.length) return false;
        const left = new Uint32Array(a.buffer, a.byteOffset, a.length >> 2);
        const right = new Uint32Array(b.buffer, b.byteOffset, b.length >> 2);
        for (let i = 0; i < left.length; i++) {
            if (left[i] !== right[i]) return false;
        }
        return true;
    }

    async function encodeVideoWithMediabunny(frameSource, { codec, container, bitrate, hardwareAcceleration = 'no-preference', onlyChanged = false, isCancelled, reportProgress, updateEta }) {
        const { canvas, ctx, width, height, fps, totalFrames, transparentOutput } = frameSource;
        const format = container === 'mp4'
            ? new Mp4OutputFormat({ fastStart: 'in-memory' })
            : new WebMOutputFormat();
        const output = new Output({ format, target: new BufferTarget() });
        const source = new CanvasSource(canvas, {
            codec,
            bitrate,
            keyFrameInterval: 1,
            alpha: transparentOutput ? 'keep' : 'discard',
            latencyMode: 'quality',
            hardwareAcceleration
        });
        output.addVideoTrack(source, { frameRate: fps });
        await withEncoderWatchdog(output.start(), ENCODER_FRAME_STALL_MS);

        try {
            let previousPixels = null;
            let lastAdded = -1;
            for (let i = 0; i < totalFrames; i++) {
                if (isCancelled()) {
                    await output.cancel();
                    return null;
                }
                await frameSource.drawFrame(i);
                let changed = true;
                if (onlyChanged) {
                    const pixels = ctx.getImageData(0, 0, width, height).data;
                    changed = !sameFramePixels(previousPixels, pixels);
                    if (changed) previousPixels = pixels;
                }
                if (changed) {
                    await withEncoderWatchdog(source.add(i / fps, 1 / fps), ENCODER_FRAME_STALL_MS);
                    lastAdded = i;
                }
                if (onlyChanged && i === totalFrames - 1 && lastAdded < i) {
                    await withEncoderWatchdog(source.add(i / fps, 1 / fps), ENCODER_FRAME_STALL_MS);
                }
                reportProgress((i + 1) / totalFrames);
                updateEta(i + 1);
                if ((i + 1) % EXPORT_FRAMES_PER_YIELD === 0) {
                    await yieldToBrowser();
                }
            }
            source.close();
            await withEncoderWatchdog(output.finalize(), ENCODER_FINALIZE_STALL_MS);
        } catch (error) {
            if (error && error.encoderStalled) {
                output.cancel().catch(() => { });
            } else {
                try { await output.cancel(); } catch (_) { }
            }
            throw error;
        }

        const buffer = output.target.buffer;
        if (!buffer || !buffer.byteLength) {
            return null;
        }
        return new Blob([buffer], { type: container === 'mp4' ? 'video/mp4' : 'video/webm' });
    }

    function encodeVideoWithSoftwareH264(frameSource, { bitrate, isCancelled, reportProgress, updateEta }) {
        const { ctx, width, height, fps, totalFrames } = frameSource;
        const MAX_IN_FLIGHT = 3;

        return new Promise((resolve, reject) => {
            const worker = new Worker(resolveWorkerUrl('./crawl-h264-worker.js'));
            let inFlight = 0;
            let nextFrame = 0;
            let finished = false;
            let finishRequested = false;
            let slotWaiter = null;

            const fail = (error) => {
                if (finished) return;
                finished = true;
                worker.terminate();
                reject(error);
            };

            const requestFinish = () => {
                if (finishRequested || finished) return;
                finishRequested = true;
                worker.postMessage({ type: 'finish' });
            };

            const pump = async () => {
                try {
                    while (nextFrame < totalFrames) {
                        if (isCancelled()) {
                            finished = true;
                            worker.terminate();
                            resolve(null);
                            return;
                        }
                        if (inFlight >= MAX_IN_FLIGHT) {
                            await new Promise((r) => { slotWaiter = r; });
                            continue;
                        }
                        const index = nextFrame++;
                        await frameSource.drawFrame(index);
                        const buffer = ctx.getImageData(0, 0, width, height).data.buffer;
                        inFlight++;
                        worker.postMessage({ type: 'frame', index, buffer }, [buffer]);
                        if ((index + 1) % EXPORT_FRAMES_PER_YIELD === 0) {
                            await yieldToBrowser();
                        }
                    }
                    if (inFlight === 0) {
                        requestFinish();
                    }
                } catch (error) {
                    fail(error);
                }
            };

            worker.onerror = (event) => fail(new Error(event.message || 'H.264 worker crashed'));
            worker.onmessage = (event) => {
                const msg = event.data || {};
                if (msg.type === 'ready') {
                    pump();
                } else if (msg.type === 'frameDone') {
                    inFlight--;
                    reportProgress((msg.index + 1) / totalFrames);
                    updateEta(msg.index + 1);
                    if (slotWaiter) {
                        const r = slotWaiter;
                        slotWaiter = null;
                        r();
                    } else if (nextFrame >= totalFrames && inFlight === 0) {
                        requestFinish();
                    }
                } else if (msg.type === 'done') {
                    finished = true;
                    worker.terminate();
                    resolve(new Blob([msg.buffer], { type: 'video/mp4' }));
                } else if (msg.type === 'fatal') {
                    fail(new Error(msg.error || 'H.264 encoder failed'));
                }
            };

            worker.postMessage({
                type: 'init',
                width,
                height,
                fps,
                kbps: Math.round(bitrate / 1000),
                speed: 5
            });
        });
    }

    async function exportAsVideo(canvas) {
        if (!window.crawlGenerator) {
            addStatus('The crawl is still loading. Try the export again in a moment.', 'WARN');
            return;
        }

        addStatus('Exporting crawl as video... Please wait.');
        const startTime = performance.now();
        const showTime = localStorage["showTime"];
        const generator = window.crawlGenerator;
        const native = isNativePlatform();
        const fpsChoice = readExportSelect('crawlExportVideoFps', VIDEO_EXPORT_FPS_OPTIONS, 60);
        const onlyChanged = fpsChoice === 'changed';
        const fps = onlyChanged ? TARGET_FRAMES_PER_SECOND : fpsChoice;
        const requestedFormat = readExportSelect('crawlExportVideoFormat', VIDEO_EXPORT_FORMAT_OPTIONS, 'auto');
        const hasWebCodecs = typeof VideoEncoder === 'function' && typeof VideoFrame === 'function';

        let cancelled = false;
        const token = crawlExportController.createToken(() => { cancelled = true; });
        const isCancelled = () => cancelled || crawlExportController.isCancelled(token);

        const baseOptions = {
            fps,
            transparent: true,
            readPixels: onlyChanged,
            maxWidth: native ? 1920 : 0,
            maxHeight: native ? 1080 : 0
        };
        let frameSource = createCrawlFrameSource(generator, canvas, baseOptions);

        try {
            const { width, height, transparentOutput } = frameSource;
            if (!frameSource.dasdecPageTimingExact) {
                addStatus(`At ${fps} FPS this screen's ${frameSource.dasdecRotationDelayMs} ms page changes can't be timed exactly. Pick "Only when changed" or a frame rate that divides evenly into ${frameSource.dasdecRotationDelayMs} ms.`, 'WARN');
            }
            const bitrate = computeVideoBitrate(width, height, fps);

            let codec = null;
            const candidates = transparentOutput
                ? ['vp9']
                : requestedFormat === 'mp4'
                    ? ['avc']
                    : requestedFormat === 'webm'
                        ? ['vp9', 'vp8']
                        : ['avc', 'vp9', 'vp8'];
            if (hasWebCodecs) {
                try {
                    codec = await getFirstEncodableVideoCodec(candidates, { width, height, bitrate });
                } catch (probeError) {
                    console.warn('Video codec probe failed:', probeError);
                    codec = null;
                }
            }

            if (transparentOutput && !codec) {
                addStatus('Transparent video export requires WebCodecs with VP9 support in this browser.', 'ERROR');
                crawlExportController.clear(token);
                return;
            }
            if (transparentOutput && requestedFormat === 'mp4') {
                addStatus('Transparent backgrounds are exported as WebM (VP9 with alpha); MP4 cannot carry transparency.', 'WARN');
            }

            let container = codec === 'avc' ? 'mp4' : 'webm';
            let blob = null;
            let reportProgress = createExportProgressReporter('Video export');
            let updateEta = createExportEtaTracker('Video export', frameSource.totalFrames);
            reportProgress(0);

            const restartFrameSource = (extra = {}) => {
                frameSource.destroy();
                frameSource = createCrawlFrameSource(generator, canvas, { ...baseOptions, ...extra });
                reportProgress = createExportProgressReporter('Video export');
                updateEta = createExportEtaTracker('Video export', frameSource.totalFrames);
                reportProgress(0);
            };

            const encodeWithWebCodecs = (attemptCodec, hardwareAcceleration) => encodeVideoWithMediabunny(frameSource, {
                codec: attemptCodec,
                container: attemptCodec === 'avc' ? 'mp4' : 'webm',
                bitrate,
                hardwareAcceleration,
                onlyChanged,
                isCancelled,
                reportProgress,
                updateEta
            });

            const rethrowUnlessStalled = (error) => {
                if (!error || !error.encoderStalled || isCancelled()) {
                    throw error;
                }
                console.warn('Video encoder stalled:', error);
            };

            let stalled = false;
            if (codec) {
                try {
                    blob = await encodeWithWebCodecs(codec, 'no-preference');
                } catch (error) {
                    rethrowUnlessStalled(error);
                    stalled = true;
                }
            }

            if (stalled) {
                let softwareCodec = null;
                try {
                    softwareCodec = await getFirstEncodableVideoCodec(candidates, { width, height, bitrate, hardwareAcceleration: 'prefer-software' });
                } catch (_) {
                    softwareCodec = null;
                }
                if (softwareCodec) {
                    addStatus('The browser\'s hardware video encoder stopped responding; restarting the export with its software encoder.', 'WARN');
                    restartFrameSource();
                    try {
                        blob = await encodeWithWebCodecs(softwareCodec, 'prefer-software');
                        codec = softwareCodec;
                        container = softwareCodec === 'avc' ? 'mp4' : 'webm';
                        stalled = false;
                    } catch (error) {
                        rethrowUnlessStalled(error);
                    }
                }
                if (stalled && transparentOutput) {
                    throw new Error('The video encoder stopped responding. Transparent video needs a working VP9 encoder; pick a solid background color to export MP4 instead.');
                }
            }

            if (!codec || stalled) {
                if (stalled) {
                    addStatus('The browser\'s video encoder stopped responding; restarting the export with the built-in H.264 encoder (slower, MP4 only).', 'WARN');
                } else if (requestedFormat === 'webm') {
                    addStatus('WebM encoding is not available in this browser; using the software H.264 encoder (MP4) instead.', 'WARN');
                } else {
                    addStatus('This browser lacks WebCodecs; using the software H.264 encoder (slower, MP4 only).', 'WARN');
                }
                if (onlyChanged) {
                    addStatus(`"Only when changed" needs the browser's video encoder; the built-in H.264 encoder writes every frame at ${fps} FPS instead.`, 'WARN');
                }
                container = 'mp4';
                restartFrameSource({ readPixels: true });
                blob = await encodeVideoWithSoftwareH264(frameSource, {
                    bitrate, isCancelled, reportProgress, updateEta
                });
            }

            if (isCancelled() || !blob) {
                crawlExportController.clear(token);
                addStatus(isCancelled() ? 'Video export canceled.' : 'No frames recorded for video export.', 'WARN');
                return;
            }

            const reportSaveProgress = createExportProgressReporter('Video save');
            reportSaveProgress(0);
            await saveFile(`crawl.${container}`, blob, container === 'mp4' ? 'video/mp4' : 'video/webm', {
                onProgress: (ratio) => reportSaveProgress(ratio),
                isCancelled,
            });
            crawlExportController.clear(token);
            reportSaveProgress(1);
            addStatus(
                'Crawl exported successfully!' +
                (showTime ? ` (Took: ${((performance.now() - startTime) / 1000).toFixed(2)} seconds)` : ''),
                'SUCCESS'
            );
        } catch (error) {
            const wasCancelled = isCancelled() || String(error?.message || error).includes('CANCELLED');
            crawlExportController.clear(token);
            if (wasCancelled) {
                addStatus('Video export canceled.', 'WARN');
            } else {
                console.error('Video export failed:', error);
                addStatus(`Video export failed: ${error?.message || error}`, 'ERROR');
            }
        } finally {
            frameSource.destroy();
        }
    }

    class TextCrawlGenerator {
        constructor(container) {
            this.container = container;
            this.canvas = document.createElement('canvas');
            this.ctx = this.canvas.getContext('2d');
            this.canvas.style.display = 'block';
            this.container.appendChild(this.canvas);
            this.text = "Hello from Wags!";
            this.speed = 2;
            this._speedPerSecond = this._computeSpeedPerSecond(this.speed);
            this.fontSize = 24;
            this.textColor = "#FFFFFF";
            this.bgColor = "#000000";
            this._transparentBg = false;
            this.isAnimating = false;
            this.offsetX = this.canvas.width;
            this.offsetY = this.canvas.height;
            this.startFromRightInitialized = false;
            this.msPerFrame = 1000 / 30;
            this.lastTimestamp = null;
            this.vdsMode = false;
            this.vdsState = null;
            this.fontFamily = 'Arial';
            this.fontStyle = 'normal';
            this.outlineColor = null;
            this.outlineWidth = 0;
            this.outlineJoin = 'round';
            this.bgImage = null;
            this.introImage = null;
            this.introMs = 0;
            this._introRemaining = 0;
            this.bgVideo = null;
            this.bgVideoRange = null;
            this.explicitWidth = null;
            this.explicitHeight = null;
            this.crawlInset = 0;
            this.crawlRestartDelay = 1000;
            this._restartDelayRemaining = 0;
            this._topLeftOffsetX = 0;
            this._topLeftOffsetY = 0;
            this._topLeftActive = false;
            this.repetitions = 0;
            this.crawlRepetitions = 0;
            this.kerningPercent = 0;
            this.textWidthPercent = DEFAULT_TEXT_WIDTH_PERCENT;
            this.textShadow = null;
            this._frameHistory = [];
            this._frameHistoryLimit = 15;
            this._responsiveViewportHandler = null;

            this._attachResponsiveViewportListener();
            window.addEventListener('resize', () => this.resizeCanvas());
            this.resizeCanvas();
        }

        getNextFrame() {
            if (!this.ctx || !this.canvas) {
                return null;
            }

            const deltaMs = Number.isFinite(this.msPerFrame) && this.msPerFrame > 0
                ? this.msPerFrame
                : TARGET_FRAME_MS;
            this._renderFrame({ deltaMs, advance: true });
            return this.canvas;
        }

        getPrevFrame() {
            if (!this.ctx || !this.canvas) {
                return null;
            }

            const snapshot = this._frameHistory.pop();
            if (snapshot) {
                this._restoreFrameState(snapshot);
            }
            this._renderFrame({ advance: false });
            return this.canvas;
        }

        resizeCanvas() {
            const width = Number.isFinite(this.explicitWidth) ? this.explicitWidth : this.container.clientWidth;
            const height = Number.isFinite(this.explicitHeight) ? this.explicitHeight : this.container.clientHeight;
            this._applyCanvasSize(width, height);
        }

        adjustSize(width, height) {
            const normalizedWidth = this._normalizeExplicitDimension(width);
            const normalizedHeight = this._normalizeExplicitDimension(height);
            this.explicitWidth = normalizedWidth;
            this.explicitHeight = normalizedHeight;
            const targetWidth = Number.isFinite(normalizedWidth) ? normalizedWidth : this.container.clientWidth;
            const targetHeight = Number.isFinite(normalizedHeight) ? normalizedHeight : this.container.clientHeight;
            this._applyCanvasSize(targetWidth, targetHeight);
        }

        _applyCanvasSize(width, height) {
            if (!this.canvas) {
                return;
            }
            const safeWidth = Number.isFinite(width) && width > 0 ? Math.round(width) : 1;
            const safeHeight = Number.isFinite(height) && height > 0 ? Math.round(height) : 1;
            const sizeChanged = this.canvas.width !== safeWidth || this.canvas.height !== safeHeight;
            if (sizeChanged) {
                this.canvas.width = safeWidth;
                this.canvas.height = safeHeight;
                this.offsetX = this.canvas.width / 2;
                this.offsetY = this.canvas.height / 2;
                this.startFromRightInitialized = false;
                this._invalidateVdsState();
                this._resetFrameHistory();
            }
            this._syncCanvasDisplaySize();
        }

        _normalizeExplicitDimension(value) {
            const parsed = Number(value);
            return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
        }

        _resolveCrawlInset() {
            const inset = Number.isFinite(this.crawlInset) ? this.crawlInset : 0;
            const halfWidth = Number.isFinite(this.canvas.width) ? this.canvas.width / 2 : 0;
            return Math.max(0, Math.min(halfWidth, inset));
        }

        _barSafeInset() {
            const bar = this.overlayBar;
            if (!bar || (bar.position !== 'safe_top' && bar.position !== 'safe_bottom')) {
                return 0;
            }
            const width = Number.isFinite(this.canvas.width) ? this.canvas.width : 0;
            return Math.round(width * CRAWL_BAR_SAFE_FRACTION);
        }

        _getEffectiveInset(rawInset) {
            const width = Number.isFinite(this.canvas.width) ? this.canvas.width : 0;
            const baseInset = Math.max(Number.isFinite(rawInset) ? Math.max(0, rawInset) : this._resolveCrawlInset(), this._barSafeInset());
            if (!width || baseInset <= 0) {
                return 0;
            }
            return baseInset * 2 < width ? baseInset : 0;
        }

        _computeCrawlBounds(maxLineWidth) {
            const canvasWidth = Number.isFinite(this.canvas.width) ? this.canvas.width : 0;
            const textWidth = Math.max(0, Number(maxLineWidth) || 0);
            const halfTextWidth = textWidth / 2;
            const inset = this._getEffectiveInset();
            return {
                start: canvasWidth + halfTextWidth,
                end: -halfTextWidth,
                inset,
                textWidth
            };
        }

        _computeTopLeftTranslation(blockWidth, lineCount) {
            const barRect = this._overlayBarRect();
            if (barRect) {
                return { x: 0, y: barRect.y + barRect.height / 2 + this._barInkMetrics().shift - this.canvas.height / 2 };
            }
            if (!this._topLeftActive) {
                return { x: 0, y: 0 };
            }
            const parseValue = (value) => {
                const parsed = Number(value);
                return Number.isFinite(parsed) ? parsed : 0;
            };
            const safeWidth = Math.max(0, Number(blockWidth) || 0);
            const safeLineCount = Math.max(1, Number(lineCount) || 1);
            const lineHeight = this.fontSize + 10;
            const blockHeight = safeLineCount * lineHeight;
            const canvasWidth = Number.isFinite(this.canvas.width) ? this.canvas.width : 0;
            const canvasHeight = Number.isFinite(this.canvas.height) ? this.canvas.height : 0;
            const defaultLeft = canvasWidth / 2 - safeWidth / 2;
            const defaultTop = canvasHeight / 2 - blockHeight / 2;
            const targetX = parseValue(this._topLeftOffsetX);
            const targetY = parseValue(this._topLeftOffsetY);
            const deltaX = Number.isFinite(targetX) ? targetX - defaultLeft : -defaultLeft;
            const deltaY = Number.isFinite(targetY) ? targetY - defaultTop : -defaultTop;
            return {
                x: Number.isFinite(deltaX) ? deltaX : 0,
                y: Number.isFinite(deltaY) ? deltaY : 0
            };
        }

        _runWithTopLeftTranslation(translation, drawFn) {
            if (typeof drawFn !== 'function') {
                return;
            }
            const shiftX = translation && Number.isFinite(translation.x) ? translation.x : 0;
            const shiftY = translation && Number.isFinite(translation.y) ? translation.y : 0;
            if (shiftX === 0 && shiftY === 0) {
                drawFn();
                return;
            }
            const originalX = this.offsetX;
            const originalY = this.offsetY;
            this.offsetX = originalX + shiftX;
            this.offsetY = originalY + shiftY;
            try {
                drawFn();
            } finally {
                this.offsetX = originalX;
                this.offsetY = originalY;
            }
        }

        _applyCrawlClip(ctx, insetOverride) {
            const inset = Number.isFinite(insetOverride) ? insetOverride : this._getEffectiveInset();
            const width = this.canvas.width;
            const height = this.canvas.height;
            if (!ctx || typeof ctx.save !== 'function' || inset <= 0) {
                return () => { };
            }
            const clipWidth = width - inset * 2;
            if (clipWidth <= 0) {
                return () => { };
            }
            ctx.save();
            ctx.beginPath();
            ctx.rect(inset, 0, clipWidth, height);
            ctx.clip();
            return () => ctx.restore();
        }

        _updateFrameTiming(timestamp) {
            let delta = this.msPerFrame;
            if (typeof timestamp === 'number') {
                if (this.lastTimestamp !== null) {
                    const frameDelta = timestamp - this.lastTimestamp;
                    if (frameDelta > 0) {
                        const smoothing = 0.1;
                        this.msPerFrame = (1 - smoothing) * this.msPerFrame + smoothing * frameDelta;
                        delta = frameDelta;
                    }
                }
                this.lastTimestamp = timestamp;
            }
            return delta > 0 ? delta : this.msPerFrame;
        }

        _computeSpeedPerSecond(value) {
            const parsed = Number(value);
            return Number.isFinite(parsed) ? parsed * TARGET_FRAMES_PER_SECOND : 0;
        }

        _getFrameSpeedStep(deltaMs) {
            const perSecond = Number.isFinite(this._speedPerSecond)
                ? this._speedPerSecond
                : this._computeSpeedPerSecond(this.speed);
            if (!perSecond) {
                return 0;
            }
            const safeDelta = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : this.msPerFrame;
            return perSecond * (safeDelta / 1000);
        }

        _handleRestartDelay(deltaMs, endThreshold, startOffset, resetCallback) {
            const resolvedDelay = Number.isFinite(this.crawlRestartDelay) ? this.crawlRestartDelay : 0;
            const safeDelta = Number.isFinite(deltaMs) ? deltaMs : this.msPerFrame;

            if (this.offsetX < endThreshold) {
                if (this._restartDelayRemaining <= 0) {
                    this._restartDelayRemaining = resolvedDelay;
                    this.offsetX = endThreshold;
                    return;
                }

                this.offsetX = endThreshold;
                if (this._restartDelayRemaining > 0 && safeDelta > 0) {
                    this._restartDelayRemaining = Math.max(0, this._restartDelayRemaining - safeDelta);
                }

                if (this._restartDelayRemaining === 0) {
                    this.offsetX = startOffset;
                    if (typeof resetCallback === 'function') {
                        resetCallback();
                    }
                }
                return;
            }

            this._restartDelayRemaining = 0;
        }

        _resetFrameHistory() {
            if (Array.isArray(this._frameHistory)) {
                this._frameHistory.length = 0;
            } else {
                this._frameHistory = [];
            }
        }

        _attachResponsiveViewportListener() {
            if (typeof ResizeObserver === 'function' && this.container) {
                this._containerResizeObserver = new ResizeObserver(() => this._syncCanvasDisplaySize());
                this._containerResizeObserver.observe(this.container);
            }
            this._windowResizeHandler = () => this._syncCanvasDisplaySize();
            window.addEventListener('resize', this._windowResizeHandler);
            if (!mobileCanvasMediaQuery) {
                return;
            }
            this._responsiveViewportHandler = () => this._syncCanvasDisplaySize();
            const handler = this._responsiveViewportHandler;
            if (typeof mobileCanvasMediaQuery.addEventListener === 'function') {
                mobileCanvasMediaQuery.addEventListener('change', handler);
            } else if (typeof mobileCanvasMediaQuery.addListener === 'function') {
                mobileCanvasMediaQuery.addListener(handler);
            }
        }

        _detachResponsiveViewportListener() {
            if (this._containerResizeObserver) {
                this._containerResizeObserver.disconnect();
                this._containerResizeObserver = null;
            }
            if (this._windowResizeHandler) {
                window.removeEventListener('resize', this._windowResizeHandler);
                this._windowResizeHandler = null;
            }
            if (!mobileCanvasMediaQuery || !this._responsiveViewportHandler) {
                return;
            }
            const handler = this._responsiveViewportHandler;
            if (typeof mobileCanvasMediaQuery.removeEventListener === 'function') {
                mobileCanvasMediaQuery.removeEventListener('change', handler);
            } else if (typeof mobileCanvasMediaQuery.removeListener === 'function') {
                mobileCanvasMediaQuery.removeListener(handler);
            }
            this._responsiveViewportHandler = null;
        }

        _syncCanvasDisplaySize() {
            if (!this.canvas) {
                return;
            }
            applyCanvasDisplaySize(this.canvas, this.canvas.width, this.canvas.height);
        }

        _cloneVdsState(state) {
            if (!state) {
                return null;
            }
            const cloneMetrics = state.charMetrics.map((metrics) => metrics.map((metric) => ({
                char: metric.char,
                offset: metric.offset,
                width: metric.width,
                state: metric.state
            })));
            return {
                key: state.key,
                lines: state.lines.slice(),
                charMetrics: cloneMetrics,
                lineWidths: state.lineWidths.slice(),
                maxLineWidth: state.maxLineWidth
            };
        }

        _captureFrameState() {
            return {
                offsetX: this.offsetX,
                restartDelayRemaining: this._restartDelayRemaining,
                startFromRightInitialized: this.startFromRightInitialized,
                introRemaining: this._introRemaining,
                vdsState: this.vdsMode ? this._cloneVdsState(this.vdsState) : null
            };
        }

        _recordFrameSnapshot() {
            if (!Array.isArray(this._frameHistory)) {
                this._frameHistory = [];
            }
            this._frameHistory.push(this._captureFrameState());
            const limit = Number.isFinite(this._frameHistoryLimit) && this._frameHistoryLimit > 0
                ? Math.floor(this._frameHistoryLimit)
                : 0;
            if (limit > 0 && this._frameHistory.length > limit) {
                this._frameHistory.splice(0, this._frameHistory.length - limit);
            }
        }

        _restoreFrameState(snapshot) {
            if (!snapshot) {
                return;
            }
            if (Number.isFinite(snapshot.offsetX)) {
                this.offsetX = snapshot.offsetX;
            }
            if (Number.isFinite(snapshot.restartDelayRemaining)) {
                this._restartDelayRemaining = snapshot.restartDelayRemaining;
            }
            if (typeof snapshot.startFromRightInitialized === 'boolean') {
                this.startFromRightInitialized = snapshot.startFromRightInitialized;
            }
            if (Number.isFinite(snapshot.introRemaining)) {
                this._introRemaining = snapshot.introRemaining;
            }
            if (snapshot.vdsState) {
                this.vdsState = this._cloneVdsState(snapshot.vdsState);
            }
        }

        _renderFrame(options = {}) {
            if (!this.ctx || !this.canvas) {
                return;
            }

            const { advance = true } = options;
            const deltaMs = Number.isFinite(options.deltaMs) && options.deltaMs > 0
                ? options.deltaMs
                : this.msPerFrame;

            if (this.introImage && this._introRemaining > 0) {
                this.ctx.drawImage(this.introImage, 0, 0, this.canvas.width, this.canvas.height);
                if (advance) {
                    this._recordFrameSnapshot();
                    this._introRemaining = Math.max(0, this._introRemaining - deltaMs);
                }
                return;
            }

            this._clearBackground();
            this.ctx.fillStyle = this.textColor;
            this.ctx.font = `${this.fontStyle || 'normal'} ${this.fontSize}px "${this.fontFamily || 'Arial'}"`;
            this.ctx.textBaseline = 'middle';
            this.ctx.lineJoin = this.outlineJoin;

            const lines = (this.text || '').split('\n');

            if (this.vdsMode) {
                this.ctx.textAlign = 'left';
                const renderText = createTextRenderer(this.ctx, this.outlineColor, this.outlineWidth,
                    this._textScaleX(), this.textShadow);
                const state = this._ensureVdsState(lines);
                const maxLineWidth = state.maxLineWidth || 0;
                const translation = this._computeTopLeftTranslation(maxLineWidth, lines.length);
                const translationX = Number.isFinite(translation.x) ? translation.x : 0;
                const bounds = this._computeCrawlBounds(maxLineWidth);
                const { start: startOffset, end: endOffset, inset } = bounds;
                const adjustedStartOffset = startOffset - translationX;
                const adjustedEndOffset = endOffset - translationX;
                const releaseClip = this._applyCrawlClip(this.ctx, inset);

                if (!this.startFromRightInitialized || !Number.isFinite(this.offsetX)) {
                    this.offsetX = adjustedStartOffset;
                    this.startFromRightInitialized = true;
                    this._restartDelayRemaining = 0;
                    this._resetVdsCharacters(state);
                    this._resetFrameHistory();
                }

                if (advance) {
                    this._recordFrameSnapshot();
                }

                this._runWithTopLeftTranslation(translation, () => {
                    if (advance) {
                        this._updateVdsCharacters(state, Number.isFinite(translation.x) ? translation.x : 0);
                    }
                    this._drawVdsLines(state, renderText);
                });
                releaseClip();

                if (!advance) {
                    return;
                }

                const frameStep = this._getFrameSpeedStep(deltaMs);
                if (frameStep) {
                    this.offsetX -= frameStep;
                }

                this._handleRestartDelay(deltaMs, adjustedEndOffset, adjustedStartOffset, () => {
                    this._resetVdsCharacters(state);
                });

                return;
            }

            this.ctx.textAlign = 'center';
            const frameScaleX = this._textScaleX();
            const renderText = createTextRenderer(this.ctx, this.outlineColor, this.outlineWidth,
                frameScaleX, this.textShadow);
            const maxLineWidth = this._maxLineWidth(lines, frameScaleX);
            const translation = this._computeTopLeftTranslation(maxLineWidth, lines.length);
            const translationX = Number.isFinite(translation.x) ? translation.x : 0;
            const bounds = this._computeCrawlBounds(maxLineWidth);
            const { start: startOffset, end: endOffset, inset } = bounds;
            const adjustedStartOffset = startOffset - translationX;
            const adjustedEndOffset = endOffset - translationX;
            const releaseClip = this._applyCrawlClip(this.ctx, inset);

            if (!this.startFromRightInitialized || !Number.isFinite(this.offsetX)) {
                this.offsetX = adjustedStartOffset;
                this.startFromRightInitialized = true;
                this._restartDelayRemaining = 0;
                this._resetFrameHistory();
            }

            if (advance) {
                this._recordFrameSnapshot();
            }

            this._runWithTopLeftTranslation(translation, () => {
                lines.forEach((line, index) => {
                    const verticalOffset = index - (lines.length - 1) / 2;
                    const y = this.offsetY + verticalOffset * (this.fontSize + 10);
                    renderText(line, this.offsetX, y);
                });
            });
            releaseClip();

            if (!advance) {
                return;
            }

            const frameStep = this._getFrameSpeedStep(deltaMs);
            if (frameStep) {
                this.offsetX -= frameStep;
            }

            this._handleRestartDelay(deltaMs, adjustedEndOffset, adjustedStartOffset);
        }

        setTopLeftOffsetX(offsetX) {
            this._topLeftOffsetX = offsetX;
            this._topLeftActive = true;
            this._resetFrameHistory();
        }

        setTopLeftOffsetY(offsetY) {
            this._topLeftOffsetY = offsetY;
            this._topLeftActive = true;
            this._resetFrameHistory();
        }

        clearTopLeftOffset() {
            if (!this._topLeftActive) {
                return;
            }
            this._topLeftActive = false;
            this._resetFrameHistory();
        }

        setRepetitions(count) {
            const parsed = Number(count);
            if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 10) {
                this.repetitions = Math.round(parsed);
                this.crawlRepetitions = this.repetitions;
            }
        }

        setCrawlInset(inset) {
            const parsed = Number(inset);
            if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 500) {
                this.crawlInset = parsed;
                this.startFromRightInitialized = false;
                this._restartDelayRemaining = 0;
                this._invalidateVdsState();
                this._resetFrameHistory();
            }
        }

        setCrawlRestartDelay(delay) {
            const parsed = Number(delay);
            if (Number.isFinite(parsed) && parsed >= 500 && parsed <= 60000) {
                this.crawlRestartDelay = parsed;
                this._restartDelayRemaining = 0;
                this._resetFrameHistory();
            }
        }

        setText(text) {
            this.text = text;
            this.startFromRightInitialized = false;
            this._invalidateVdsState();
            this._resetFrameHistory();
        }

        setFontFamily(fontFamily) {
            this.fontFamily = fontFamily;
        }

        setFontStyle(fontStyle) {
            this.fontStyle = fontStyle;
        }

        setSpeed(speed) {
            const parsed = Number(speed);
            if (Number.isFinite(parsed)) {
                this.speed = parsed;
                this._speedPerSecond = this._computeSpeedPerSecond(parsed);
                this._resetFrameHistory();
            }
        }

        setKerning(kerning) {
            const parsed = Number(kerning);
            if (Number.isFinite(parsed)) {
                this.kerningPercent = parsed;
                const px = (parsed / 100) * this.fontSize;
                this.ctx.letterSpacing = `${px}px`;
                this.startFromRightInitialized = false;
                this._invalidateVdsState();
                this._resetFrameHistory();
            }
        }

        _textScaleX() {
            return normalizeTextScale(this.textWidthPercent);
        }

        /**
         * measureText on a crawl-length string is not cheap, and the widest line only
         * changes when the text, font, spacing or width scale does -- never per frame.
         * The key covers every input, so the cache invalidates itself rather than relying
         * on callers to remember.
         */
        _maxLineWidth(lines, scaleX) {
            const key = this.ctx.font + '|' + this.ctx.letterSpacing + '|' + scaleX + '|' + this.text;
            if (this._lineWidthKey === key && Number.isFinite(this._lineWidthValue)) {
                return this._lineWidthValue;
            }
            let widest = 0;
            for (let i = 0; i < lines.length; i++) {
                const width = measureScaledWidth(this.ctx, lines[i], scaleX);
                if (width > widest) widest = width;
            }
            this._lineWidthKey = key;
            this._lineWidthValue = widest;
            return widest;
        }

        setTextWidth(percent) {
            const parsed = Number(percent);
            if (Number.isFinite(parsed)) {
                this.textWidthPercent = clampTextWidthPercent(parsed);
                this.startFromRightInitialized = false;
                this._invalidateVdsState();
                this._resetFrameHistory();
            }
        }

        setFontSize(size) {
            const parsed = Number(size);
            if (Number.isFinite(parsed) && parsed > 0) {
                this.fontSize = parsed;
                if (this.kerningPercent) {
                    const px = (this.kerningPercent / 100) * parsed;
                    this.ctx.letterSpacing = `${px}px`;
                }
                this.startFromRightInitialized = false;
                this._invalidateVdsState();
                this._resetFrameHistory();
            }
        }

        setTextColor(color) {
            this.textColor = color;
        }

        setBgColor(color) {
            this.bgColor = color;
            this._transparentBg = this._isTransparentColor(color);
        }

        _isTransparentColor(color) {
            if (typeof color !== 'string') {
                return false;
            }
            const normalized = color.trim().toLowerCase();
            if (normalized === 'transparent') {
                return true;
            }
            if (!normalized.startsWith('rgba(')) {
                return false;
            }
            const channels = normalized.slice(5, -1).split(',');
            if (channels.length < 4) {
                return false;
            }
            const alpha = Number(channels[3]);
            return Number.isFinite(alpha) && alpha <= 0;
        }

        _clearBackground() {
            if (!this.ctx) {
                return;
            }

            const width = this.canvas.width;
            const height = this.canvas.height;
            const video = this.bgVideo;

            if (video && Number.isFinite(width) && Number.isFinite(height)) {
                if (this.isAnimating) {
                    this._keepBgVideoInRange();
                }
                const haveCurrentData = typeof HTMLMediaElement !== 'undefined'
                    ? HTMLMediaElement.HAVE_CURRENT_DATA
                    : 2;
                const held = video.seeking && this._bgVideoHold && this._bgVideoHold.__video === video ? this._bgVideoHold : null;
                if (video.readyState >= haveCurrentData || held) {
                    drawMediaFitted(this.ctx, video.readyState >= haveCurrentData ? video : held, width, height, this.bgVideoFit, videoLetterboxFill(this));
                    drawCrawlBar(this.ctx, this._overlayBarRect(), 1, 1);
                    return;
                }
            }

            if (this.bgImage && Number.isFinite(width) && Number.isFinite(height)) {
                this.ctx.drawImage(this.bgImage, 0, 0, width, height);
                drawCrawlBar(this.ctx, this._overlayBarRect(), 1, 1);
                return;
            }

            if (this._transparentBg) {
                clearContextFully(this.ctx, width, height);
                return;
            }
            const fill = this.bgColor || '#000000';
            this.ctx.fillStyle = fill;
            this.ctx.fillRect(0, 0, width, height);
        }

        setBgImage(image) {
            this.bgImage = image;
        }

        setIntro(image, ms) {
            const nextImage = image || null;
            const nextMs = nextImage && Number.isFinite(ms) && ms > 0 ? ms : 0;
            if (nextImage === this.introImage && nextMs === this.introMs) {
                return;
            }
            this.introImage = nextMs ? nextImage : null;
            this.introMs = nextMs;
            this._introRemaining = nextMs;
            this._resetFrameHistory();
        }

        setBgVideo(video, fit = 'stretch') {
            const previous = this.bgVideo;
            this.bgVideo = video || null;
            this.bgVideoFit = CRAWL_VIDEO_FITS.has(fit) ? fit : 'stretch';
            if (previous && previous !== this.bgVideo) {
                try { previous.pause(); } catch (err) { }
                this._bgVideoHold = null;
            }
            if (this.bgVideo && this.isAnimating) {
                this._playBgVideo();
            }
        }

        setBgVideoRange(start, end, stopAtEnd) {
            const parsedStart = Number(start);
            const parsedEnd = Number(end);
            this.bgVideoRange = {
                start: start !== '' && Number.isFinite(parsedStart) && parsedStart > 0 ? parsedStart : 0,
                end: end !== '' && Number.isFinite(parsedEnd) && parsedEnd > 0 ? parsedEnd : 0,
                stopAtEnd: Boolean(stopAtEnd)
            };
            const video = this.bgVideo;
            if (!video || this.isAnimating) return;
            const clip = this._bgVideoClip();
            const outside = video.currentTime < clip.start || (clip.end > clip.start && video.currentTime >= clip.end);
            if (outside && video.readyState >= 1) {
                video.addEventListener('seeked', () => {
                    if (!this.isAnimating && this.bgVideo === video) this._renderFrame({ advance: false });
                }, { once: true });
                video.currentTime = clip.start;
            }
        }

        _bgVideoClip() {
            const video = this.bgVideo;
            return resolveBgVideoRange(this.bgVideoRange, video ? video.duration : 0);
        }

        _keepBgVideoInRange() {
            const video = this.bgVideo;
            if (!video || video.seeking || video.readyState < 1) return;
            const clip = this._bgVideoClip();
            if (!(clip.end > clip.start)) return;
            const ranged = clip.start > 0 || clip.end < video.duration;
            if (video.loop === ranged) video.loop = !ranged;
            if (video.ended || video.currentTime >= clip.end || video.currentTime < clip.start - 0.05) {
                this._holdBgVideoFrame();
                video.currentTime = clip.start;
                if (video.paused) this._playBgVideo();
            }
        }

        _holdBgVideoFrame() {
            const video = this.bgVideo;
            if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
            const hold = this._bgVideoHold || (this._bgVideoHold = document.createElement('canvas'));
            if (hold.width !== video.videoWidth) hold.width = video.videoWidth;
            if (hold.height !== video.videoHeight) hold.height = video.videoHeight;
            hold.getContext('2d').drawImage(video, 0, 0, hold.width, hold.height);
            hold.__video = video;
        }

        setOverlayBar(bar) {
            this.overlayBar = bar ? {
                position: CRAWL_BAR_POSITIONS.includes(bar.position) ? bar.position : 'top',
                y: Number.isFinite(Number(bar.y)) ? Math.max(0, Number(bar.y)) : 0,
                height: Number.isFinite(Number(bar.height)) ? Math.max(0, Number(bar.height)) : 0,
                color: bar.color || '#000000',
                opacity: Number.isFinite(Number(bar.opacity)) ? Math.max(0, Math.min(1, Number(bar.opacity))) : 1
            } : null;
            this.startFromRightInitialized = false;
            this._resetFrameHistory();
        }

        _overlayBarRect() {
            const bar = this.overlayBar;
            const canvasHeight = this.canvas && Number.isFinite(this.canvas.height) ? this.canvas.height : 0;
            if (!bar || !canvasHeight) {
                return null;
            }
            const lineCount = Math.max(1, (this.text || '').split('\n').length);
            const lineHeight = Math.max(this.fontSize, this._barInkMetrics().height);
            const autoHeight = Math.round(lineCount * (lineHeight + 10) + this.fontSize * 0.6);
            const height = Math.min(canvasHeight, bar.height > 0 ? bar.height : autoHeight);
            const safeY = Math.round(canvasHeight * CRAWL_BAR_SAFE_FRACTION);
            let y = 0;
            if (bar.position === 'bottom') {
                y = canvasHeight - height;
            } else if (bar.position === 'custom') {
                y = Math.min(Math.max(0, bar.y), canvasHeight - height);
            } else if (bar.position === 'safe_top') {
                y = Math.min(safeY, canvasHeight - height);
            } else if (bar.position === 'safe_bottom') {
                y = Math.max(0, canvasHeight - safeY - height);
            }
            const canvasWidth = Number.isFinite(this.canvas.width) ? this.canvas.width : 0;
            const x = this._getEffectiveInset();
            return { x, y, width: Math.max(0, canvasWidth - x * 2), height, color: bar.color, opacity: bar.opacity };
        }

        _barInkMetrics() {
            const size = Number(this.fontSize) || 0;
            const ctx = this._inkCtx || (this._inkCtx = document.createElement('canvas').getContext('2d'));
            if (!ctx || !(size > 0)) {
                return { shift: 0, height: size };
            }
            ctx.font = `${this.fontStyle || 'normal'} ${size}px "${this.fontFamily || 'Arial'}"`;
            ctx.textBaseline = 'middle';
            const metrics = ctx.measureText('Hg');
            const top = Number(metrics.actualBoundingBoxAscent);
            const bottom = Number(metrics.actualBoundingBoxDescent);
            if (!Number.isFinite(top) || !Number.isFinite(bottom) || !(top + bottom > 0)) {
                return { shift: 0, height: size };
            }
            return { shift: (top - bottom) / 2, height: top + bottom };
        }

        _playBgVideo() {
            const video = this.bgVideo;
            if (!video || !video.paused) return;
            const played = video.play();
            if (played && typeof played.catch === 'function') {
                played.catch((err) => console.warn('The background video could not start:', err));
            }
        }

        _pauseBgVideo(rewind = false) {
            const video = this.bgVideo;
            if (!video) return;
            try { video.pause(); } catch (err) { }
            const clipStart = this._bgVideoClip().start;
            if (rewind && video.currentTime !== clipStart) {
                video.currentTime = clipStart;
            }
        }

        setOutlineColor(color) {
            this.outlineColor = color;
        }

        setOutlineWidth(width) {
            const parsed = Number(width);
            if (Number.isFinite(parsed) && parsed >= 0) {
                this.outlineWidth = parsed;
            }
        }

        setOutlineJoin(join) {
            this.outlineJoin = join;
        }

        getCrawlText() {
            return this.text;
        }

        setVDSMode(enabled) {
            const next = Boolean(enabled);
            if (this.vdsMode !== next) {
                this.vdsMode = next;
                this.startFromRightInitialized = false;
                this._invalidateVdsState();
                this._resetFrameHistory();
            }
        }

        _invalidateVdsState() {
            this.vdsState = null;
        }

        _ensureVdsState(lines) {
            const normalizedLines = Array.isArray(lines) ? lines : [];
            const key = normalizedLines.join('\n');

            if (this.vdsState && this.vdsState.key === key) {
                return this.vdsState;
            }

            const lineWidths = [];
            const vdsScaleX = this._textScaleX();
            const charMetrics = normalizedLines.map((line) => {
                const metrics = [];
                const characters = Array.from(line);
                let cursor = 0;

                characters.forEach((char) => {
                    const measuredChar = char === '' ? ' ' : char;
                    const width = measureScaledWidth(this.ctx, measuredChar, vdsScaleX);
                    metrics.push({
                        char,
                        offset: cursor,
                        width,
                        state: 'hidden'
                    });
                    cursor += width;
                });

                lineWidths.push(cursor);
                return metrics;
            });

            const maxLineWidth = lineWidths.reduce((maxWidth, width) => Math.max(maxWidth, width), 0);

            this.vdsState = {
                key,
                lines: normalizedLines.slice(),
                charMetrics,
                lineWidths,
                maxLineWidth
            };

            return this.vdsState;
        }

        _resetVdsCharacters(state) {
            state.charMetrics.forEach((metrics) => {
                metrics.forEach((metric) => {
                    metric.state = 'hidden';
                });
            });
        }

        _updateVdsCharacters(state, translationX = 0) {
            const inset = this._getEffectiveInset();
            const viewportLeft = inset;
            const viewportRight = Math.max(inset, this.canvas.width - inset);

            state.charMetrics.forEach((metrics, lineIdx) => {
                const width = state.lineWidths[lineIdx] || 0;
                const lineLeft = this.offsetX + translationX - width / 2;

                metrics.forEach((metric) => {
                    const charLeft = lineLeft + metric.offset;
                    const charRight = charLeft + metric.width;
                    metric.state = vdsCharacterFits(charLeft, charRight, viewportLeft, viewportRight) ? 'visible' : 'hidden';
                });
            });
        }

        _drawVdsLines(state, renderText) {
            const lineHeight = this.fontSize + 10;
            const totalLines = state.lines.length;
            const drawChar = (typeof renderText === 'function')
                ? renderText
                : (text, x, y) => this.ctx.fillText(text, x, y);

            for (let lineIdx = 0; lineIdx < totalLines; lineIdx++) {
                const verticalOffset = lineIdx - (totalLines - 1) / 2;
                const y = this.offsetY + verticalOffset * lineHeight;
                const metrics = state.charMetrics[lineIdx];
                const width = state.lineWidths[lineIdx] || 0;
                const lineLeft = this.offsetX - width / 2;

                for (let charIdx = 0; charIdx < metrics.length; charIdx++) {
                    const metric = metrics[charIdx];
                    if (metric.state !== 'visible') continue;
                    drawChar(metric.char, lineLeft + metric.offset, y);
                }
            }
        }

        _updateButtons(disabled) {
            const pauseCrawlButton = document.getElementById('pauseCrawl');
            const stopCrawlButton = document.getElementById('stopCrawl');
            const exportAsGIFButton = document.getElementById('exportCrawlGIF');
            const exportAsVideoButton = document.getElementById('exportCrawlVideo');
            const copyCrawlTextButton = document.getElementById('copyCrawlText');
            const nextFrameButton = document.getElementById('nextFrame');
            const prevFrameButton = document.getElementById('prevFrame');

            pauseCrawlButton.disabled = disabled;
            stopCrawlButton.disabled = disabled;
            exportAsGIFButton.disabled = disabled;
            exportAsVideoButton.disabled = disabled;
            copyCrawlTextButton.disabled = disabled;
            nextFrameButton.disabled = disabled;
            prevFrameButton.disabled = disabled;
        }

        start() {
            if (!this.isAnimating) {
                this.isAnimating = true;
                this.startFromRightInitialized = false;
                this.lastTimestamp = null;
                this._restartDelayRemaining = 0;
                this._introRemaining = this.introMs;
                this._resetFrameHistory();
                this._playBgVideo();
                requestAnimationFrame((timestamp) => this.animate(timestamp));
            }
        }

        stop() {
            const lines = (this.text || '').split('\n');
            this.isAnimating = false;
            this.lastTimestamp = null;
            const video = this.bgVideo;
            if (video && video.currentTime !== this._bgVideoClip().start) {
                video.addEventListener('seeked', () => {
                    if (!this.isAnimating && this.bgVideo === video) this.stop();
                }, { once: true });
            }
            this._pauseBgVideo(true);

            this.ctx.font = `${this.fontStyle || 'normal'} ${this.fontSize}px "${this.fontFamily || 'Arial'}"`;
            this.ctx.textAlign = 'center';
            this.ctx.textBaseline = 'middle';

            const maxLineWidth = this._maxLineWidth(lines, this._textScaleX());

            const bounds = this._computeCrawlBounds(maxLineWidth);
            this.offsetX = Number.isFinite(bounds.start) ? bounds.start : this.canvas.width / 2;
            this.offsetY = this.canvas.height / 2;
            this.startFromRightInitialized = false;
            this._restartDelayRemaining = 0;
            this._resetFrameHistory();

            this._clearBackground();
            this.ctx.fillStyle = this.textColor;
            this.ctx.lineJoin = this.outlineJoin;
            const renderText = createTextRenderer(this.ctx, this.outlineColor, this.outlineWidth,
                this._textScaleX(), this.textShadow);
            const releaseClip = this._applyCrawlClip(this.ctx, bounds.inset);

            const translation = this._computeTopLeftTranslation(maxLineWidth, lines.length);
            this._runWithTopLeftTranslation(translation, () => {
                lines.forEach((line, index) => {
                    const verticalOffset = index - (lines.length - 1) / 2;
                    const y = this.offsetY + verticalOffset * (this.fontSize + 10);
                    renderText(line, this.offsetX, y);
                });
            });
            releaseClip();
        }

        pause() {
            this.isAnimating = false;
            this.lastTimestamp = null;
            this._restartDelayRemaining = 0;
            this._pauseBgVideo();
        }

        unpause() {
            if (!this.isAnimating) {
                this.isAnimating = true;
                this.lastTimestamp = null;
                this._playBgVideo();
                requestAnimationFrame((timestamp) => this.animate(timestamp));
            }
        }

        animate(timestamp) {
            if (!this.isAnimating) return;

            const deltaMs = this._updateFrameTiming(timestamp);
            this._renderFrame({ deltaMs, advance: true });
            requestAnimationFrame((nextTimestamp) => this.animate(nextTimestamp));
        }
    }

    function crawlSenderOverride() {
        const el = document.getElementById('crawlOverrideSender');
        const sender = el ? el.value.trim() : '';
        return sender || null;
    }

    async function header_to_readable(rawHeader, tzLocal, tzName, endecMode, senderOverride = null) {
        const regex = window.EASREGEX;

        if (senderOverride) {
            try {
                return E2T(rawHeader, endecMode, false, tzLocal && tzName == '' ? tzLocal : tzName, senderOverride);
            } catch (err) {
                return null;
            }
        }

        if (!regex.test(rawHeader.trim())) return null;

        if (tzLocal && tzName == '') {
            const eas = E2T(rawHeader, endecMode, false, tzLocal);
            return eas;
        }

        else {
            const eas = E2T(rawHeader, endecMode, false, tzName);
            return eas;
        }
    }

    function toEvenDimension(value) {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? Math.round(parsed / 2) * 2 : null;
    }

    function getRequestedCrawlDimensions() {
        const widthInput = document.getElementById('crawlWidth');
        const heightInput = document.getElementById('crawlHeight');
        return {
            width: widthInput ? toEvenDimension(widthInput.value) : null,
            height: heightInput ? toEvenDimension(heightInput.value) : null,
        };
    }

    function commitCrawlDimensionInputs() {
        for (const id of ['crawlWidth', 'crawlHeight']) {
            const input = document.getElementById(id);
            if (!input) continue;
            const even = toEvenDimension(input.value);
            if (even === null) continue;
            const next = String(even);
            if (input.value !== next) input.value = next;
        }
    }

    function applyCrawlSizeToGenerator(generator = window.crawlGenerator) {
        if (!generator) return;
        const { width, height } = getRequestedCrawlDimensions();
        generator.adjustSize(width, height);
    }

    function getFileFromInput(inputId) {
        const input = document.getElementById(inputId);
        if (!input || !input.files || !input.files[0]) {
            return (window.__nativeCrawlFiles && window.__nativeCrawlFiles[inputId]) || null;
        }
        return input.files[0];
    }

    async function loadImageFromInput(inputId) {
        const file = getFileFromInput(inputId);
        if (!file) return null;
        return new Promise((resolve) => {
            const objectUrl = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(objectUrl);
                resolve(img);
            };
            img.onerror = () => {
                URL.revokeObjectURL(objectUrl);
                resolve(null);
            };
            img.src = objectUrl;
        });
    }

    function parseBackgroundSelectionValue(value) {
        if (typeof value !== 'string') {
            return null;
        }
        const colonIndex = value.indexOf(':');
        if (colonIndex <= 0) {
            return null;
        }
        const type = value.slice(0, colonIndex).trim();
        const source = value.slice(colonIndex + 1).trim();
        if (!source) {
            return null;
        }
        return { type, source };
    }

    const ALERT_PICKER_SOURCES = new Set(['easyplus', 'easyplus_gray', EASYPLUS_GREEN_SOURCE, 'atari_800xl', PSC_902_SOURCE, ...EASYCAP_SOURCES]);

    function premadeUsesAlertPickers(value) {
        const descriptor = parseBackgroundSelectionValue(value);
        if (!descriptor) {
            return false;
        }
        return descriptor.type === SCREEN_TYPE || ALERT_PICKER_SOURCES.has(descriptor.source);
    }

    function syncEasyplusSettingsVisibility(value) {
        const settings = document.getElementById('easyplusSettings');
        if (!settings) {
            return;
        }
        settings.style.display = premadeUsesAlertPickers(value) ? 'block' : 'none';
        const green = document.getElementById('easyplusGreenSettings');
        if (green) {
            green.style.display = value === EASYPLUS_GREEN_PREMADE ? 'block' : 'none';
        }
        syncSpanishEventPlaceholder();
        syncEasycapSettingsVisibility(value);
    }

    let alertPickersSuppressed = false;
    let nativePremadeCrawlMode = '';

    function readAlertPickerChoice() {
        if (alertPickersSuppressed) {
            return { originator: '', eventCode: '' };
        }
        const read = (id) => {
            const node = document.getElementById(id);
            return node && typeof node.value === 'string' ? node.value.trim() : '';
        };
        return {
            originator: read('easyplusOriginator'),
            eventCode: read('easyplusEventCode')
        };
    }

    function setNumericInputValue(id, value, options = {}) {
        const input = document.getElementById(id);
        if (!input || !Number.isFinite(value)) {
            return false;
        }
        const { allowZero = false } = options;
        const normalized = Math.round(value);
        if (!allowZero && normalized <= 0) {
            return false;
        }
        if (allowZero && normalized < 0) {
            return false;
        }
        const nextValue = String(normalized);
        if (input.value === nextValue) {
            return false;
        }
        input.value = nextValue;
        return true;
    }

    function getPremadeTopLeft(path) {
        const layout = PREMADE_BACKGROUND_LAYOUTS[path];
        const x = layout && layout.topLeft && Number(layout.topLeft.x);
        const y = layout && layout.topLeft && Number(layout.topLeft.y);
        return {
            x: Number.isFinite(x) ? x : 0,
            y: Number.isFinite(y) ? y : 0
        };
    }

    async function loadImageFromSource(src) {
        if (!src) return null;
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = src;
        });
    }

    async function loadMediaElementFromSource(type, source) {
        if (type === 'image') {
            return loadImageFromSource(source);
        }
        return null;
    }

    const PREMADE_LOCKABLE_INPUT_IDS = Object.freeze([
        'crawlWidth', 'crawlHeight', 'crawlInset', 'crawlTopLeftPixelX', 'crawlTopLeftPixelY'
    ]);
    const TOP_LEFT_INPUT_IDS = new Set(['crawlTopLeftPixelX', 'crawlTopLeftPixelY']);
    const premadeControlledInputIds = new Set();

    function clearPremadeInputLocks() {
        premadeControlledInputIds.clear();
        syncPremadeInputLocks();
    }

    function syncPremadeInputLocks() {
        const modeSelect = document.getElementById('crawlBackgroundMode');
        const premadeActive = !!modeSelect && modeSelect.value === 'premade';
        const manualToggle = document.getElementById('crawlTopLeftManual');
        const autoCentered = !premadeActive && !!manualToggle && !manualToggle.checked;
        let lockedAny = false;

        for (const id of PREMADE_LOCKABLE_INPUT_IDS) {
            const input = document.getElementById(id);
            if (!input) continue;
            const premadeLocked = premadeActive && premadeControlledInputIds.has(id);
            const centeredLocked = autoCentered && TOP_LEFT_INPUT_IDS.has(id);
            input.disabled = premadeLocked || centeredLocked;
            if (premadeLocked) {
                input.setAttribute('title', 'Set by the selected pre-made background.');
                lockedAny = true;
            } else if (centeredLocked) {
                input.setAttribute('title', 'Tick "Position the crawl manually" to set this.');
            } else {
                input.removeAttribute('title');
            }
        }

        if (manualToggle) {
            manualToggle.disabled = premadeActive;
            manualToggle.title = premadeActive
                ? 'The selected pre-made background positions the crawl for you.'
                : '';
        }

        const note = document.getElementById('crawlPremadeLockNote');
        if (note) {
            note.hidden = !lockedAny;
        }
    }

    function updateCrawlControlsFromAsset(meta = {}, options = {}) {
        const generator = options.generator || window.crawlGenerator;
        const { width, height, inset, topLeft } = meta;
        const controlled = options.premade ? premadeControlledInputIds : null;
        let sizeAvailable = false;

        if (Number.isFinite(width) && width > 0) {
            setNumericInputValue('crawlWidth', width, { allowZero: false });
            if (controlled) controlled.add('crawlWidth');
            sizeAvailable = true;
        }

        if (Number.isFinite(height) && height > 0) {
            setNumericInputValue('crawlHeight', height, { allowZero: false });
            if (controlled) controlled.add('crawlHeight');
            sizeAvailable = true;
        }

        if (sizeAvailable) {
            commitCrawlDimensionInputs();
            applyCrawlSizeToGenerator(generator);
        }

        if (Number.isFinite(inset)) {
            setNumericInputValue('crawlInset', inset, { allowZero: true });
            if (controlled) controlled.add('crawlInset');
            if (generator) {
                generator.setCrawlInset(inset);
            }
        }

        if (topLeft && typeof topLeft === 'object') {
            if (Number.isFinite(topLeft.x)) {
                setNumericInputValue('crawlTopLeftPixelX', topLeft.x, { allowZero: true });
                if (controlled) controlled.add('crawlTopLeftPixelX');
                if (generator) {
                    generator.setTopLeftOffsetX(topLeft.x);
                }
            }
            if (Number.isFinite(topLeft.y)) {
                setNumericInputValue('crawlTopLeftPixelY', topLeft.y, { allowZero: true });
                if (controlled) controlled.add('crawlTopLeftPixelY');
                if (generator) {
                    generator.setTopLeftOffsetY(topLeft.y);
                }
            }
        }

        if (controlled) {
            syncPremadeInputLocks();
        }

        return sizeAvailable;
    }

    let premadeSizingRequestToken = 0;
    async function requestPremadeBackgroundSizing() {
        const premadeSelect = document.getElementById('crawlBackgroundPremadeSelect');
        if (!premadeSelect) return;
        const descriptor = parseBackgroundSelectionValue(premadeSelect.value);
        if (!descriptor) {
            clearPremadeInputLocks();
            return;
        }
        clearPremadeInputLocks();
        const requestId = ++premadeSizingRequestToken;
        if (descriptor.type === SCREEN_TYPE) {
            const screen = getScreen(descriptor.source);
            if (screen) {
                updateCrawlControlsFromAsset({
                    width: screen.width,
                    height: screen.height,
                    inset: screen.crawl.enabled ? screen.crawl.inset : undefined,
                    topLeft: screenTopLeft(screen)
                }, { premade: true });
            }
            return;
        }
        let initialTopLeft;
        if (descriptor.source === 'easyplus_gray') {
            const eventCodeInput = document.getElementById('easyplusEventCode');
            const eventCode = eventCodeInput ? eventCodeInput.value : '';
            if (eventCode) {
                const usesTwoPlusLayout = await determineEasyplusMode2UsesTwoPlusLayout(eventCode);
                if (requestId !== premadeSizingRequestToken) {
                    return;
                }
                const layoutKey = usesTwoPlusLayout ? `${descriptor.source}_2plus` : descriptor.source;
                initialTopLeft = getPremadeTopLeft(layoutKey);
            } else {
                initialTopLeft = getPremadeTopLeft(descriptor.source);
            }
        } else {
            initialTopLeft = getPremadeTopLeft(descriptor.source);
        }

        if (isDasdecSource(descriptor.source)) {
            updateCrawlControlsFromAsset({
                width: DASDEC_RENDER_DIMENSIONS.width,
                height: DASDEC_RENDER_DIMENSIONS.height,
                topLeft: initialTopLeft
            }, { premade: true });
            return;
        }

        if (descriptor.source === 'eas_1cg') {
            updateCrawlControlsFromAsset({
                width: EAS_1CG_RENDER_DIMENSIONS.width,
                height: EAS_1CG_RENDER_DIMENSIONS.height,
                topLeft: initialTopLeft
            }, { premade: true });
            return;
        }

        if (descriptor.source === 'atari_800xl') {
            updateCrawlControlsFromAsset({
                width: ATARI_RENDER_DIMENSIONS.width,
                height: ATARI_RENDER_DIMENSIONS.height,
                topLeft: initialTopLeft
            }, { premade: true });
            return;
        }

        if (descriptor.source === PSC_902_SOURCE) {
            updateCrawlControlsFromAsset({
                width: PSC_902_RENDER_DIMENSIONS.width,
                height: PSC_902_RENDER_DIMENSIONS.height,
                topLeft: initialTopLeft
            }, { premade: true });
            return;
        }

        if (descriptor.source === EASYPLUS_GREEN_SOURCE) {
            updateCrawlControlsFromAsset({
                width: EASYPLUS_GREEN_DIMENSIONS.width,
                height: EASYPLUS_GREEN_DIMENSIONS.height,
                topLeft: initialTopLeft
            }, { premade: true });
            return;
        }

        if (selectedEasycapSource(premadeSelect.value)) {
            updateCrawlControlsFromAsset(easycapSizing(descriptor.source, readEasycapSettings()), { premade: true });
            return;
        }

        updateCrawlControlsFromAsset({ topLeft: initialTopLeft }, { premade: true });
        const media = await loadMediaElementFromSource(descriptor.type, descriptor.source);
        if (!media || requestId !== premadeSizingRequestToken) {
            return;
        }
        const modeSelect = document.getElementById('crawlBackgroundMode');
        if (!modeSelect || modeSelect.value !== 'premade') {
            return;
        }
        const width = media.naturalWidth;
        const height = media.naturalHeight;
        const topLeft = getPremadeTopLeft(descriptor.source);
        updateCrawlControlsFromAsset({ width, height, topLeft }, { premade: true });
    }

    function mapEasyplusOriginatorToFullName(originator) {
        const originatorMap = window.entryPoints || {};
        const regex = /^(A|An|The) /gi;
        const regex2 = /rity$/gi;
        const source = (originator && originatorMap[originator]) ? originatorMap[originator] : originator;
        if (typeof source !== 'string') {
            return '';
        }
        return source.replace(regex, "").replace(regex2, "rities");
    }

    function mapEasyplusEventCodeToFullName(eventCode) {
        const eventCodeMap = window.events || {};
        const source = (eventCode && eventCodeMap[eventCode]) ? eventCodeMap[eventCode]
            : (eventCode ? stripEventArticle(unrecognizedEventName(eventCode)) : eventCode);
        if (typeof source !== 'string') {
            return '';
        }
        return source;
    }

    function splitTextIntoLines(text, maxWidth, ctx) {
        const words = text.split(' ');
        const lines = [];
        let currentLine = '';

        words.forEach(word => {
            const testLine = currentLine + (currentLine ? ' ' : '') + word;
            const metrics = ctx.measureText(testLine);
            if (metrics.width > maxWidth) {
                lines.push(currentLine);
                currentLine = word;
            } else {
                currentLine = testLine;
            }
        });

        if (currentLine) {
            lines.push(currentLine);
        }

        return lines;
    }

    let easyplusMode2MeasureContext = null;

    function getEasyplusMode2MeasureContext() {
        if (easyplusMode2MeasureContext && easyplusMode2MeasureContext.canvas) {
            return easyplusMode2MeasureContext;
        }
        const canvas = document.createElement('canvas');
        canvas.width = 1920;
        canvas.height = 1080;
        easyplusMode2MeasureContext = canvas.getContext('2d');
        return easyplusMode2MeasureContext;
    }

    async function determineEasyplusMode2UsesTwoPlusLayout(eventCodeInput) {
        await ensureFontsReady();
        const ctx = getEasyplusMode2MeasureContext();
        if (!ctx) {
            return false;
        }
        const fontSize = 84;
        const fontStyle = 'normal';
        const fontFamily = 'VCREAS_4.5';
        const sanitizedFontFamily = /[^a-zA-Z0-9_-]/.test(fontFamily)
            ? `"${fontFamily.replace(/(["\\])/g, '\\$1')}"`
            : fontFamily;
        const font = `${fontStyle} ${fontSize}px ${sanitizedFontFamily}`;
        await document.fonts.load(font);
        ctx.font = font;
        const normalizedInput = typeof eventCodeInput === 'string' ? eventCodeInput.trim() : '';
        const eventCode = mapEasyplusEventCodeToFullName(normalizedInput);
        if (!eventCode) {
            return false;
        }
        const lines = splitTextIntoLines(eventCode.trim(), ctx.canvas.width / 2 + 150, ctx);
        return lines.length > 1;
    }

    async function generateEasyPlusBackgroundImage(mode, originatorInput, eventCodeInput) {
        const originator = mapEasyplusOriginatorToFullName(originatorInput ? originatorInput.trim() : '').replace(/A Primary/gi, 'Primary');
        const eventCodeInputText = eventCodeInput ? eventCodeInput.trim() : '';
        const eventCode = mapEasyplusEventCodeToFullName(eventCodeInputText);
        const modeConfigs = {
            mode1: {
                background: '#000000',
                textColor: '#ababab',
                rendererFactory: null,
                offsets: { headline: -173, originator: -70, issued: -3, linesStart: 60 },
                lineSpacing: 120,
                markTwoPlusLines: false
            },
            mode2: {
                background: '#ababab',
                textColor: '#ffffff',
                rendererFactory: (ctx) => createTextRenderer(ctx, '#000000', 5),
                offsets: { headline: -173, originator: -100, issued: -30, linesStart: 40 },
                lineSpacing: 120,
                markTwoPlusLines: true
            }
        };
        const normalizedMode = (() => {
            if (mode === 2 || mode === '2') return 'mode2';
            if (typeof mode === 'string') {
                const lower = mode.toLowerCase();
                if (lower.includes('gray') || lower === 'mode2') {
                    return 'mode2';
                }
            }
            return 'mode1';
        })();
        const config = modeConfigs[normalizedMode] || modeConfigs.mode1;

        await ensureFontsReady();
        const canvas = document.createElement('canvas');
        canvas.width = 1920;
        canvas.height = 1080;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = config.background;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = config.textColor;

        const fontSize = 84;
        const fontStyle = 'normal';
        const fontFamily = 'VCREAS_4.5';
        const sanitizedFontFamily = /[^a-zA-Z0-9_-]/.test(fontFamily)
            ? `"${fontFamily.replace(/(["\\])/g, '\\$1')}"`
            : fontFamily;
        const font = `${fontStyle} ${fontSize}px ${sanitizedFontFamily}`;

        await document.fonts.load(font);

        ctx.font = font;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';

        const renderText = config.rendererFactory
            ? config.rendererFactory(ctx)
            : (text, x, y) => {
                if (text === undefined || text === null) return;
                const stringText = typeof text === 'string' ? text : String(text);
                if (!stringText) return;
                ctx.fillText(stringText, x, y);
            };

        const aOrAn = /^[AEIOU]/i.test(eventCode) ? ' an ' : ' a ';
        const offsetScale = fontSize / 36;
        const centerY = canvas.height / 2;
        const headlineText = eventCodeInputText.toUpperCase() === 'EAN' || eventCodeInputText.toUpperCase() === 'EAT'
            ? 'NATIONAL ALERT'
            : 'EMERGENCY ALERT SYSTEM';

        renderText(headlineText, canvas.width / 2, centerY + config.offsets.headline * offsetScale);
        renderText(originator.trim(), canvas.width / 2, centerY + config.offsets.originator * offsetScale);
        renderText(('Issued' + aOrAn).trim(), canvas.width / 2, centerY + config.offsets.issued * offsetScale);

        const eventCodeLines = splitTextIntoLines(eventCode.trim(), canvas.width / 2 + 150, ctx);
        eventCodeLines.forEach((line, index) => {
            renderText(line, canvas.width / 2, centerY + config.offsets.linesStart * offsetScale + index * config.lineSpacing);
        });

        const img = new Image();
        img.width = canvas.width;
        img.height = canvas.height;
        img.src = canvas.toDataURL('image/png');
        if (config.markTwoPlusLines) {
            img.isTwoPlusLines = eventCodeLines.length > 1;
        }
        return img;
    }

    function dasdecStyleFor(source) {
        return isDasdecSource(source) ? DASDEC_STYLES[source] : DASDEC_STYLES.dasdec;
    }

    function dasdecFont(style, fontSize) {
        const family = /[^a-zA-Z0-9_-]/.test(style.fontFamily)
            ? `"${style.fontFamily.replace(/(["\\])/g, '\\$1')}"`
            : style.fontFamily;
        return `normal ${fontSize}px ${family}`;
    }

    function measureTrackedText(ctx, text, spacing) {
        if ('letterSpacing' in ctx) {
            ctx.letterSpacing = '0px';
        }
        const glyphCount = Array.from(text).length;
        if (!glyphCount) {
            return 0;
        }
        return ctx.measureText(text).width + spacing * (glyphCount - 1);
    }

    function drawTrackedText(ctx, text, centerX, y, spacing) {
        const value = String(text ?? '');
        if (!value) {
            return;
        }
        let x = centerX - measureTrackedText(ctx, value, spacing) / 2;
        ctx.textAlign = 'left';
        if (!spacing) {
            ctx.fillText(value, x, y);
            return;
        }
        if ('letterSpacing' in ctx) {
            ctx.letterSpacing = `${spacing}px`;
            ctx.fillText(value, x, y);
            ctx.letterSpacing = '0px';
            return;
        }
        for (const glyph of value) {
            ctx.fillText(glyph, x, y);
            x += ctx.measureText(glyph).width + spacing;
        }
    }

    let dasdecMeasureContext = null;

    async function createDasdecMeasure(style, fontSize) {
        const font = dasdecFont(style, fontSize);
        await ensureFontsReady();
        await document.fonts.load(font);
        if (!dasdecMeasureContext) {
            dasdecMeasureContext = document.createElement('canvas').getContext('2d');
        }
        const ctx = dasdecMeasureContext;
        const spacing = fontSize * style.tracking;
        return (text) => {
            ctx.font = font;
            return measureTrackedText(ctx, String(text ?? ''), spacing);
        };
    }

    async function dasdecLineFits(style) {
        const measure = await createDasdecMeasure(style, style.fontSize);
        if (style.wrap === 'width') {
            return (line) => measure(line) <= style.wrapWidth;
        }
        let columns = style.columns;
        if (!columns) {
            const spacing = style.fontSize * style.tracking;
            const safeWidth = DASDEC_RENDER_DIMENSIONS.width - DASDEC_SAFE_MARGIN * 2;
            const advance = measure('M');
            columns = advance > 0
                ? Math.max(1, Math.floor((safeWidth + spacing) / (advance + spacing)))
                : DASDEC_LEGACY_COLUMNS;
        }
        return (line) => line.length <= columns;
    }

    function formatDasdecPages(rawText, options = {}) {
        const fits = typeof options.fits === 'function'
            ? options.fits
            : (line) => line.length <= DASDEC_LEGACY_COLUMNS;
        const bodyLines = Math.max(1, Math.round(options.bodyLines || 13));
        const title = options.title || '';

        const lines = String(rawText ?? '').replace(/; /g, ';\n').split('\n');
        const formattedLines = [];

        lines.forEach((line) => {
            const words = line.split(' ');
            let currentLine = '';

            words.forEach((word) => {
                const candidate = currentLine ? `${currentLine} ${word}` : word;
                if (!currentLine || fits(candidate)) {
                    currentLine = candidate;
                } else {
                    formattedLines.push(currentLine);
                    currentLine = word;
                }
            });

            if (currentLine) {
                formattedLines.push(currentLine);
            }
        });

        const pages = [];
        const totalPages = Math.ceil(formattedLines.length / bodyLines);

        for (let i = 0; i < formattedLines.length; i += bodyLines) {
            const pageContent = formattedLines.slice(i, i + bodyLines);
            while (pageContent.length < bodyLines) {
                pageContent.push('');
            }
            if (title) {
                pageContent.unshift(title);
            }
            pageContent.push(`${pages.length + 1}/${totalPages}`);
            pages.push(pageContent);
        }

        return pages;
    }

    async function formatDasdec(rawHeader, e2tMode, source) {
        const style = isDasdecSource(source) ? DASDEC_STYLES[source] : null;
        let fullText = '';

        if (e2tMode === true) {
            const overrideTzInput = document.getElementById('crawlUseOverrideTZ');
            const timezoneOverride = overrideTzInput && overrideTzInput.value ? overrideTzInput.value : null;
            const formatted = E2T(rawHeader, 'DAS2PLUS', false, timezoneOverride, crawlSenderOverride());
            const formattedText = typeof formatted === 'string' ? formatted : String(formatted ?? '');
            const normalized = formattedText.replace(/\s+/g, ' ').trim();
            const dasdecMatch = normalized.match(/^(.*?)\s+has issued\s+(.*?)\s+for the following counties or areas:\s*([\s\S]*?)\s+at\s+(\d{1,2}:\d{2}\s*[AP]M)\s+on\s+([A-Za-z]{3}\s+\d{1,2},\s+\d{4})\s+Effective until\s+(\d{1,2}:\d{2}\s*[AP]M)(?:\s+[A-Za-z]{3}\s+\d{1,2},\s+\d{4})?\.\s*Message from\s+([^.\n]+)\.?$/i);

            if (dasdecMatch) {
                const originator = (dasdecMatch[1] || '').trim().toUpperCase();
                const rawEvent = (dasdecMatch[2] || '').trim().replace(/^(?:A|AN)\s+/i, '');
                const event = rawEvent.toUpperCase();
                const article = /^[AEIOU]/.test(event) ? 'AN' : 'A';
                const fips = (dasdecMatch[3] || '').trim().replace(/\s*;\s*/g, '; ').replace(/\s+/g, ' ');
                const startTime = (dasdecMatch[4] || '').trim().toUpperCase();
                const date = (dasdecMatch[5] || '').trim().toUpperCase();
                const endTime = (dasdecMatch[6] || '').trim().toUpperCase();
                const sender = (dasdecMatch[7] || '').trim().toUpperCase();

                if (style && style.flowingText) {
                    const issuer = (dasdecMatch[1] || '').trim();
                    const senderText = (dasdecMatch[7] || '').trim();
                    fullText = `${issuer} has issued ${article} ${event} for the following counties or areas:\n${fips}\nat ${startTime}\non ${date}\nEffective until ${endTime}.\nMessage from ${senderText}.`;
                } else {
                    fullText = `${originator}\nhas issued ${article} ${event}\nfor the following counties or areas:\n${fips}\nat ${startTime}\non ${date}\nEffective until ${endTime}.\nMessage from ${sender}.`;
                }
            } else {
                fullText = formattedText;
            }
        }

        else {
            fullText = rawHeader;
        }

        if (!style) {
            return formatDasdecPages(fullText);
        }

        return formatDasdecPages(fullText, {
            fits: await dasdecLineFits(style),
            bodyLines: style.bodyLines,
            title: style.title
        });
    }

    async function formatDasdecEAS2Text(rawHeader, source) {
        const pages = await formatDasdec(rawHeader, true, source);
        if (!Array.isArray(pages)) {
            return [];
        }

        return pages
            .map((page) => (Array.isArray(page) ? page.slice(0, -1).filter((line) => line !== '') : []))
            .filter((page) => page.length);
    }

    const dasdecBackgroundImages = new Map();

    function loadDasdecBackgroundImage(src) {
        if (!src) {
            return Promise.resolve(null);
        }
        if (!dasdecBackgroundImages.has(src)) {
            dasdecBackgroundImages.set(src, loadImageFromSource(src).then((img) => {
                if (!img) {
                    dasdecBackgroundImages.delete(src);
                }
                return img;
            }));
        }
        return dasdecBackgroundImages.get(src);
    }

    async function generateDasdecScreenImage(pageLines, source) {
        const style = dasdecStyleFor(source);
        const canvas = document.createElement('canvas');
        canvas.width = DASDEC_RENDER_DIMENSIONS.width;
        canvas.height = DASDEC_RENDER_DIMENSIONS.height;
        const ctx = canvas.getContext('2d');
        const verticalScale = canvas.height / 480;

        ctx.fillStyle = style.backgroundColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const background = await loadDasdecBackgroundImage(style.backgroundImage);
        if (background) {
            ctx.drawImage(background, 0, 0, canvas.width, canvas.height);
        }

        const lines = (Array.isArray(pageLines) ? pageLines.flat() : [pageLines]).map((line) => String(line ?? ''));
        const title = style.title && lines.length > 1 ? lines[0] : '';
        const body = lines.slice(style.title ? 1 : 0, Math.max(0, lines.length - 1));
        const counter = lines.length ? lines[lines.length - 1] : '';

        const safeWidth = canvas.width - DASDEC_SAFE_MARGIN * 2;
        let fontSize = Math.max(8, style.fontSize * verticalScale);
        const measure = await createDasdecMeasure(style, fontSize);
        const widest = lines.reduce((max, line) => Math.max(max, measure(line)), 0);
        if (widest > safeWidth) {
            fontSize = Math.max(8, Math.floor(fontSize * (safeWidth / widest) * 100) / 100);
        }
        const font = dasdecFont(style, fontSize);
        await document.fonts.load(font);
        const spacing = fontSize * style.tracking;

        ctx.font = font;
        ctx.fillStyle = '#FFFFFF';
        ctx.textBaseline = style.textBaseline || 'middle';

        const centerX = canvas.width / 2;
        if (title) {
            drawTrackedText(ctx, title, centerX, style.titleY * verticalScale, spacing);
        }
        body.forEach((line, index) => {
            drawTrackedText(ctx, line, centerX, (style.bodyY + index * style.lineHeight) * verticalScale, spacing);
        });
        drawTrackedText(ctx, counter, centerX, style.counterY * verticalScale, spacing);

        const img = new Image();
        img.src = canvas.toDataURL('image/png');
        return img;
    }

    function formatEas1cgLines(rawText) {
        const maxLineLength = EAS_1CG_COLUMNS;
        const sourceLines = String(rawText ?? '').replace(/\r/g, '').split('\n');
        const formattedLines = [];

        sourceLines.forEach((sourceLine) => {
            const words = sourceLine.split(/\s+/).filter(Boolean);
            let currentLine = '';

            words.forEach((word) => {
                let remaining = word;

                while (remaining.length > maxLineLength) {
                    if (currentLine) {
                        formattedLines.push(currentLine);
                        currentLine = '';
                    }
                    formattedLines.push(remaining.slice(0, maxLineLength));
                    remaining = remaining.slice(maxLineLength);
                }

                if (!remaining) {
                    return;
                }

                if (!currentLine) {
                    currentLine = remaining;
                }

                else if ((currentLine.length + remaining.length + 1) <= maxLineLength) {
                    currentLine += ' ' + remaining;
                }

                else {
                    formattedLines.push(currentLine);
                    currentLine = remaining;
                }
            });

            if (currentLine) {
                formattedLines.push(currentLine);
            }
        });

        return formattedLines;
    }

    async function formatEas1cg(rawHeader, e2tMode) {
        let fullText = '';

        if (e2tMode === true) {
            const overrideTzInput = document.getElementById('crawlUseOverrideTZ');
            const timezoneOverride = overrideTzInput && overrideTzInput.value ? overrideTzInput.value : null;
            const formatted = E2T(rawHeader, 'GORMAN', false, timezoneOverride, crawlSenderOverride());
            fullText = typeof formatted === 'string' ? formatted : String(formatted ?? '');
        }

        else {
            fullText = rawHeader;
        }

        return [EAS_1CG_HEADER_LINE].concat(formatEas1cgLines(fullText));
    }

    async function generateEas1cgScreenImage(screenLines) {
        const canvas = document.createElement('canvas');
        canvas.width = EAS_1CG_RENDER_DIMENSIONS.width;
        canvas.height = EAS_1CG_RENDER_DIMENSIONS.height;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = EAS_1CG_BACKGROUND_COLOR;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const safeLeft = canvas.width * EAS_1CG_SAFE_AREA_RATIO;
        const safeTop = canvas.height * EAS_1CG_SAFE_AREA_RATIO;
        const safeWidth = canvas.width - safeLeft * 2;
        const safeHeight = canvas.height - safeTop * 2;

        const lines = (Array.isArray(screenLines) ? screenLines.flat() : [screenLines])
            .map((line) => String(line ?? ''));
        const fitScale = lines.length > EAS_1CG_ROWS ? EAS_1CG_ROWS / lines.length : 1;

        const fontStyle = 'normal';
        const sanitizedFontFamily = /[^a-zA-Z0-9_-]/.test(EAS_1CG_FONT_FAMILY)
            ? `"${EAS_1CG_FONT_FAMILY.replace(/(["\\])/g, '\\$1')}"`
            : EAS_1CG_FONT_FAMILY;

        await ensureFontsReady();

        const probeSize = 100;
        const probeFont = `${fontStyle} ${probeSize}px ${sanitizedFontFamily}`;
        await document.fonts.load(probeFont);
        ctx.font = probeFont;

        const probeWidth = ctx.measureText('M'.repeat(EAS_1CG_COLUMNS)).width;
        const columnFontSize = probeWidth > 0
            ? probeSize * (safeWidth / probeWidth)
            : safeWidth / (EAS_1CG_COLUMNS * 0.625);

        const fontSize = Math.max(6, columnFontSize * fitScale);
        const lineHeight = (safeHeight / EAS_1CG_ROWS) * fitScale;
        const font = `${fontStyle} ${fontSize}px ${sanitizedFontFamily}`;
        await document.fonts.load(font);

        ctx.font = font;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.lineJoin = 'round';
        ctx.fillStyle = EAS_1CG_TEXT_COLOR;

        const renderText = createTextRenderer(ctx, EAS_1CG_OUTLINE_COLOR, EAS_1CG_OUTLINE_WIDTH);

        lines.forEach((line, index) => {
            renderText(line, safeLeft, safeTop + lineHeight * (index + 0.5));
        });

        const img = new Image();
        img.width = canvas.width;
        img.height = canvas.height;
        img.src = canvas.toDataURL('image/png');

        await new Promise((resolve) => {
            if (img.complete && img.naturalWidth > 0) {
                resolve();
                return;
            }
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
        });

        return img;
    }

    function wrapMonospaceLines(text, columns) {
        const source = String(text ?? '').replace(/\s+/g, ' ').trim();
        if (!source) {
            return [];
        }

        const lines = [];
        let current = '';

        source.split(' ').forEach((word) => {
            let remaining = word;

            while (remaining.length > columns) {
                if (current) {
                    lines.push(current);
                    current = '';
                }
                lines.push(remaining.slice(0, columns));
                remaining = remaining.slice(columns);
            }

            if (!remaining) {
                return;
            }

            if (!current) {
                current = remaining;
            } else if ((current.length + remaining.length + 1) <= columns) {
                current += ' ' + remaining;
            } else {
                lines.push(current);
                current = remaining;
            }
        });

        if (current) {
            lines.push(current);
        }

        return lines;
    }

    function atariSeverityFor(eventName, eventCode) {
        return screenSeverity(eventName, eventCode);
    }

    function atariEventText(eventName) {
        return String(eventName || '')
            .replace(/^(?:a|an|the)\s+/i, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toUpperCase();
    }

    const ATARI_AREA_SUFFIXES = Object.freeze({
        county: { one: 'COUNTY', many: 'COUNTIES' },
        parish: { one: 'PARISH', many: 'PARISHES' },
        borough: { one: 'BOROUGH', many: 'BOROUGHS' }
    });

    const SCREEN_AREA_SUFFIXES = Object.freeze({
        county: { one: 'County', many: 'Counties' },
        parish: { one: 'Parish', many: 'Parishes' },
        borough: { one: 'Borough', many: 'Boroughs' }
    });

    function atariAreaText(locationNames, upper = true) {
        const genericArea = upper ? ATARI_GENERIC_AREA : 'Your Area';
        const suffixes = upper ? ATARI_AREA_SUFFIXES : SCREEN_AREA_SUFFIXES;
        const entries = Array.isArray(locationNames) ? locationNames : [];
        const seen = new Set();
        const names = [];

        for (const entry of entries) {
            const code = entry && entry.code ? String(entry.code) : '';
            if (code && seen.has(code)) {
                continue;
            }
            if (code) {
                seen.add(code);
            }
            const base = String((entry && entry.name) || '').replace(/,\s*[A-Za-z]{2}$/, '').trim();
            if (!base) {
                continue;
            }
            if (/^All of The United States$/i.test(base)) {
                return genericArea;
            }
            const normalized = base.replace(/^State of\s+/i, 'All of ');
            const subdivision = String((entry && entry.subdivision) || '').trim();
            names.push(subdivision ? `${subdivision} ${normalized}` : normalized);
        }

        if (!names.length) {
            return genericArea;
        }

        const suffixPattern = /\s(County|Parish|Borough)$/i;
        const suffixKeys = new Set(names.map((name) => {
            const match = name.match(suffixPattern);
            return match ? match[1].toLowerCase() : '';
        }));

        let parts = names;
        let suffix = '';
        if (suffixKeys.size === 1 && !suffixKeys.has('')) {
            const key = Array.from(suffixKeys)[0];
            parts = names.map((name) => name.replace(suffixPattern, ''));
            suffix = names.length > 1 ? suffixes[key].many : suffixes[key].one;
        }

        const joined = parts.length > 1
            ? `${parts.slice(0, -1).join(', ')} ${upper ? 'AND' : 'and'} ${parts[parts.length - 1]}`
            : parts[0];

        const text = suffix ? `${joined} ${suffix}` : joined;
        return upper ? text.toUpperCase() : text;
    }

    function atariUntilText(detail, upper = true) {
        const indefinite = upper ? ATARI_INDEFINITE : 'Further Notice';
        if (!detail || detail.indefinite) {
            return indefinite;
        }
        const time = String(detail.endTimeText || '').replace(/^0/, '');
        if (!time) {
            return indefinite;
        }
        return detail.endsOnStartDay ? time : `${time} ${detail.endDateText}`;
    }

    async function formatAtari(rawHeader, e2tMode, alertChoice) {
        const source = String(rawHeader ?? '').trim();

        if (e2tMode === true) {
            const overrideTzInput = document.getElementById('crawlUseOverrideTZ');
            const timezoneOverride = overrideTzInput && overrideTzInput.value ? overrideTzInput.value : null;
            try {
                const detail = parseHeaderDetailed(source, timezoneOverride, false, crawlSenderOverride());
                return {
                    eventText: atariEventText(detail.eventName),
                    severity: atariSeverityFor(detail.eventName, detail.eventCode),
                    areaText: atariAreaText(detail.locationNames),
                    untilText: atariUntilText(detail),
                    senderText: String(detail.senderId || '').toUpperCase()
                };
            } catch (error) {
                console.error('Failed to parse the EAS header for the Atari 800XL screen:', error);
            }
        }

        const pickedEventCode = e2tMode !== true && alertChoice ? String(alertChoice.eventCode || '').trim() : '';
        const pickedEventName = pickedEventCode ? mapEasyplusEventCodeToFullName(pickedEventCode) : '';
        if (pickedEventName) {
            const pickedOriginator = String(alertChoice.originator || '').trim();
            const originatorName = pickedOriginator
                ? mapEasyplusOriginatorToFullName(pickedOriginator).replace(/A Primary/gi, 'Primary').trim()
                : '';
            return {
                eventText: atariEventText(pickedEventName),
                severity: atariSeverityFor(pickedEventName, pickedEventCode),
                areaText: ATARI_GENERIC_AREA,
                untilText: ATARI_INDEFINITE,
                senderText: (crawlSenderOverride() || originatorName).toUpperCase()
            };
        }

        const fallbackEvent = atariEventText(source);
        return {
            eventText: fallbackEvent,
            severity: atariSeverityFor(fallbackEvent),
            areaText: ATARI_GENERIC_AREA,
            untilText: ATARI_INDEFINITE,
            senderText: ''
        };
    }

    function screenArticle(text) {
        return /^[AEIOU]/i.test(String(text || '').trim()) ? 'an' : 'a';
    }

    async function buildCustomScreenTokens(screen) {
        const value = (id) => {
            const node = document.getElementById(id);
            return node ? node.value : '';
        };
        const collapse = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
        const stripArticle = (text) => collapse(text).replace(/^(?:a|an|the)\s+/i, '');
        const headerMode = value('crawlMode') === 'header';
        const rawHeader = headerMode ? value('crawlRawHeader').trim() : '';
        const timezoneOverride = value('crawlUseOverrideTZ') || null;
        let crawlText = value('crawlText');

        if (headerMode) {
            crawlText = '';
            if (rawHeader) {
                try {
                    const useLocalTZ = document.getElementById('crawlUseLocalTZ')?.checked === true;
                    const endecMode = screen && screen.textEndecMode ? screen.textEndecMode : value('endecMode');
                    crawlText = await header_to_readable(rawHeader, useLocalTZ, value('crawlUseOverrideTZ'), endecMode, crawlSenderOverride()) || '';
                } catch (err) {
                    crawlText = '';
                }
            }
        }

        if (headerMode && rawHeader) {
            try {
                const detail = parseHeaderDetailed(rawHeader, timezoneOverride, false, crawlSenderOverride());
                const event = stripArticle(detail.eventName);
                const mappedOriginator = mapEasyplusOriginatorToFullName(detail.originator).replace(/A Primary/gi, 'Primary').trim();
                const originator = mappedOriginator && mappedOriginator !== detail.originator
                    ? mappedOriginator
                    : stripArticle(detail.originatorName);
                const eventCode = String(detail.eventCode || '').toUpperCase();
                return {
                    EVENT: event,
                    EVENT_CODE: eventCode,
                    ARTICLE: screenArticle(event),
                    ORIGINATOR: originator,
                    ORIGINATOR_CODE: String(detail.originator || '').toUpperCase(),
                    LOCATIONS: atariAreaText(detail.locationNames, false),
                    START: String(detail.startTimeText || '').replace(/^0/, ''),
                    END: String(detail.endTimeText || '').replace(/^0/, ''),
                    END_DATE: String(detail.endDateText || ''),
                    UNTIL: atariUntilText(detail, false),
                    SENDER: String(detail.senderId || ''),
                    HEADLINE: eventCode === 'EAN' || eventCode === 'EAT' ? 'NATIONAL ALERT' : 'EMERGENCY ALERT SYSTEM',
                    TEXT: crawlText,
                    SEVERITY: atariSeverityFor(detail.eventName, eventCode)
                };
            } catch (error) {
                console.error('Failed to parse the EAS header for the custom screen:', error);
            }
        }

        const picked = headerMode ? null : readAlertPickerChoice();
        const pickedEventCode = picked ? picked.eventCode.toUpperCase() : '';
        const pickedEvent = pickedEventCode ? stripArticle(mapEasyplusEventCodeToFullName(pickedEventCode)) : '';
        if (pickedEvent) {
            const originatorCode = picked.originator.toUpperCase();
            const originator = originatorCode
                ? mapEasyplusOriginatorToFullName(originatorCode).replace(/A Primary/gi, 'Primary').trim()
                : '';
            return {
                EVENT: pickedEvent,
                EVENT_CODE: pickedEventCode,
                ARTICLE: screenArticle(pickedEvent),
                ORIGINATOR: originator,
                ORIGINATOR_CODE: originatorCode,
                LOCATIONS: 'Your Area',
                START: '',
                END: '',
                END_DATE: '',
                UNTIL: 'Further Notice',
                SENDER: crawlSenderOverride() || '',
                HEADLINE: pickedEventCode === 'EAN' || pickedEventCode === 'EAT' ? 'NATIONAL ALERT' : 'EMERGENCY ALERT SYSTEM',
                TEXT: crawlText,
                SEVERITY: atariSeverityFor(pickedEvent, pickedEventCode)
            };
        }

        const fallbackEvent = collapse(headerMode ? rawHeader : crawlText);
        return {
            EVENT: fallbackEvent,
            EVENT_CODE: '',
            ARTICLE: screenArticle(fallbackEvent),
            ORIGINATOR: '',
            ORIGINATOR_CODE: '',
            LOCATIONS: 'Your Area',
            START: '',
            END: '',
            END_DATE: '',
            UNTIL: 'Further Notice',
            SENDER: '',
            HEADLINE: 'EMERGENCY ALERT SYSTEM',
            TEXT: crawlText,
            SEVERITY: atariSeverityFor(fallbackEvent)
        };
    }

    function formatAtariScreenLines(model) {
        const screen = model || {};
        const lines = [ATARI_HEADER_LINE, ''];
        wrapMonospaceLines(screen.eventText, ATARI_COLUMNS).forEach((line) => lines.push(line));
        lines.push('');
        wrapMonospaceLines(`FOR ${screen.areaText || ATARI_GENERIC_AREA}`, ATARI_COLUMNS).forEach((line) => lines.push(line));
        lines.push(`UNTIL ${screen.untilText || ATARI_INDEFINITE}.`);
        if (screen.senderText) {
            lines.push('');
            lines.push(screen.senderText);
        }
        return lines;
    }

    async function generateAtariScreenImage(model, options = {}) {
        const screen = model || {};
        const showEvent = options.showEvent !== false;
        const canvas = document.createElement('canvas');
        canvas.width = ATARI_RENDER_DIMENSIONS.width;
        canvas.height = ATARI_RENDER_DIMENSIONS.height;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = ATARI_BACKGROUND_COLOR;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const sanitizedFontFamily = /[^a-zA-Z0-9_-]/.test(ATARI_FONT_FAMILY)
            ? `"${ATARI_FONT_FAMILY.replace(/(["\\])/g, '\\$1')}"`
            : ATARI_FONT_FAMILY;

        await ensureFontsReady();

        const safeWidth = canvas.width * ATARI_SAFE_WIDTH_RATIO;
        const probeSize = 100;
        const probeFont = `normal ${probeSize}px ${sanitizedFontFamily}`;
        await document.fonts.load(probeFont);
        ctx.font = probeFont;

        const probeWidth = ctx.measureText('M'.repeat(ATARI_COLUMNS)).width;
        const fontSize = probeWidth > 0
            ? probeSize * (safeWidth / probeWidth)
            : safeWidth / ATARI_COLUMNS;
        const font = `normal ${fontSize}px ${sanitizedFontFamily}`;
        await document.fonts.load(font);

        ctx.font = font;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';

        const centerX = canvas.width / 2;
        const spacing = canvas.height * ATARI_LINE_SPACING_RATIO;

        const drawSegments = (segments, y) => {
            const widths = segments.map((segment) => ctx.measureText(segment.text).width);
            const total = widths.reduce((sum, width) => sum + width, 0);
            let x = centerX - total / 2;
            segments.forEach((segment, index) => {
                ctx.fillStyle = segment.color;
                ctx.fillText(segment.text, x, y);
                x += widths[index];
            });
        };

        const drawBlock = (lines, centerY, color) => {
            const top = centerY - ((lines.length - 1) * spacing) / 2;
            lines.forEach((line, index) => {
                drawSegments([{ text: line, color }], top + index * spacing);
            });
        };

        drawSegments(
            [{ text: ATARI_HEADER_LINE, color: ATARI_BROWN }],
            canvas.height * ATARI_EAS_LINE_Y_RATIO
        );

        if (showEvent) {
            const eventLines = wrapMonospaceLines(screen.eventText, ATARI_COLUMNS);
            if (eventLines.length) {
                const eventColor = ATARI_EVENT_COLORS[screen.severity] || ATARI_EVENT_COLORS.advisory;
                drawBlock(eventLines, canvas.height * ATARI_EVENT_CENTER_Y_RATIO, eventColor);
            }
        }

        const areaLines = wrapMonospaceLines(`FOR ${screen.areaText || ATARI_GENERIC_AREA}`, ATARI_COLUMNS);
        const untilValue = screen.untilText || ATARI_INDEFINITE;
        const blockLines = areaLines.length + 1;
        const blockTop = (canvas.height * ATARI_LOCATION_CENTER_Y_RATIO) - ((blockLines - 1) * spacing) / 2;

        areaLines.forEach((line, index) => {
            drawSegments([{ text: line, color: ATARI_WHITE }], blockTop + index * spacing);
        });

        drawSegments([
            { text: 'UNTIL ', color: ATARI_WHITE },
            { text: `${untilValue}.`, color: ATARI_BROWN }
        ], blockTop + areaLines.length * spacing);

        if (screen.senderText) {
            drawSegments(
                [{ text: screen.senderText, color: ATARI_BROWN }],
                canvas.height * ATARI_SENDER_Y_RATIO
            );
        }

        const img = new Image();
        img.width = canvas.width;
        img.height = canvas.height;
        img.src = canvas.toDataURL('image/png');

        await new Promise((resolve) => {
            if (img.complete && img.naturalWidth > 0) {
                resolve();
                return;
            }
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
        });

        return img;
    }

    function psc902EventLines(eventText) {
        const words = String(eventText || '').split(/\s+/).filter(Boolean);
        const lines = words.slice();
        while (lines.length > PSC_902_EVENT.maxLines) {
            let best = -1;
            for (let i = 0; i < lines.length - 1; i++) {
                const joined = lines[i].length + 1 + lines[i + 1].length;
                if (joined <= PSC_902_EVENT.columns && (best < 0 || joined < lines[best].length + 1 + lines[best + 1].length)) {
                    best = i;
                }
            }
            if (best < 0) {
                best = lines.length - 2;
            }
            lines.splice(best, 2, `${lines[best]} ${lines[best + 1]}`);
        }
        return lines;
    }

    async function formatPsc902(rawHeader, e2tMode, alertChoice) {
        const model = await formatAtari(rawHeader, e2tMode, alertChoice);
        return { eventLines: psc902EventLines(model.eventText), severity: model.severity };
    }

    async function generatePsc902ScreenImage(model) {
        const screen = model || {};
        const canvas = document.createElement('canvas');
        canvas.width = PSC_902_RENDER_DIMENSIONS.width;
        canvas.height = PSC_902_RENDER_DIMENSIONS.height;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = PSC_902_BACKGROUND_COLOR;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = PSC_902_BAND_COLORS[screen.severity] || PSC_902_BAND_COLORS.advisory;
        ctx.fillRect(0, PSC_902_BAND.y, canvas.width, PSC_902_BAND.height);

        await ensureFontsReady();
        await document.fonts.load(`normal ${PSC_902_CELL.height}px "${PSC_902_FONT_FAMILY}"`);
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';

        const drawLine = (text, centerY, style) => {
            const fontSize = PSC_902_CELL.height * style.scaleY;
            const stretch = style.scaleX / style.scaleY;
            const columns = text.length;
            const fit = Math.min(1, canvas.width / (columns * PSC_902_CELL.width * style.scaleX));
            const width = columns * PSC_902_CELL.width * style.scaleX * fit;
            const left = (canvas.width - width) / 2;
            const middle = centerY + (PSC_902_CELL.height / 2 - PSC_902_CELL.capCenterRow) * style.scaleY;
            ctx.font = `normal ${fontSize}px "${PSC_902_FONT_FAMILY}"`;
            ctx.save();
            ctx.translate(left, 0);
            ctx.scale(stretch * fit, 1);
            ctx.fillStyle = PSC_902_SHADOW_COLOR;
            ctx.fillText(text, style.shadow / (stretch * fit), middle + style.shadow);
            ctx.fillStyle = PSC_902_TEXT_COLOR;
            ctx.fillText(text, 0, middle);
            ctx.restore();
        };

        drawLine(PSC_902_HEADLINE.text, PSC_902_HEADLINE.centerY, PSC_902_HEADLINE);
        const lines = Array.isArray(screen.eventLines) ? screen.eventLines : [];
        const top = PSC_902_EVENT.lastLineY - (lines.length - 1) * PSC_902_EVENT.lineSpacing;
        lines.forEach((line, index) => drawLine(line, top + index * PSC_902_EVENT.lineSpacing, PSC_902_EVENT));

        const img = new Image();
        img.width = canvas.width;
        img.height = canvas.height;
        img.src = canvas.toDataURL('image/png');
        await new Promise((resolve) => {
            if (img.complete && img.naturalWidth > 0) {
                resolve();
                return;
            }
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
        });
        return img;
    }

    function wrapToColumns(text, columns) {
        const lines = [];
        String(text || '').split(/\s+/).filter(Boolean).forEach((word) => {
            const last = lines[lines.length - 1];
            if (last !== undefined && last.length + 1 + word.length <= columns) {
                lines[lines.length - 1] = `${last} ${word}`;
            } else {
                lines.push(word);
            }
        });
        return lines;
    }

    const EASYPLUS_GREEN_SETTING_IDS = Object.freeze(['easyplusSpanishEvent', 'easyplusPreroll', 'easyplusPrerollSeconds', 'easyplusPrerollTitle', 'easyplusPrerollMessage']);

    function syncSpanishEventPlaceholder() {
        const input = document.getElementById('easyplusSpanishEvent');
        const code = document.getElementById('easyplusEventCode');
        if (input && code) {
            input.placeholder = spanishEventName(code.value) || 'No NWS Spanish name for this event';
        }
    }

    function applyEasyplusGreenParams(params) {
        const green = params && params.easyplusGreen;
        if (!green || typeof green !== 'object') return;
        const set = (id, value) => {
            const el = document.getElementById(id);
            if (el && value != null) el.value = String(value);
        };
        set('easyplusSpanishEvent', green.spanish);
        const box = document.getElementById('easyplusPreroll');
        if (box && typeof green.preroll === 'boolean') box.checked = green.preroll;
        set('easyplusPrerollSeconds', green.prerollSeconds);
        set('easyplusPrerollTitle', green.prerollTitle);
        set('easyplusPrerollMessage', green.prerollMessage);
    }

    function readEasyplusGreenSettings() {
        const node = (id) => document.getElementById(id);
        const text = (id, fallback) => {
            const el = node(id);
            return el && typeof el.value === 'string' ? el.value.trim() : fallback;
        };
        const seconds = Number(text('easyplusPrerollSeconds', String(EASYPLUS_GREEN_PREROLL.seconds)));
        const prerollBox = node('easyplusPreroll');
        return {
            spanish: text('easyplusSpanishEvent', ''),
            preroll: prerollBox ? prerollBox.checked : true,
            prerollSeconds: Number.isFinite(seconds) ? Math.min(EASYPLUS_GREEN_PREROLL.maxSeconds, Math.max(0, seconds)) : EASYPLUS_GREEN_PREROLL.seconds,
            prerollTitle: text('easyplusPrerollTitle', EASYPLUS_GREEN_PREROLL.title),
            prerollMessage: text('easyplusPrerollMessage', EASYPLUS_GREEN_PREROLL.message)
        };
    }

    function easyplusGreenEventLines(eventCodeInput, settings) {
        const code = String(eventCodeInput || '').trim();
        const english = mapEasyplusEventCodeToFullName(code).trim();
        const spanish = stripDiacritics(settings.spanish || spanishEventName(code));
        return {
            english: wrapToColumns(english, EASYPLUS_GREEN_LAYOUT.columns),
            spanish: wrapToColumns(spanish, EASYPLUS_GREEN_LAYOUT.columns)
        };
    }

    function drawEasyplusGreenLine(ctx, text, top, centerX, color, dotWidth = EASYPLUS_GREEN_DOT.width) {
        const dot = { ...EASYPLUS_GREEN_DOT, width: dotWidth };
        const fontSize = (dot.rows * dot.height) / 2.25;
        const stretch = (dot.columns * dot.width) / (1.5 * fontSize);
        const width = text.length * dot.columns * dot.width;
        ctx.font = `normal ${fontSize}px "${EASYPLUS_GREEN_FONT_FAMILY}"`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.save();
        ctx.translate(centerX - width / 2, top + dot.rows * dot.height);
        ctx.scale(stretch, 1);
        ctx.fillStyle = EASYPLUS_GREEN_COLORS.border;
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                if (dx || dy) ctx.fillText(text, (dx * dot.width) / stretch, dy * dot.height);
            }
        }
        ctx.fillStyle = color;
        ctx.fillText(text, 0, 0);
        ctx.restore();
    }

    async function canvasToLoadedImage(canvas) {
        const img = new Image();
        img.width = canvas.width;
        img.height = canvas.height;
        img.src = canvas.toDataURL('image/png');
        await new Promise((resolve) => {
            if (img.complete && img.naturalWidth > 0) {
                resolve();
                return;
            }
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
        });
        return img;
    }

    async function generateEasyplusGreenImages(eventCodeInput, settings) {
        const resolved = settings || readEasyplusGreenSettings();
        await ensureFontsReady();
        await document.fonts.load(`normal 16px "${EASYPLUS_GREEN_FONT_FAMILY}"`);
        const layout = EASYPLUS_GREEN_LAYOUT;
        const makeCanvas = () => {
            const canvas = document.createElement('canvas');
            canvas.width = EASYPLUS_GREEN_DIMENSIONS.width;
            canvas.height = EASYPLUS_GREEN_DIMENSIONS.height;
            return canvas;
        };

        const screenCanvas = makeCanvas();
        const ctx = screenCanvas.getContext('2d');
        ctx.fillStyle = EASYPLUS_GREEN_COLORS.screen;
        ctx.fillRect(0, 0, screenCanvas.width, screenCanvas.height);
        drawEasyplusGreenLine(ctx, 'Emergency Alert System', layout.titleTop, layout.centerX, EASYPLUS_GREEN_COLORS.text);
        const lines = easyplusGreenEventLines(eventCodeInput, resolved);
        let top = layout.eventTop;
        lines.english.forEach((line, index) => {
            drawEasyplusGreenLine(ctx, line, top + index * layout.lineStep, layout.centerX, EASYPLUS_GREEN_COLORS.text);
        });
        if (lines.english.length) top += (lines.english.length - 1) * layout.lineStep + layout.blockGap;
        lines.spanish.forEach((line, index) => {
            drawEasyplusGreenLine(ctx, line, top + index * layout.lineStep, layout.centerX, EASYPLUS_GREEN_COLORS.text);
        });
        const screen = await canvasToLoadedImage(screenCanvas);

        if (!resolved.preroll || !(resolved.prerollSeconds > 0)) {
            return { screen, intro: null };
        }
        const preroll = EASYPLUS_GREEN_PREROLL;
        const introCanvas = makeCanvas();
        const ictx = introCanvas.getContext('2d');
        ictx.fillStyle = EASYPLUS_GREEN_COLORS.prerollScreen;
        ictx.fillRect(0, 0, introCanvas.width, preroll.bandTop);
        ictx.fillStyle = EASYPLUS_GREEN_COLORS.prerollBand;
        ictx.fillRect(0, preroll.bandTop, introCanvas.width, introCanvas.height - preroll.bandTop);
        wrapToColumns(resolved.prerollTitle, preroll.columns).slice(0, 3).forEach((line, index, all) => {
            const firstTop = preroll.titleTop - ((all.length - 1) * layout.lineStep) / 2;
            drawEasyplusGreenLine(ictx, line, firstTop + index * layout.lineStep, preroll.titleCenterX, EASYPLUS_GREEN_COLORS.prerollTitle,
                EASYPLUS_GREEN_DOT.titleWidth);
        });
        wrapToColumns(resolved.prerollMessage, preroll.columns).slice(0, 3).forEach((line, index) => {
            drawEasyplusGreenLine(ictx, line, preroll.messageTop + index * layout.lineStep, preroll.messageCenterX, EASYPLUS_GREEN_COLORS.text);
        });
        const intro = await canvasToLoadedImage(introCanvas);
        return { screen, intro: { image: intro, ms: Math.round(resolved.prerollSeconds * 1000) } };
    }

    const EASYCAP_SETTING_IDS = Object.freeze({
        title: 'crawlEasycapTitle',
        showEvent: 'crawlEasycapShowEvent',
        pageNumbersBottom: 'crawlEasycapPageNumbersBottom',
        font: 'crawlEasycapFont',
        speed: 'crawlEasycapSpeed',
        background: 'crawlEasycapBackground',
        displayMode: 'crawlEasycapDisplayMode',
        crawl: 'crawlEasycapCrawl',
        position: 'crawlEasycapPosition',
        sdiSpeed: 'crawlEasycapSdiSpeed'
    });
    const EASYCAP_PREMADE_VALUES = Object.freeze({
        easycap: 'trilithic:easycap',
        easycap_sdi: 'trilithic:easycap_sdi'
    });
    const EASYCAP_LABELS = Object.freeze({
        easycap: 'Trilithic EASyCAP',
        easycap_sdi: 'Trilithic EASyCAP (SDI)'
    });

    function buildEasycapSettingsUi() {
        if (document.getElementById('easycapSettings')) {
            return;
        }
        const anchor = document.getElementById('easyplusSettings');
        if (!anchor || !anchor.parentNode) {
            return;
        }
        const defaults = normalizeEasycapSettings();
        const container = document.createElement('div');
        container.id = 'easycapSettings';
        container.hidden = true;

        const addRow = (scope, labelText, control) => {
            const row = document.createElement('div');
            row.className = 'easycap-setting';
            if (scope) {
                row.dataset.easycap = scope;
            }
            row.appendChild(document.createElement('br'));
            const label = document.createElement('label');
            label.htmlFor = control.id;
            label.textContent = labelText;
            row.appendChild(label);
            row.appendChild(document.createTextNode(' '));
            row.appendChild(control);
            container.appendChild(row);
        };
        const input = (key, type, attrs = {}) => {
            const node = document.createElement('input');
            node.type = type;
            node.id = EASYCAP_SETTING_IDS[key];
            Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, String(value)));
            if (type === 'checkbox') {
                node.checked = defaults[key] === true;
            } else {
                node.value = String(defaults[key]);
            }
            return node;
        };
        const select = (key, options) => {
            const node = document.createElement('select');
            node.id = EASYCAP_SETTING_IDS[key];
            options.forEach(([value, text]) => node.add(new Option(text, value)));
            node.value = String(defaults[key]);
            return node;
        };

        addRow('', 'Title Text (blank for none):', input('title', 'text', { maxlength: 80 }));
        addRow('', 'Show Event Text:', input('showEvent', 'checkbox'));
        addRow('', 'Show page numbers at the bottom of the screen (off puts them at the top):', input('pageNumbersBottom', 'checkbox'));
        addRow('', 'Font:', select('font', [['sans', 'Sans'], ['serif', 'Serif'], ['mono', 'Monospace']]));
        addRow('analog', 'Speed (characters per second, 1-99):', input('speed', 'number', { min: 1, max: 99 }));
        addRow('', 'Background Color:', input('background', 'color'));
        addRow('sdi', 'Display Mode:', select('displayMode', [['480i', '480i (640x480)'], ['720p', '720p (1280x720)'], ['1080i', '1080i (1920x1080)']]));
        addRow('sdi', 'Enable Crawl:', input('crawl', 'checkbox'));
        addRow('sdi', 'Crawl Position (1 is the top of the screen, 12 the bottom):', input('position', 'number', { min: 1, max: 12 }));
        addRow('sdi', 'Speed (1-10; 1 is the slowest):', input('sdiSpeed', 'number', { min: 1, max: 10 }));

        const note = document.createElement('p');
        note.id = 'easycapSettingsNote';
        note.className = 'inline-note';
        note.textContent = 'These match the EASyCAP\'s Video Output Configuration. Each page stays up for its characters at the set speed, and "Repetitions" sets how many times the alert text repeats. With the SDI crawl on, the title stays on screen and the alert text crawls on the chosen row.';
        container.appendChild(note);
        anchor.insertAdjacentElement('afterend', container);
    }

    function readEasycapSettings() {
        const raw = {};
        Object.entries(EASYCAP_SETTING_IDS).forEach(([key, id]) => {
            const node = document.getElementById(id);
            if (node) {
                raw[key] = node.type === 'checkbox' ? node.checked : node.value;
            }
        });
        return normalizeEasycapSettings(raw);
    }

    function applyEasycapSettingsToControls(settings) {
        if (!settings || typeof settings !== 'object') {
            return;
        }
        Object.entries(EASYCAP_SETTING_IDS).forEach(([key, id]) => {
            const node = document.getElementById(id);
            if (!node || settings[key] === undefined || settings[key] === null) {
                return;
            }
            if (node.type === 'checkbox') {
                node.checked = settings[key] === true;
            } else {
                node.value = String(settings[key]);
            }
        });
    }

    function syncEasycapSettingsVisibility(value) {
        const container = document.getElementById('easycapSettings');
        if (!container) {
            return;
        }
        const descriptor = parseBackgroundSelectionValue(value);
        const source = descriptor && descriptor.type === 'trilithic' ? descriptor.source : '';
        container.hidden = !isEasycapSource(source);
        const sdi = source === 'easycap_sdi';
        container.querySelectorAll('[data-easycap]').forEach((row) => {
            row.hidden = row.dataset.easycap === 'sdi' ? !sdi : sdi;
        });
    }

    function selectedEasycapSource(premadeValue) {
        const descriptor = parseBackgroundSelectionValue(premadeValue);
        return descriptor && descriptor.type === 'trilithic' && isEasycapSource(descriptor.source) ? descriptor.source : '';
    }

    function easycapTimeZone() {
        try {
            return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        } catch (err) {
            return 'UTC';
        }
    }

    async function formatEasycap(rawText, e2tMode, alertChoice) {
        const source = String(rawText ?? '').trim();
        if (e2tMode === true && source) {
            const overrideTzInput = document.getElementById('crawlUseOverrideTZ');
            const timezoneOverride = overrideTzInput && overrideTzInput.value ? overrideTzInput.value : null;
            try {
                await resourcesReady;
                const detail = parseHeaderDetailed(source, timezoneOverride, false, crawlSenderOverride());
                const localZone = easycapTimeZone();
                return {
                    header: true,
                    eventText: easycapEventName(detail.eventName),
                    message: easycapMessage({
                        originatorCode: detail.originator,
                        originatorName: detail.originatorName,
                        eventName: detail.eventName,
                        areaText: easycapAreaText(detail.locationNames, (code) => stateNameForLocation(code)),
                        untilText: easycapUntilText(detail.endTime, localZone, easycapZoneName(detail.endTime, timezoneOverride || localZone)),
                        sender: detail.senderId
                    })
                };
            } catch (error) {
                console.error('Failed to parse the EAS header for the EASyCAP screen:', error);
            }
        }
        const pickedEventCode = e2tMode !== true && alertChoice ? String(alertChoice.eventCode || '').trim() : '';
        const pickedEventName = pickedEventCode ? mapEasyplusEventCodeToFullName(pickedEventCode) : '';
        return {
            header: false,
            eventText: easycapEventName(pickedEventName),
            message: source
        };
    }

    function easycapFont(settings, size) {
        return `normal ${Math.round(size * 100) / 100}px "${EASYCAP_FONTS[settings.font]}"`;
    }

    async function renderEasycapScreens(source, model, settings) {
        const { width, height } = easycapDimensions(source, settings);
        const geometry = easycapGeometry(width, height);
        const titleFont = easycapFont(settings, geometry.titleSize);
        const bodyFont = easycapFont(settings, geometry.bodySize);
        await ensureFontsReady();
        await Promise.all([document.fonts.load(titleFont), document.fonts.load(bodyFont)]);
        const measureCtx = document.createElement('canvas').getContext('2d');
        const measureWith = (font) => (text) => {
            measureCtx.font = font;
            return measureCtx.measureText(text).width;
        };
        const header = easycapHeaderLines({ title: settings.title, eventText: model.eventText, showEvent: settings.showEvent }, measureWith(titleFont), geometry.wrapWidth);

        const draw = (headerBaselines, bodyLines, bodyStart, counter, counterBaseline) => {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = settings.background;
            ctx.fillRect(0, 0, width, height);
            ctx.fillStyle = '#FFFFFF';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'alphabetic';
            ctx.font = titleFont;
            header.forEach((line, index) => ctx.fillText(line, width / 2, headerBaselines[index]));
            ctx.font = bodyFont;
            bodyLines.forEach((line, index) => ctx.fillText(line, width / 2, bodyStart + index * geometry.bodyPitch));
            if (counter) {
                ctx.fillText(counter, width / 2, counterBaseline);
            }
            const img = new Image();
            img.width = width;
            img.height = height;
            img.src = canvas.toDataURL('image/png');
            return img;
        };

        const cps = easycapCharsPerSecond(source, settings);
        if (easycapCrawlActive(source, settings)) {
            const fontSize = Math.round(geometry.bodySize);
            const row = easycapCrawlRow(settings.position, height, fontSize);
            const top = easycapCrawlHeaderTop(geometry, header.length, row);
            const page = draw(header.map((_, index) => top + index * geometry.titlePitch), [], 0, '', 0);
            await waitForBackgroundImageLoad(page);
            const crawlStyle = {
                fontFamily: EASYCAP_FONTS[settings.font],
                fontSize,
                speed: easycapCrawlSpeed(cps, fontSize),
                textColor: '#FFFFFF'
            };
            window.__easycapLastRender = { source, width, height, header, pages: [], delays: [], crawl: { ...crawlStyle, top: row.top, row: row.row } };
            return { pages: [page], delays: [], width, height, crawl: { ...crawlStyle, top: row.top } };
        }

        const bodyLines = wrapEasycapText(model.message, measureWith(bodyFont), geometry.wrapWidth);
        const counterAtTop = !settings.pageNumbersBottom;
        let layout = easycapPageLayout(geometry, header.length, { counterAtTop });
        const pages = paginateEasycapLines(bodyLines, layout.linesPerPage);
        if (pages.length === 1 && counterAtTop) {
            layout = easycapPageLayout(geometry, header.length);
        }
        const images = pages.map((lines, index) => draw(layout.headerBaselines, lines, layout.bodyStart, easycapPageCounter(index, pages.length), layout.counterBaseline));
        await Promise.all(images.map(waitForBackgroundImageLoad));
        const delays = pages.map((lines) => easycapPageDelayMs(lines, cps));
        window.__easycapLastRender = { source, width, height, header, pages, delays, crawl: null };
        return { pages: images, delays, width, height, crawl: null };
    }

    async function easycapHeaderText(rawHeader) {
        const header = String(rawHeader ?? '').trim();
        if (!crawlSenderOverride() && (!window.EASREGEX || !window.EASREGEX.test(header))) {
            return null;
        }
        const model = await formatEasycap(header, true, null);
        return model.header ? easycapPlainText(model.message) : null;
    }

    function easycapSizing(source, settings) {
        const { width, height } = easycapDimensions(source, settings);
        if (!easycapCrawlActive(source, settings)) {
            return { width, height, topLeft: getPremadeTopLeft(source) };
        }
        const fontSize = Math.round(easycapGeometry(width, height).bodySize);
        return { width, height, topLeft: { x: 0, y: easycapCrawlRow(settings.position, height, fontSize).top } };
    }

    let lastEasycapCrawlStyleKey = '';

    function applyEasycapCrawlStyle(style, controls) {
        if (!style) {
            lastEasycapCrawlStyleKey = '';
            return false;
        }
        const key = JSON.stringify(style);
        if (key === lastEasycapCrawlStyleKey) {
            return false;
        }
        lastEasycapCrawlStyleKey = key;
        const set = (id, value) => {
            const node = document.getElementById(id);
            if (!node) return;
            if (node.type === 'checkbox') {
                node.checked = value === true;
            } else {
                node.value = String(value);
            }
        };
        set('crawlFontFamily', style.fontFamily);
        set('crawlFontSize', style.fontSize);
        set('crawlSpeed', style.speed);
        set('crawlTextColor', style.textColor);
        set('crawlOutlineWidth', 0);
        set('crawlKerning', 0);
        set('crawlTextWidth', 100);
        set('crawlUseVDSMode', false);
        if (controls) {
            controls.fontFamily = style.fontFamily;
            controls.fontSize = String(style.fontSize);
            controls.speed = String(style.speed);
            controls.textColor = style.textColor;
            controls.outlineWidth = '0';
            controls.crawlKerning = '0';
            controls.crawlTextWidth = '100';
            controls.useVDSMode = false;
        }
        return true;
    }

    async function loadCrawlBackgroundAssets(mode) {
        if (mode !== 'premade') {
            stopDasdecRotationState();
            window.__dasdecBackground = null;
        }
        if (mode === 'image') {
            const image = await loadImageFromInput('crawlBackgroundImageFile');
            return {
                image,
                width: image ? image.naturalWidth : null,
                height: image ? image.naturalHeight : null
            };
        }

        if (mode === 'video') {
            const video = await loadBackgroundVideoFromFile(getFileFromInput('crawlBackgroundVideoFile'));
            return {
                image: null,
                video,
                width: video ? video.videoWidth : null,
                height: video ? video.videoHeight : null
            };
        }

        if (mode === 'premade') {
            window.__dasdecBackground = null;
            const premadeSelect = document.getElementById('crawlBackgroundPremadeSelect');

            if (premadeSelect) {
                const descriptor = parseBackgroundSelectionValue(premadeSelect.value);
                if (descriptor) {
                    if (!isDasdecSource(descriptor.source)) {
                        stopDasdecRotationState();
                    }

                    syncEasyplusSettingsVisibility(premadeSelect.value);

                    if (descriptor.type === SCREEN_TYPE) {
                        const screen = getScreen(descriptor.source);
                        if (screen) {
                            const rendered = await renderScreenFrames(screen, await buildCustomScreenTokens(screen));
                            const frames = rendered.frames.filter(Boolean);
                            const inset = screen.crawl.enabled ? screen.crawl.inset : undefined;
                            if (frames.length > 1) {
                                const flashingImage = new Image();
                                flashingImage.src = frames[0].src;
                                await waitForBackgroundImageLoad(flashingImage);
                                const pagesDriveLength = rendered.pageCount > 1 && !screen.crawl.enabled;
                                const repetitionsEl = document.getElementById('crawlRepetitions');
                                const repetitions = Math.max(1, Math.min(10, Math.round(Number(repetitionsEl ? repetitionsEl.value : 1) || 1)));
                                window.__dasdecBackground = {
                                    pages: frames,
                                    rotationDelayMs: rendered.rotationDelayMs,
                                    drivesTotalFrames: pagesDriveLength,
                                    repetitions: pagesDriveLength ? repetitions : undefined,
                                    totalDisplays: pagesDriveLength ? repetitions * frames.length : undefined,
                                    width: rendered.width,
                                    height: rendered.height
                                };
                                const rotationState = createPageRotationState(frames, rendered.rotationDelayMs, flashingImage);
                                window.__dasdecRotationState = rotationState;
                                rotationState.resume();
                                return {
                                    image: flashingImage,
                                    width: rendered.width,
                                    height: rendered.height,
                                    inset,
                                    topLeft: rendered.topLeft,
                                    source: descriptor.source
                                };
                            }
                            if (frames.length) {
                                return {
                                    image: frames[0],
                                    width: rendered.width,
                                    height: rendered.height,
                                    inset,
                                    topLeft: rendered.topLeft,
                                    source: descriptor.source
                                };
                            }
                        }
                    }

                    else if (descriptor && descriptor.type === 'image') {
                        const media = await loadMediaElementFromSource(descriptor.type, descriptor.source);
                        if (media) {
                            const topLeft = getPremadeTopLeft(descriptor.source);
                            return {
                                image: media,
                                width: media ? media.naturalWidth : null,
                                height: media ? media.naturalHeight : null,
                                topLeft,
                                source: descriptor.source
                            };
                        }
                    }

                    else if (descriptor.source === 'easyplus_gray') {
                        const originator = document.getElementById('easyplusOriginator').value;
                        const eventCode = document.getElementById('easyplusEventCode').value;
                        const [media, usesTwoPlusLayout] = await Promise.all([
                            generateEasyPlusBackgroundImage('mode2', originator, eventCode),
                            determineEasyplusMode2UsesTwoPlusLayout(eventCode)
                        ]);
                        if (media) {
                            const layoutKey = usesTwoPlusLayout ? `${descriptor.source}_2plus` : descriptor.source;
                            const topLeft = getPremadeTopLeft(layoutKey);
                            const width = media.naturalWidth || media.width || 1920;
                            const height = media.naturalHeight || media.height || 1080;
                            return {
                                image: media,
                                width,
                                height,
                                topLeft,
                                source: descriptor.source
                            };
                        }
                    }

                    else if (descriptor.source === EASYPLUS_GREEN_SOURCE) {
                        const eventCode = document.getElementById('easyplusEventCode').value;
                        const images = await generateEasyplusGreenImages(eventCode, readEasyplusGreenSettings());
                        return {
                            image: images.screen,
                            width: EASYPLUS_GREEN_DIMENSIONS.width,
                            height: EASYPLUS_GREEN_DIMENSIONS.height,
                            topLeft: getPremadeTopLeft(descriptor.source),
                            source: descriptor.source,
                            intro: images.intro
                        };
                    }

                    else if (descriptor.source === 'easyplus') {
                        const originator = document.getElementById('easyplusOriginator').value;
                        const eventCode = document.getElementById('easyplusEventCode').value;
                        const media = await generateEasyPlusBackgroundImage('mode1', originator, eventCode);
                        if (media) {
                            const topLeft = getPremadeTopLeft(descriptor.source);
                            const width = media.naturalWidth || media.width || 1920;
                            const height = media.naturalHeight || media.height || 1080;
                            return {
                                image: media,
                                width,
                                height,
                                topLeft,
                                source: descriptor.source
                            };
                        }
                    }

                    else if (isDasdecSource(descriptor.source)) {
                        stopDasdecRotationState();
                        window.__dasdecBackground = null;
                        const rawHeader = document.getElementById('crawlMode').value === "header" ? document.getElementById('crawlRawHeader').value : document.getElementById('crawlText').value;
                        let pages = await formatDasdec(rawHeader, document.getElementById('crawlMode').value === "header" ? true : false, descriptor.source);
                        pages = Array.isArray(pages) ? pages : [];

                        const renderedPages = (await Promise.all(pages.map((page) => generateDasdecScreenImage(page, descriptor.source)))).filter(Boolean);

                        if (renderedPages.length) {
                            const rotationDelayMs = 4000;
                            const repetitionsEl = document.getElementById('crawlRepetitions');
                            const rawRepetitionInput = repetitionsEl ? Number(repetitionsEl.value) : 1;
                            const repetitions = Math.max(1, Math.min(10, Math.round(rawRepetitionInput || 1)));
                            const totalDisplays = repetitions * renderedPages.length;
                            const baseMedia = renderedPages[0];
                            const baseWidth = baseMedia
                                ? (baseMedia.naturalWidth || baseMedia.width || DASDEC_RENDER_DIMENSIONS.width)
                                : DASDEC_RENDER_DIMENSIONS.width;
                            const baseHeight = baseMedia
                                ? (baseMedia.naturalHeight || baseMedia.height || DASDEC_RENDER_DIMENSIONS.height)
                                : DASDEC_RENDER_DIMENSIONS.height;
                            const rotatingImage = new Image();
                            rotatingImage.src = baseMedia.src;
                            await waitForBackgroundImageLoad(rotatingImage);

                            const dasdecBackgroundMeta = {
                                pages: renderedPages,
                                rotationDelayMs,
                                repetitions,
                                totalDisplays,
                                drivesTotalFrames: true,
                                width: baseWidth,
                                height: baseHeight
                            };
                            window.__dasdecBackground = dasdecBackgroundMeta;

                            const rotationState = createPageRotationState(renderedPages, rotationDelayMs, rotatingImage);

                            window.__dasdecRotationState = rotationState;
                            rotationState.resume();
                            const topLeft = getPremadeTopLeft(descriptor.source);
                            return {
                                image: rotatingImage,
                                width: baseWidth,
                                height: baseHeight,
                                topLeft,
                                source: descriptor.source
                            };
                        }
                        window.__dasdecBackground = null;
                    }

                    else if (descriptor.source === 'eas_1cg') {
                        const crawlModeValue = document.getElementById('crawlMode').value;
                        const rawHeader = crawlModeValue === 'header'
                            ? document.getElementById('crawlRawHeader').value
                            : document.getElementById('crawlText').value;
                        const screenLines = await formatEas1cg(rawHeader, crawlModeValue === 'header');
                        const media = await generateEas1cgScreenImage(screenLines);

                        if (media) {
                            const topLeft = getPremadeTopLeft(descriptor.source);
                            return {
                                image: media,
                                width: media.naturalWidth || media.width || EAS_1CG_RENDER_DIMENSIONS.width,
                                height: media.naturalHeight || media.height || EAS_1CG_RENDER_DIMENSIONS.height,
                                topLeft,
                                source: descriptor.source
                            };
                        }
                    }

                    else if (descriptor.source === 'atari_800xl') {
                        stopDasdecRotationState();
                        window.__dasdecBackground = null;
                        const crawlModeValue = document.getElementById('crawlMode').value;
                        const rawHeader = crawlModeValue === 'header'
                            ? document.getElementById('crawlRawHeader').value
                            : document.getElementById('crawlText').value;
                        const model = await formatAtari(rawHeader, crawlModeValue === 'header', readAlertPickerChoice());
                        const frames = (await Promise.all([
                            generateAtariScreenImage(model, { showEvent: true }),
                            generateAtariScreenImage(model, { showEvent: false })
                        ])).filter(Boolean);

                        if (frames.length) {
                            const baseMedia = frames[0];
                            const baseWidth = baseMedia.naturalWidth || baseMedia.width || ATARI_RENDER_DIMENSIONS.width;
                            const baseHeight = baseMedia.naturalHeight || baseMedia.height || ATARI_RENDER_DIMENSIONS.height;
                            const flashingImage = new Image();
                            flashingImage.src = baseMedia.src;
                            await waitForBackgroundImageLoad(flashingImage);

                            window.__dasdecBackground = {
                                pages: frames,
                                rotationDelayMs: ATARI_FLASH_INTERVAL_MS,
                                drivesTotalFrames: false,
                                width: baseWidth,
                                height: baseHeight
                            };

                            const rotationState = createPageRotationState(frames, ATARI_FLASH_INTERVAL_MS, flashingImage);
                            window.__dasdecRotationState = rotationState;
                            rotationState.resume();

                            const topLeft = getPremadeTopLeft(descriptor.source);
                            return {
                                image: flashingImage,
                                width: baseWidth,
                                height: baseHeight,
                                topLeft,
                                source: descriptor.source
                            };
                        }
                        window.__dasdecBackground = null;
                    }

                    else if (descriptor.source === PSC_902_SOURCE) {
                        stopDasdecRotationState();
                        window.__dasdecBackground = null;
                        const fromHeader = document.getElementById('crawlMode').value === 'header';
                        const rawHeader = fromHeader ? document.getElementById('crawlRawHeader').value : '';
                        const model = await formatPsc902(rawHeader, fromHeader, readAlertPickerChoice());
                        const media = await generatePsc902ScreenImage(model);
                        if (media) {
                            return {
                                image: media,
                                width: media.naturalWidth || media.width || PSC_902_RENDER_DIMENSIONS.width,
                                height: media.naturalHeight || media.height || PSC_902_RENDER_DIMENSIONS.height,
                                topLeft: getPremadeTopLeft(descriptor.source),
                                source: descriptor.source
                            };
                        }
                    }

                    else if (selectedEasycapSource(premadeSelect.value)) {
                        stopDasdecRotationState();
                        window.__dasdecBackground = null;
                        const crawlModeValue = document.getElementById('crawlMode').value;
                        const rawText = crawlModeValue === 'header'
                            ? document.getElementById('crawlRawHeader').value
                            : document.getElementById('crawlText').value;
                        const settings = readEasycapSettings();
                        const model = await formatEasycap(rawText, crawlModeValue === 'header', readAlertPickerChoice());
                        const rendered = await renderEasycapScreens(descriptor.source, model, settings);
                        const sizing = easycapSizing(descriptor.source, settings);
                        if (rendered.crawl) {
                            return {
                                image: rendered.pages[0],
                                width: rendered.width,
                                height: rendered.height,
                                topLeft: sizing.topLeft,
                                source: descriptor.source,
                                crawlStyle: {
                                    fontFamily: rendered.crawl.fontFamily,
                                    fontSize: rendered.crawl.fontSize,
                                    speed: rendered.crawl.speed,
                                    textColor: rendered.crawl.textColor
                                }
                            };
                        }
                        if (rendered.pages.length) {
                            const repetitionsEl = document.getElementById('crawlRepetitions');
                            const repetitions = Math.max(1, Math.min(10, Math.round(Number(repetitionsEl ? repetitionsEl.value : 1) || 1)));
                            const rotatingImage = new Image();
                            rotatingImage.src = rendered.pages[0].src;
                            await waitForBackgroundImageLoad(rotatingImage);
                            window.__dasdecBackground = {
                                pages: rendered.pages,
                                rotationDelayMs: rendered.delays[0],
                                pageDelaysMs: rendered.delays,
                                repetitions,
                                totalDisplays: repetitions * rendered.pages.length,
                                drivesTotalFrames: true,
                                width: rendered.width,
                                height: rendered.height
                            };
                            const rotationState = createPageRotationState(rendered.pages, rendered.delays[0], rotatingImage, rendered.delays);
                            window.__dasdecRotationState = rotationState;
                            rotationState.resume();
                            return {
                                image: rotatingImage,
                                width: rendered.width,
                                height: rendered.height,
                                topLeft: sizing.topLeft,
                                source: descriptor.source
                            };
                        }
                    }
                }
            }
        }

        return { image: null, width: null, height: null };
    }

    function applyBackgroundToGenerator(generator, mode, assets, videoFit) {
        if (!generator) return;
        const resolvedAssets = assets || {};
        const previousVideo = generator.bgVideo;
        const nextVideo = mode === 'video' && resolvedAssets.video ? resolvedAssets.video : null;
        generator.setBgImage(null);
        generator.setBgVideo(nextVideo, videoFit);
        if (previousVideo && previousVideo !== nextVideo) {
            releaseBackgroundVideo(previousVideo);
        }

        if (resolvedAssets.image && (mode === 'image' || mode === 'premade')) {
            generator.setBgImage(resolvedAssets.image);
        }
        const intro = mode === 'premade' && resolvedAssets.intro ? resolvedAssets.intro : null;
        generator.setIntro(intro ? intro.image : null, intro ? intro.ms : 0);
        generator.textShadow = mode === 'premade' && resolvedAssets.source === PSC_902_SOURCE
            ? { color: PSC_902_SHADOW_COLOR, offset: PSC_902_CRAWL_SHADOW }
            : null;
    }

    let crawlPaused = true;

    function setPauseButtonState(paused) {
        crawlPaused = Boolean(paused);
        const pauseButton = document.getElementById('pauseCrawl');
        if (pauseButton) {
            pauseButton.innerText = crawlPaused ? 'Unpause Crawl' : 'Pause Crawl';
        }
    }

    function handleFrameStep(step) {
        if (Number(step) >= 0) {
            stepDasdecRotationState(1);
            if (window.crawlGenerator) {
                window.crawlGenerator.getNextFrame();
            }
        } else {
            stepDasdecRotationState(-1);
            if (window.crawlGenerator) {
                window.crawlGenerator.getPrevFrame();
            }
        }
    }

    let crawlApplyToken = 0;
    let crawlApplyTimer = null;
    let crawlApplyRunning = null;
    let crawlBootstrapped = false;
    let lastAutoSizedVideo = null;
    const crawlAssetCache = {
        fontKey: null,
        fontFamily: null,
        backgroundKey: null,
        backgroundAssets: null,
        headerKey: null,
        headerText: null
    };

    function crawlFileToken(inputId) {
        const file = getFileFromInput(inputId);
        return file ? `${file.name}:${file.size}:${file.lastModified}` : '';
    }

    function readCrawlControls() {
        const value = (id) => {
            const el = document.getElementById(id);
            return el ? el.value : '';
        };
        const checked = (id) => {
            const el = document.getElementById(id);
            return el ? Boolean(el.checked) : false;
        };
        const crawlBackgroundMode = value('crawlBackgroundMode');
        const crawlMode = value('crawlMode');
        const rawHeader = value('crawlRawHeader');
        return {
            text: value('crawlText'),
            speed: value('crawlSpeed'),
            fontSize: value('crawlFontSize'),
            textColor: value('crawlTextColor'),
            bgColor: crawlBackgroundMode === 'transparent' ? 'transparent' : value('crawlBgColor'),
            crawlMode,
            rawHeader: crawlMode === 'header' ? rawHeader : '',
            useLocalTZ: checked('crawlUseLocalTZ'),
            useOverrideTZ: value('crawlUseOverrideTZ'),
            overrideSender: value('crawlOverrideSender').trim(),
            endecMode: value('endecMode'),
            useVDSMode: checked('crawlUseVDSMode'),
            fontFamily: value('crawlFontFamily') || 'Arial',
            fontStyle: value('crawlFontStyle') || 'normal',
            outlineColor: value('crawlOutlineColor'),
            outlineWidth: value('crawlOutlineWidth'),
            outlineJoin: value('crawlOutlineJoin'),
            crawlWidth: value('crawlWidth'),
            crawlHeight: value('crawlHeight'),
            crawlInset: value('crawlInset'),
            crawlRestartDelay: value('crawlRestartDelay'),
            crawlBackgroundMode,
            crawlBackgroundVideoFit: value('crawlBackgroundVideoFit') || 'stretch',
            crawlVideoBarPosition: value('crawlVideoBarPosition') || 'top',
            crawlVideoBarY: value('crawlVideoBarY'),
            crawlVideoBarHeight: value('crawlVideoBarHeight'),
            crawlVideoBarOpacity: value('crawlVideoBarOpacity'),
            crawlBarColor: value('crawlBarColor') || '#000000',
            crawlImageBar: checked('crawlImageBar'),
            crawlVideoStart: value('crawlVideoStart'),
            crawlVideoEnd: value('crawlVideoEnd'),
            crawlVideoStopAtEnd: checked('crawlVideoStopAtEnd'),
            crawlBackgroundPremade: value('crawlBackgroundPremadeSelect'),
            easyplusOriginator: value('easyplusOriginator'),
            easyplusEventCode: value('easyplusEventCode'),
            crawlTopLeftOffsetX: value('crawlTopLeftPixelX'),
            crawlTopLeftOffsetY: value('crawlTopLeftPixelY'),
            crawlTopLeftManual: checked('crawlTopLeftManual'),
            repetitions: value('crawlRepetitions'),
            crawlKerning: value('crawlKerning'),
            crawlTextWidth: value('crawlTextWidth'),
            ...Object.fromEntries(Object.values(EASYCAP_SETTING_IDS).map((id) => {
                const node = document.getElementById(id);
                return [id, node && node.type === 'checkbox' ? node.checked : (node ? node.value : '')];
            }))
        };
    }

    async function resolveCrawlFontForApply(controls) {
        const key = `${controls.fontFamily}|${crawlFileToken('crawlCustomFontFile')}`;
        if (crawlAssetCache.fontKey === key && crawlAssetCache.fontFamily) {
            return crawlAssetCache.fontFamily;
        }
        const previousKey = crawlAssetCache.fontKey;
        try {
            const resolved = await resolveCrawlFontFamily(controls.fontFamily);
            crawlAssetCache.fontKey = key;
            crawlAssetCache.fontFamily = resolved;
            return resolved;
        } catch (err) {
            crawlAssetCache.fontKey = key;
            if (controls.fontFamily === USER_UPLOAD_FONT_FAMILY && previousKey !== key) {
                addStatus('Choose a .ttf or .otf file to use the User-Upload font. Keeping the current font until you do.', 'WARN');
            }
            return crawlAssetCache.fontFamily || 'Arial';
        }
    }

    function crawlBackgroundCacheKey(controls) {
        const descriptor = controls.crawlBackgroundMode === 'premade'
            ? parseBackgroundSelectionValue(controls.crawlBackgroundPremade)
            : null;
        const source = descriptor ? descriptor.source : '';
        const isScreen = Boolean(descriptor && descriptor.type === SCREEN_TYPE);
        const easycap = Boolean(selectedEasycapSource(controls.crawlBackgroundPremade)) && controls.crawlBackgroundMode === 'premade';
        const usesCrawlText = isScreen || isDasdecSource(source) || source === 'eas_1cg' || source === 'atari_800xl' || source === PSC_902_SOURCE || easycap;
        const screen = isScreen ? getScreen(source) : null;
        return [
            controls.crawlBackgroundMode,
            controls.crawlBackgroundPremade,
            isScreen ? `${screen ? screen.updated : 'missing'}:${controls.endecMode}` : '',
            crawlFileToken('crawlBackgroundImageFile'),
            controls.crawlBackgroundMode === 'video' ? crawlFileToken('crawlBackgroundVideoFile') : '',
            controls.easyplusOriginator,
            controls.easyplusEventCode,
            usesCrawlText ? `${controls.crawlMode}:${controls.rawHeader}:${controls.text}` : '',
            usesCrawlText ? `${controls.useLocalTZ}:${controls.useOverrideTZ}:${controls.overrideSender}` : '',
            usesCrawlText ? controls.repetitions : '',
            easycap ? JSON.stringify(readEasycapSettings()) : '',
            source === EASYPLUS_GREEN_SOURCE ? JSON.stringify(readEasyplusGreenSettings()) : ''
        ].join('|');
    }

    async function loadCrawlBackgroundForApply(controls) {
        const key = crawlBackgroundCacheKey(controls);
        if (crawlAssetCache.backgroundKey === key && crawlAssetCache.backgroundAssets) {
            return crawlAssetCache.backgroundAssets;
        }
        const assets = await loadCrawlBackgroundAssets(controls.crawlBackgroundMode);
        crawlAssetCache.backgroundKey = key;
        crawlAssetCache.backgroundAssets = assets;
        return assets;
    }

    async function resolveCrawlTextForApply(controls) {
        if (controls.crawlMode !== 'header') {
            return controls.text || '';
        }
        if (!controls.rawHeader || !controls.rawHeader.trim()) {
            return null;
        }
        const easycap = controls.crawlBackgroundMode === 'premade' && Boolean(selectedEasycapSource(controls.crawlBackgroundPremade));
        const key = [controls.rawHeader, controls.useLocalTZ, controls.useOverrideTZ, controls.overrideSender, easycap ? 'easycap' : controls.endecMode].join('|');
        if (crawlAssetCache.headerKey === key) {
            return crawlAssetCache.headerText;
        }
        let readable = null;
        try {
            readable = easycap
                ? await easycapHeaderText(controls.rawHeader)
                : await header_to_readable(controls.rawHeader, controls.useLocalTZ, controls.useOverrideTZ, controls.endecMode, controls.overrideSender || null);
        } catch (err) {
            readable = null;
        }
        const warn = readable === null && crawlAssetCache.headerKey !== key;
        crawlAssetCache.headerKey = key;
        crawlAssetCache.headerText = readable;
        if (warn) {
            addStatus('That is not a valid EAS header yet, so the crawl text is unchanged.', 'WARN');
        }
        return readable;
    }

    function syncDasdecRepetitions(value) {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 1 || parsed > 10) return;
        const repetitions = Math.round(parsed);
        const dasdec = window.__dasdecBackground;
        if (dasdec && Array.isArray(dasdec.pages) && dasdec.pages.length) {
            dasdec.repetitions = repetitions;
            dasdec.totalDisplays = repetitions * dasdec.pages.length;
        }
    }

    function persistCrawlSettings(controls) {
        try {
            localStorage.setItem(localStorageKey, JSON.stringify(controls));
        } catch (err) {
            console.error('Could not save crawl settings:', err);
        }
    }

    async function applyCrawlSettings() {
        const crawlDisplay = document.getElementById('crawlDisplay');
        if (!crawlDisplay) return;

        const token = ++crawlApplyToken;
        const controls = readCrawlControls();
        const barYInput = document.getElementById('crawlVideoBarY');
        if (barYInput) {
            barYInput.disabled = controls.crawlVideoBarPosition !== 'custom';
        }

        let resolvedFontFamily = await resolveCrawlFontForApply(controls);
        await ensureFontsReady();
        try {
            await document.fonts.load(`${controls.fontStyle} ${controls.fontSize}px "${resolvedFontFamily}"`);
        } catch (err) { }
        const backgroundAssets = await loadCrawlBackgroundForApply(controls);
        const easycapStyle = controls.crawlBackgroundMode === 'premade' ? backgroundAssets.crawlStyle : null;
        if (applyEasycapCrawlStyle(easycapStyle, controls)) {
            resolvedFontFamily = await resolveCrawlFontForApply(controls);
            try {
                await document.fonts.load(`${controls.fontStyle} ${controls.fontSize}px "${resolvedFontFamily}"`);
            } catch (err) { }
        }
        const resolvedText = await resolveCrawlTextForApply(controls);

        if (token !== crawlApplyToken) return;

        const isNewGenerator = !window.crawlGenerator;
        if (isNewGenerator) {
            window.crawlGenerator = new TextCrawlGenerator(crawlDisplay);
        }
        const generator = window.crawlGenerator;

        let appliedAutoSizing = false;
        if (controls.crawlBackgroundMode === 'premade') {
            const autoMeta = {
                width: backgroundAssets.width,
                height: backgroundAssets.height,
                topLeft: backgroundAssets.topLeft
            };
            if (Number.isFinite(backgroundAssets.inset)) {
                autoMeta.inset = backgroundAssets.inset;
            }
            appliedAutoSizing = updateCrawlControlsFromAsset(autoMeta, { generator, premade: true });
        }

        if (controls.crawlBackgroundMode === 'video' && backgroundAssets.video && backgroundAssets.video !== lastAutoSizedVideo) {
            lastAutoSizedVideo = backgroundAssets.video;
            appliedAutoSizing = updateCrawlControlsFromAsset({ width: backgroundAssets.width, height: backgroundAssets.height }, { generator });
        }

        ['crawlTopLeftPixelX', 'crawlTopLeftPixelY', 'crawlInset', 'crawlWidth', 'crawlHeight'].forEach((id) => {
            const input = document.getElementById(id);
            if (!input || input.value === undefined) return;
            if (id === 'crawlTopLeftPixelX') controls.crawlTopLeftOffsetX = input.value;
            else if (id === 'crawlTopLeftPixelY') controls.crawlTopLeftOffsetY = input.value;
            else if (id === 'crawlInset') controls.crawlInset = input.value;
            else if (id === 'crawlWidth') controls.crawlWidth = input.value;
            else controls.crawlHeight = input.value;
        });

        persistCrawlSettings(controls);

        if (!appliedAutoSizing) {
            applyCrawlSizeToGenerator(generator);
        }

        applyBackgroundToGenerator(generator, controls.crawlBackgroundMode, backgroundAssets, controls.crawlBackgroundVideoFit);
        generator.setBgVideoRange(controls.crawlVideoStart, controls.crawlVideoEnd, controls.crawlVideoStopAtEnd);
        const opacityPercent = Number(controls.crawlVideoBarOpacity);
        const barShown = (controls.crawlBackgroundMode === 'video' && backgroundAssets.video)
            || (controls.crawlBackgroundMode === 'image' && controls.crawlImageBar);
        generator.setOverlayBar(barShown ? {
            position: controls.crawlVideoBarPosition,
            y: controls.crawlVideoBarY,
            height: controls.crawlVideoBarHeight,
            color: controls.crawlBarColor,
            opacity: Number.isFinite(opacityPercent) && controls.crawlVideoBarOpacity !== '' ? opacityPercent / 100 : 1
        } : null);

        if (resolvedText !== null) {
            generator.setText(resolvedText);
        }

        if (backgroundAssets.image) {
            generator.setBgColor('rgba(0,0,0,0)');
        }

        if (controls.crawlBackgroundMode === 'premade' || controls.crawlTopLeftManual) {
            generator.setTopLeftOffsetX(controls.crawlTopLeftOffsetX);
            generator.setTopLeftOffsetY(controls.crawlTopLeftOffsetY);
        } else {
            generator.clearTopLeftOffset();
        }

        generator.setSpeed(controls.speed);
        generator.setFontSize(controls.fontSize);
        generator.setTextColor(controls.textColor);
        generator.setBgColor(controls.bgColor === 'transparent' ? 'rgba(0,0,0,0)' : controls.bgColor);
        generator.setFontFamily(resolvedFontFamily);
        generator.setFontStyle(controls.fontStyle);
        generator.setOutlineColor(controls.outlineColor);
        generator.setOutlineWidth(controls.outlineWidth);
        generator.setOutlineJoin(controls.outlineJoin);
        generator.setCrawlInset(controls.crawlInset);
        generator.setCrawlRestartDelay(controls.crawlRestartDelay);
        generator.setVDSMode(controls.useVDSMode);
        generator.setRepetitions(controls.repetitions);
        syncDasdecRepetitions(controls.repetitions);
        generator.setKerning(controls.crawlKerning);
        generator.setTextWidth(controls.crawlTextWidth);

        if (isNewGenerator) {
            generator._updateButtons(false);
            generator.stop();
            setPauseButtonState(true);
            pauseDasdecRotationState();
        } else if (crawlPaused) {
            generator._renderFrame({ advance: false });
        }
    }

    function runCrawlApply() {
        crawlApplyRunning = (crawlApplyRunning || Promise.resolve())
            .catch(() => { })
            .then(() => applyCrawlSettings())
            .catch((err) => {
                console.error('Crawl settings could not be applied:', err);
                addStatus(`Could not apply crawl settings: ${err?.message || err}`, 'ERROR');
            });
        return crawlApplyRunning;
    }

    function scheduleCrawlApply(delay = 200) {
        if (crawlApplyTimer) {
            clearTimeout(crawlApplyTimer);
        }
        crawlApplyTimer = setTimeout(() => {
            crawlApplyTimer = null;
            runCrawlApply();
        }, delay);
    }

    async function flushCrawlApply() {
        if (crawlApplyTimer) {
            clearTimeout(crawlApplyTimer);
            crawlApplyTimer = null;
            runCrawlApply();
        }
        if (crawlApplyRunning) {
            try {
                await crawlApplyRunning;
            } catch (err) { }
        }
    }

    buildEasycapSettingsUi();

    const CRAWL_LIVE_INPUT_IDS = [
        'crawlText', 'crawlRawHeader', 'crawlSpeed', 'crawlFontSize', 'crawlTextColor',
        'crawlBgColor', 'crawlMode', 'crawlUseLocalTZ', 'crawlUseOverrideTZ', 'crawlOverrideSender', 'endecMode',
        'crawlUseVDSMode', 'crawlFontFamily', 'crawlCustomFontFile',
        'crawlFontStyle', 'crawlOutlineColor', 'crawlOutlineWidth', 'crawlOutlineJoin',
        'crawlWidth', 'crawlHeight', 'crawlInset', 'crawlTopLeftManual',
        'crawlTopLeftPixelX', 'crawlTopLeftPixelY',
        'crawlKerning', 'crawlTextWidth', 'crawlRestartDelay', 'crawlRepetitions',
        'crawlBackgroundMode', 'crawlBackgroundImageFile', 'crawlBackgroundVideoFile', 'crawlBackgroundVideoFit', 'crawlBackgroundPremadeSelect',
        'crawlVideoBarPosition', 'crawlVideoBarY', 'crawlVideoBarHeight', 'crawlVideoBarOpacity',
        'crawlBarColor', 'crawlImageBar',
        'crawlVideoStart', 'crawlVideoEnd', 'crawlVideoStopAtEnd',
        'easyplusOriginator', 'easyplusEventCode',
        ...EASYPLUS_GREEN_SETTING_IDS,
        ...Object.values(EASYCAP_SETTING_IDS)
    ];

    CRAWL_LIVE_INPUT_IDS.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('input', () => scheduleCrawlApply());
        el.addEventListener('change', () => scheduleCrawlApply());
    });

    function attachCrawlEditorListener() {
        const editor = window.crawlEditor;
        if (!editor || editor.__liveApplyAttached) return;
        editor.__liveApplyAttached = true;
        editor.on('change', () => {
            editor.save();
            scheduleCrawlApply(300);
        });
    }

    async function bootstrapCrawl() {
        if (crawlBootstrapped) return;
        crawlBootstrapped = true;
        const modeInput = document.getElementById('crawlMode');
        if (!modeInput || modeInput.value !== 'header') {
            try {
                await initCrawlEditor();
            } catch (err) {
                console.error('Could not initialize the crawl text editor:', err);
            }
        }
        attachCrawlEditorListener();
        await runCrawlApply();
    }

    document.getElementById('stopCrawl').addEventListener('click', () => {
        if (!window.crawlGenerator) return;
        pauseDasdecRotationState();
        window.crawlGenerator.stop();
        setPauseButtonState(true);
    });

    document.getElementById('pauseCrawl').addEventListener('click', () => {
        if (!window.crawlGenerator) return;
        const shouldPause = !crawlPaused;
        setPauseButtonState(shouldPause);
        if (shouldPause) {
            window.crawlGenerator.pause();
            pauseDasdecRotationState();
        }
        else {
            window.crawlGenerator.unpause();
            resumeDasdecRotationState();
        }
    });

    const nextFrameButton = document.getElementById('nextFrame');
    if (nextFrameButton) {
        nextFrameButton.addEventListener('click', () => handleFrameStep(1));
    }

    const prevFrameButton = document.getElementById('prevFrame');
    if (prevFrameButton) {
        prevFrameButton.addEventListener('click', () => handleFrameStep(-1));
    }

    document.getElementById('exportCrawlGIF').addEventListener('click', async () => {
        await flushCrawlApply();
        if (!window.crawlGenerator) return;
        exportAsGIF(window.crawlGenerator.canvas, 'text_crawl.gif');
    });

    document.getElementById('exportCrawlVideo').addEventListener('click', async () => {
        await flushCrawlApply();
        if (!window.crawlGenerator) return;
        exportAsVideo(window.crawlGenerator.canvas);
    });

    document.getElementById('crawlMode').addEventListener('change', (event) => {
        const mode = event.target.value;
        const rawHeaderClassItems = document.getElementsByClassName('crawl-raw-header');
        const crawlTextClassItems = document.getElementsByClassName('crawl-text');

        if (mode === 'header') {
            Array.from(rawHeaderClassItems).forEach((el) => {
                el.style.display = 'inline-block';
            });
            Array.from(crawlTextClassItems).forEach((el) => {
                el.style.display = 'none';
            });
            document.getElementById('E2TOptions').style.display = 'block';
        }

        else {
            Array.from(rawHeaderClassItems).forEach((el) => {
                el.style.display = 'none';
            });
            Array.from(crawlTextClassItems).forEach((el) => {
                el.style.display = 'inline-block';
            });
            document.getElementById('E2TOptions').style.display = 'none';
        }
    });

    document.getElementById('crawlUseLocalTZ').addEventListener('change', (event) => {
        const useLocalTZ = event.target.checked;
        const crawlUseOverrideTZElements = document.getElementsByClassName('crawlOverrideTZ');

        if (useLocalTZ) {
            Array.from(crawlUseOverrideTZElements).forEach((el) => {
                el.style.display = 'none';
            });
        }

        else {
            Array.from(crawlUseOverrideTZElements).forEach((el) => {
                el.style.display = 'inline-block';
            });
        }
    });

    document.getElementById('crawlUseOverrideTZ').addEventListener('change', (event) => {
        const overrideTZ = event.target.value;

        if (overrideTZ != '') {
            document.getElementById('crawlUseLocalTZ').checked = false;
            document.getElementById('crawlUseLocalTZ').disabled = true;

            const crawlUseLocalTZElements = document.getElementsByClassName('localTZ');
            Array.from(crawlUseLocalTZElements).forEach((el) => {
                el.style.display = 'none';
            });

            const crawlUseOverrideTZElements = document.getElementsByClassName('crawlOverrideTZ');
            Array.from(crawlUseOverrideTZElements).forEach((el) => {
                el.style.display = 'inline-block';
            });
        }

        else {
            document.getElementById('crawlUseLocalTZ').disabled = false;

            const crawlUseLocalTZElements = document.getElementsByClassName('localTZ');
            Array.from(crawlUseLocalTZElements).forEach((el) => {
                el.style.display = 'inline-block';
            });
        }
    });

    document.getElementById('copyCrawlText').addEventListener('click', async () => {
        if (!window.crawlGenerator) {
            addStatus('The crawl is still loading. Try copying again in a moment.', 'WARN');
            return;
        }

        const crawlModeSelect = document.getElementById('crawlMode');
        const backgroundModeSelect = document.getElementById('crawlBackgroundMode');
        const premadeSelect = document.getElementById('crawlBackgroundPremadeSelect');
        const usingHeaderMode = crawlModeSelect && crawlModeSelect.value === 'header';
        const premadeDescriptor = premadeSelect ? parseBackgroundSelectionValue(premadeSelect.value) : null;
        const dasdecSource = premadeDescriptor && isDasdecSource(premadeDescriptor.source) ? premadeDescriptor.source : '';
        const usingDasdecBackground = backgroundModeSelect
            && backgroundModeSelect.value === 'premade'
            && Boolean(dasdecSource);
        const usingEas1cgBackground = backgroundModeSelect
            && backgroundModeSelect.value === 'premade'
            && premadeSelect
            && premadeSelect.value.includes('eas_1cg');
        const usingAtariBackground = backgroundModeSelect
            && backgroundModeSelect.value === 'premade'
            && premadeSelect
            && premadeSelect.value.includes('atari_800xl');

        let textToCopy = window.crawlGenerator.getCrawlText() || '';
        const customScreenId = backgroundModeSelect && backgroundModeSelect.value === 'premade'
            ? selectedCustomScreenId()
            : null;
        const customScreen = customScreenId ? getScreen(customScreenId) : null;

        if (customScreen) {
            try {
                const lines = await screenTextLines(customScreen, await buildCustomScreenTokens(customScreen));
                const screenText = lines.join('\n').trim();
                if (screenText) {
                    textToCopy = screenText;
                }
            } catch (error) {
                console.error('Failed to format the custom screen text for copying:', error);
                addStatus('Failed to format the custom screen text. Falling back to displayed crawl text.', 'WARN');
            }
        }

        else if (usingHeaderMode && usingDasdecBackground) {
            const rawHeader = document.getElementById('crawlRawHeader').value;
            if (!rawHeader) {
                alert('Please provide an EAS header before copying DASDEC text.');
                return;
            }
            try {
                const pages = await formatDasdecEAS2Text(rawHeader, dasdecSource);
                if (Array.isArray(pages) && pages.length) {
                    const formattedPages = pages.map((page) => {
                        if (Array.isArray(page)) {
                            return page.join('\n').trimEnd();
                        }
                        if (page && typeof page === 'object' && typeof page.flat === 'function') {
                            return page.flat().join('\n').trimEnd();
                        }
                        return String(page || '').trimEnd();
                    });
                    textToCopy = formattedPages.join('\n\n').trim();
                }
            } catch (error) {
                console.error('Failed to format DASDEC text for copying:', error);
                addStatus('Failed to format DASDEC text. Falling back to displayed crawl text.', 'WARN');
            }
        }

        else if (usingHeaderMode && usingEas1cgBackground) {
            const rawHeader = document.getElementById('crawlRawHeader').value;
            if (!rawHeader) {
                alert('Please provide an EAS header before copying EAS-1CG text.');
                return;
            }
            try {
                const screenLines = await formatEas1cg(rawHeader, true);
                if (Array.isArray(screenLines) && screenLines.length) {
                    textToCopy = screenLines.join('\n').trim();
                }
            } catch (error) {
                console.error('Failed to format EAS-1CG text for copying:', error);
                addStatus('Failed to format EAS-1CG text. Falling back to displayed crawl text.', 'WARN');
            }
        }

        else if (usingAtariBackground) {
            const rawHeader = usingHeaderMode
                ? document.getElementById('crawlRawHeader').value
                : document.getElementById('crawlText').value;
            if (usingHeaderMode && !rawHeader) {
                alert('Please provide an EAS header before copying Atari 800XL text.');
                return;
            }
            try {
                const model = await formatAtari(rawHeader, usingHeaderMode, readAlertPickerChoice());
                const screenLines = formatAtariScreenLines(model);
                if (screenLines.length) {
                    textToCopy = screenLines.join('\n').trim();
                }
            } catch (error) {
                console.error('Failed to format Atari 800XL text for copying:', error);
                addStatus('Failed to format Atari 800XL text. Falling back to displayed crawl text.', 'WARN');
            }
        }

        try {
            await navigator.clipboard.writeText(textToCopy);
            if (usingHeaderMode && usingDasdecBackground) {
                addStatus('Formatted DASDEC text copied to clipboard!');
            }

            else if (usingHeaderMode && usingEas1cgBackground) {
                addStatus('Formatted EAS-1CG text copied to clipboard!');
            }

            else if (usingAtariBackground) {
                addStatus('Formatted Atari 800XL text copied to clipboard!');
            }

            else {
                addStatus('Crawl text copied to clipboard!');
            }
        } catch (err) {
            alert('Failed to copy text: ' + err);
            addStatus('Failed to copy text: ' + err, 'ERROR');
        }
    });

    document.getElementById('crawlBackgroundMode').addEventListener('change', (event) => {
        const mode = event.target.value;
        const bgColorInput = document.getElementById('crawlBgColor');
        const crawlBackgroundColorDiv = document.getElementById('crawlBackgroundColorDiv');
        const crawlBackgroundImageDiv = document.getElementById('crawlBackgroundImageDiv');
        const crawlBackgroundVideoDiv = document.getElementById('crawlBackgroundVideoDiv');
        const crawlBackgroundPremadeDiv = document.getElementById('crawlBackgroundPremadeDiv');
        const crawlGetAndSetDiv = document.getElementById('crawlGetAndSetDiv');
        const showGetSetControls = mode === 'image' || mode === 'video';

        if (crawlGetAndSetDiv) {
            crawlGetAndSetDiv.style.display = showGetSetControls ? 'block' : 'none';
        }

        crawlBackgroundImageDiv.style.display = 'none';
        crawlBackgroundColorDiv.style.display = 'none';
        if (crawlBackgroundVideoDiv) {
            crawlBackgroundVideoDiv.style.display = 'none';
        }
        if (crawlBackgroundPremadeDiv) {
            crawlBackgroundPremadeDiv.style.display = 'none';
        }

        if (mode === 'image') {
            bgColorInput.disabled = true;
            crawlBackgroundImageDiv.style.display = 'block';
        }

        else if (mode === 'video') {
            bgColorInput.disabled = false;
            crawlBackgroundColorDiv.style.display = 'block';
            if (crawlBackgroundVideoDiv) {
                crawlBackgroundVideoDiv.style.display = 'block';
            }
        }

        else if (mode === 'solid') {
            bgColorInput.disabled = false;
            crawlBackgroundColorDiv.style.display = 'block';
        }

        else if (mode === 'premade') {
            bgColorInput.disabled = true;
            if (crawlBackgroundPremadeDiv) {
                crawlBackgroundPremadeDiv.style.display = 'block';
            }
            requestPremadeBackgroundSizing();
        }

        else {
            bgColorInput.disabled = true;
        }

        syncCrawlBarVisibility();

        if (mode !== 'premade') {
            clearPremadeInputLocks();
        } else {
            syncPremadeInputLocks();
        }
    });

    function syncCrawlBarVisibility() {
        const mode = document.getElementById('crawlBackgroundMode').value;
        const imageBar = document.getElementById('crawlImageBar');
        const show = (id, visible) => {
            const el = document.getElementById(id);
            if (el) el.style.display = visible ? 'block' : 'none';
        };
        show('crawlBarSettings', mode === 'image' || mode === 'video');
        show('crawlImageBarRow', mode === 'image');
        show('crawlBarFields', mode === 'video' || (mode === 'image' && Boolean(imageBar && imageBar.checked)));
    }

    document.getElementById('crawlImageBar').addEventListener('change', syncCrawlBarVisibility);

    const crawlBackgroundPremadeSelect = document.getElementById('crawlBackgroundPremadeSelect');
    if (crawlBackgroundPremadeSelect) {
        crawlBackgroundPremadeSelect.addEventListener('change', () => {
            syncCustomScreenData();
            const modeSelect = document.getElementById('crawlBackgroundMode');
            if (modeSelect && modeSelect.value === 'premade') {
                requestPremadeBackgroundSizing();
            }
        });
    }

    function selectedCustomScreenId() {
        const select = document.getElementById('crawlBackgroundPremadeSelect');
        const descriptor = select ? parseBackgroundSelectionValue(select.value) : null;
        return descriptor && descriptor.type === SCREEN_TYPE ? descriptor.source : null;
    }

    function refreshCustomScreenOptions() {
        const select = document.getElementById('crawlBackgroundPremadeSelect');
        if (!select) return;
        const current = select.value;
        select.querySelectorAll('optgroup[data-custom-screens]').forEach((group) => group.remove());
        const screens = listScreens();
        if (screens.length) {
            const group = document.createElement('optgroup');
            group.label = 'Custom Screens';
            group.dataset.customScreens = '1';
            screens.forEach((screen) => {
                group.appendChild(new Option(`Custom: ${screen.name}`, `${SCREEN_TYPE}:${screen.id}`));
            });
            select.appendChild(group);
        }
        if (Array.from(select.options).some((option) => option.value === current)) {
            select.value = current;
        }
    }

    function syncCustomScreenData() {
        const input = document.getElementById('crawlCustomScreenData');
        if (!input) return;
        const id = selectedCustomScreenId();
        const screen = id ? getScreen(id) : null;
        input.value = screen ? JSON.stringify(screen) : '';
    }

    function adoptCustomScreenFromSettings(settings) {
        const raw = settings && typeof settings.crawlCustomScreenData === 'string' ? settings.crawlCustomScreenData : '';
        if (!raw) return;
        try {
            if (adoptScreen(JSON.parse(raw))) {
                refreshCustomScreenOptions();
            }
        } catch (err) {
            console.error('The preset carries a custom screen that could not be read:', err);
        }
    }

    function crawlScreenFontChoices() {
        return (window.crawlFontsToLoad || [])
            .filter((font) => font.family !== USER_UPLOAD_FONT_FAMILY)
            .map((font) => ({ value: font.family, label: font.family }))
            .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
    }

    function useCustomScreen(screen) {
        refreshCustomScreenOptions();
        const modeSelect = document.getElementById('crawlBackgroundMode');
        const select = document.getElementById('crawlBackgroundPremadeSelect');
        if (!modeSelect || !select) return;
        if (modeSelect.value !== 'premade') {
            modeSelect.value = 'premade';
            modeSelect.dispatchEvent(new Event('change', { bubbles: true }));
        }
        select.value = `${SCREEN_TYPE}:${screen.id}`;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        crawlAssetCache.backgroundKey = null;
        scheduleCrawlApply(0);
        addStatus(`Using the custom screen "${screen.name}".`);
    }

    const crawlBuilderTemplateSources = new Set(templateChoices().map((choice) => choice.value));

    async function openCrawlScreenBuilder(trigger) {
        await ensureFontsReady();
        let endecModes = [];
        try {
            await resourcesReady;
            endecModes = allEndecModes().filter((mode) => mode.toLowerCase() !== 'json');
        } catch (err) {
            endecModes = [];
        }
        const modeSelect = document.getElementById('crawlBackgroundMode');
        const select = document.getElementById('crawlBackgroundPremadeSelect');
        const descriptor = modeSelect && select && modeSelect.value === 'premade'
            ? parseBackgroundSelectionValue(select.value)
            : null;
        let initialLayout = null;
        let initialTemplate = 'blank';
        if (descriptor && descriptor.type === SCREEN_TYPE) {
            initialLayout = getScreen(descriptor.source);
        } else if (descriptor && crawlBuilderTemplateSources.has(descriptor.source)) {
            initialTemplate = descriptor.source;
        }
        await openScreenBuilder({
            initialLayout,
            initialTemplate: initialLayout ? null : initialTemplate,
            fonts: crawlScreenFontChoices(),
            returnFocus: trigger,
            saveFile,
            getPreviewTokens: buildCustomScreenTokens,
            endecModes,
            crawlBandHeight: () => (Number(document.getElementById('crawlFontSize')?.value) || 24) + 10,
            onSave: (screen) => {
                refreshCustomScreenOptions();
                syncCustomScreenData();
                if (selectedCustomScreenId() === screen.id) {
                    requestPremadeBackgroundSizing();
                    scheduleCrawlApply(0);
                }
            },
            onDelete: () => {
                refreshCustomScreenOptions();
                syncCustomScreenData();
                scheduleCrawlApply(0);
            },
            onUse: (screen) => useCustomScreen(screen)
        });
    }

    refreshCustomScreenOptions();

    const crawlOpenScreenBuilderButton = document.getElementById('crawlOpenScreenBuilder');
    if (crawlOpenScreenBuilderButton) {
        crawlOpenScreenBuilderButton.addEventListener('click', () => {
            openCrawlScreenBuilder(crawlOpenScreenBuilderButton).catch((err) => {
                console.error('The screen builder could not open:', err);
                addStatus(`The screen builder could not open: ${err?.message || err}`, 'ERROR');
            });
        });
    }

    const crawlTopLeftManualToggle = document.getElementById('crawlTopLeftManual');
    if (crawlTopLeftManualToggle) {
        crawlTopLeftManualToggle.addEventListener('change', () => {
            syncPremadeInputLocks();
        });
        syncPremadeInputLocks();
    }

    const crawlGetAndSetButton = document.getElementById('crawlGetAndSetWH');
    if (crawlGetAndSetButton) {
        crawlGetAndSetButton.addEventListener('click', async () => {
            const modeSelect = document.getElementById('crawlBackgroundMode');
            if (!modeSelect) return;
            const mode = modeSelect.value;
            if (mode !== 'image' && mode !== 'video') {
                alert('Select a custom image or video background before syncing dimensions.');
                return;
            }
            const loadedVideo = mode === 'video' && window.crawlGenerator ? window.crawlGenerator.bgVideo : null;
            const media = mode === 'image'
                ? await loadImageFromInput('crawlBackgroundImageFile')
                : loadedVideo;
            if (!media) {
                alert('Please choose a background file first.');
                return;
            }
            const size = mediaDimensions(media);
            const width = Math.round(size.width / 2) * 2;
            const height = Math.round(size.height / 2) * 2;
            if (!width || !height) {
                alert('Unable to determine media dimensions.');
                return;
            }
            updateCrawlControlsFromAsset({ width, height });
        });
    }

    ['crawlWidth', 'crawlHeight'].forEach((id) => {
        const input = document.getElementById(id);
        if (!input) return;
        input.addEventListener('input', () => applyCrawlSizeToGenerator());
        input.addEventListener('change', () => {
            commitCrawlDimensionInputs();
            applyCrawlSizeToGenerator();
        });
    });

    function setCustomFontUploadVisibility(show) {
        document.querySelectorAll('.customFontUpload').forEach((el) => {
            el.style.display = show ? 'block' : 'none';
        });
    }

    function syncCustomFontUploadVisibility() {
        const fontFamilyInput = document.getElementById('crawlFontFamily');
        if (!fontFamilyInput) {
            return;
        }
        setCustomFontUploadVisibility(fontFamilyInput.value === 'User-Upload');
    }

    const CRAWL_SETTING_PREFIXES = ['crawl', 'easyplus', 'vds'];
    const CRAWL_SETTING_EXPLICIT_IDS = new Set(['endecMode']);
    const CRAWL_SETTING_EXCLUDED_IDS = new Set(['crawlUserPreset', 'crawlStylePreset']);
    const LEGACY_CRAWL_SETTING_ID_MAP = {
        crawlText: 'text',
        crawlSpeed: 'speed',
        crawlFontSize: 'fontSize',
        crawlTextColor: 'textColor',
        crawlBgColor: 'bgColor',
        crawlMode: 'crawlMode',
        crawlRawHeader: 'rawHeader',
        crawlUseLocalTZ: 'useLocalTZ',
        crawlUseOverrideTZ: 'useOverrideTZ',
        endecMode: 'endecMode',
        crawlUseVDSMode: 'useVDSMode',
        crawlFontFamily: 'fontFamily',
        crawlFontStyle: 'fontStyle',
        crawlOutlineColor: 'outlineColor',
        crawlOutlineWidth: 'outlineWidth',
        crawlOutlineJoin: 'outlineJoin',
        crawlWidth: 'crawlWidth',
        crawlHeight: 'crawlHeight',
        crawlInset: 'crawlInset',
        crawlRestartDelay: 'crawlRestartDelay',
        crawlBackgroundMode: 'crawlBackgroundMode',
        crawlBackgroundPremadeSelect: 'crawlBackgroundPremade',
        easyplusOriginator: 'easyplusOriginator',
        easyplusEventCode: 'easyplusEventCode',
        crawlTopLeftPixelX: 'crawlTopLeftOffsetX',
        crawlTopLeftPixelY: 'crawlTopLeftOffsetY',
        crawlRepetitions: 'repetitions'
    };
    const pendingSelectValueObservers = new WeakMap();

    function shouldPersistCrawlSetting(element) {
        if (!element || !element.id) {
            return false;
        }
        if (!['INPUT', 'SELECT', 'TEXTAREA'].includes(element.tagName)) {
            return false;
        }
        if (element.type === 'file' || CRAWL_SETTING_EXCLUDED_IDS.has(element.id)) {
            return false;
        }
        if (CRAWL_SETTING_EXPLICIT_IDS.has(element.id)) {
            return true;
        }
        return CRAWL_SETTING_PREFIXES.some((prefix) => element.id.startsWith(prefix));
    }

    function getPersistedCrawlSettingElements() {
        const panel = document.getElementById('crawl-panel');
        if (!panel) {
            return [];
        }
        const nodes = panel.querySelectorAll('input[id], select[id], textarea[id]');
        return Array.from(nodes).filter(shouldPersistCrawlSetting);
    }

    function clearPendingSelectObserver(element) {
        if (!element) {
            return;
        }
        delete element.dataset.pendingValue;
        const observer = pendingSelectValueObservers.get(element);
        if (observer) {
            observer.disconnect();
            pendingSelectValueObservers.delete(element);
        }
    }

    function stashPendingSelectValue(element, value) {
        if (!element) {
            return;
        }
        element.dataset.pendingValue = value;
        if (pendingSelectValueObservers.has(element)) {
            return;
        }
        const observer = new MutationObserver(() => {
            const pendingValue = element.dataset.pendingValue;
            if (!pendingValue) {
                observer.disconnect();
                pendingSelectValueObservers.delete(element);
                return;
            }
            const optionExists = Array.from(element.options || []).some((option) => option.value === pendingValue);
            if (optionExists) {
                element.value = pendingValue;
                delete element.dataset.pendingValue;
                observer.disconnect();
                pendingSelectValueObservers.delete(element);
            }
        });
        observer.observe(element, { childList: true });
        pendingSelectValueObservers.set(element, observer);
    }

    function applyValueToCrawlElement(element, value) {
        if (!element) {
            return;
        }
        if (element.type === 'checkbox') {
            element.checked = Boolean(value);
            return;
        }
        if (value === undefined || value === null) {
            return;
        }
        if (element.tagName === 'SELECT') {
            const normalizedValue = String(value);
            const options = Array.from(element.options || []);
            if (!options.length || !options.some((option) => option.value === normalizedValue)) {
                stashPendingSelectValue(element, normalizedValue);
                return;
            }
            element.value = normalizedValue;
            clearPendingSelectObserver(element);
            return;
        }
        element.value = value;
    }

    function migrateLegacyCrawlSettings(settings) {
        if (!settings || typeof settings !== 'object') {
            return {};
        }
        const normalized = { ...settings };
        Object.entries(LEGACY_CRAWL_SETTING_ID_MAP).forEach(([domId, legacyKey]) => {
            if (Object.prototype.hasOwnProperty.call(normalized, domId)) {
                return;
            }
            if (Object.prototype.hasOwnProperty.call(normalized, legacyKey)) {
                normalized[domId] = normalized[legacyKey];
            }
        });
        if (typeof normalized.crawlFontFamily === 'string') {
            normalized.crawlFontFamily = currentFontFamily(normalized.crawlFontFamily);
        }
        if (!Object.prototype.hasOwnProperty.call(normalized, 'crawlBarColor')
            && typeof normalized.crawlBgColor === 'string' && normalized.crawlBgColor) {
            normalized.crawlBarColor = normalized.crawlBgColor;
        }
        if (!Object.prototype.hasOwnProperty.call(normalized, 'crawlTopLeftManual')) {
            const mode = normalizeCrawlBackgroundMode(normalized.crawlBackgroundMode);
            const wasPositioned = (value) => {
                const parsed = Number(value);
                return Number.isFinite(parsed) && parsed !== 0;
            };
            normalized.crawlTopLeftManual = mode === 'image' || (mode !== 'premade' && (
                wasPositioned(normalized.crawlTopLeftPixelX) ||
                wasPositioned(normalized.crawlTopLeftPixelY)
            ));
        }
        return normalized;
    }

    const savedSettings = localStorage.getItem(localStorageKey);

    const applySettingsToControls = (settings, { showStatus = true } = {}) => {
        adoptCustomScreenFromSettings(settings);
        const migrated = migrateLegacyCrawlSettings(settings);
        const elements = getPersistedCrawlSettingElements();
        elements.forEach((element) => {
            const id = element.id;
            if (!(id in migrated)) {
                return;
            }
            applyValueToCrawlElement(element, migrated[id]);
        });
        const backgroundModeInput = document.getElementById('crawlBackgroundMode');
        if (backgroundModeInput && migrated.crawlBackgroundMode !== undefined) {
            backgroundModeInput.value = normalizeCrawlBackgroundMode(migrated.crawlBackgroundMode);
        }

        const fontFamilyInput = document.getElementById('crawlFontFamily');
        if (fontFamilyInput && migrated.crawlFontFamily) {
            ensureFontsReady().then(() => {
                const savedFontFamily = String(migrated.crawlFontFamily);
                const optionExists = Array.from(fontFamilyInput.options || []).some((option) => option.value === savedFontFamily);
                const uploadedFile = document.getElementById('crawlCustomFontFile')?.files?.[0];
                const savedUpload = savedFontFamily === 'User-Upload';
                const useUserUpload = savedUpload ? Boolean(uploadedFile) : !optionExists;
                let restoredFontFamily = savedFontFamily;
                if (useUserUpload) {
                    restoredFontFamily = 'User-Upload';
                } else if (savedUpload) {
                    restoredFontFamily = 'Arial';
                }
                applyValueToCrawlElement(fontFamilyInput, restoredFontFamily);
                setCustomFontUploadVisibility(useUserUpload);
                scheduleCrawlApply(0);
            });
        }

        const refreshSavedCrawlControls = () => {
            const crawlUseLocalTZ = document.getElementById('crawlUseLocalTZ');
            const crawlUseOverrideTZ = document.getElementById('crawlUseOverrideTZ');
            const crawlBackgroundMode = document.getElementById('crawlBackgroundMode');
            const crawlTextSource = document.getElementById('crawlMode');
            if (!crawlUseLocalTZ || !crawlUseOverrideTZ || !crawlBackgroundMode || !crawlTextSource) {
                return;
            }

            ['change'].forEach((eventName) => {
                [crawlUseLocalTZ, crawlUseOverrideTZ, crawlBackgroundMode, crawlTextSource].forEach((element) => {
                    element.dispatchEvent(new Event(eventName, { bubbles: true }));
                });
            });
        };

        const ensurePremadeSizing = () => {
            const modeSelect = document.getElementById('crawlBackgroundMode');
            if (modeSelect && modeSelect.value === 'premade') {
                requestPremadeBackgroundSizing();
            }
        };

        const runSavedControlRefresh = () => {
            refreshSavedCrawlControls();
            ensurePremadeSizing();
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', runSavedControlRefresh, { once: true });
        } else {
            runSavedControlRefresh();
        }

        if (showStatus) {
            addStatus('Loaded saved crawl settings!');
        }
    };

    if (savedSettings) {
        applySettingsToControls(JSON.parse(savedSettings));
    }

    const _crawlPreviewCanvas = document.getElementById('crawlPreview');
    const _crawlPreviewCtx = _crawlPreviewCanvas ? _crawlPreviewCanvas.getContext('2d') : null;
    let _crawlPreviewScheduled = false;

    async function updateCrawlPreview() {
        if (!_crawlPreviewCtx) return;

        const canvas = _crawlPreviewCanvas;
        const ctx = _crawlPreviewCtx;

        const text = 'Preview';
        const fontSize = Math.max(1, Number(document.getElementById('crawlFontSize').value) || 24);
        const textColor = document.getElementById('crawlTextColor').value || '#FFFFFF';
        const bgColor = document.getElementById('crawlBgColor').value || '#000000';
        const bgMode = document.getElementById('crawlBackgroundMode').value;
        const fontFamilyRaw = document.getElementById('crawlFontFamily')
            ? document.getElementById('crawlFontFamily').value : 'Arial';
        const fontStyle = document.getElementById('crawlFontStyle')
            ? document.getElementById('crawlFontStyle').value : 'normal';
        const outlineColor = document.getElementById('crawlOutlineColor').value || '';
        const outlineWidth = Number(document.getElementById('crawlOutlineWidth').value) || 0;
        const outlineJoin = document.getElementById('crawlOutlineJoin').value || 'round';
        const kerning = Number(document.getElementById('crawlKerning').value) || 0;
        const textWidthEl = document.getElementById('crawlTextWidth');
        const textScaleX = normalizeTextScale(textWidthEl ? textWidthEl.value : DEFAULT_TEXT_WIDTH_PERCENT);

        let fontFamily = fontFamilyRaw;
        if (fontFamilyRaw === USER_UPLOAD_FONT_FAMILY) {
            try {
                fontFamily = await resolveCrawlFontFamily(fontFamilyRaw);
            } catch (_) {
                fontFamily = 'Arial';
            }
        }

        await document.fonts.load(`${fontStyle} ${fontSize}px "${fontFamily}"`);

        if (bgMode === 'transparent') {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        } else {
            ctx.fillStyle = bgColor;
            ctx.fillRect(0, 0, canvas.width, canvas.height);
        }

        ctx.font = `${fontStyle} ${fontSize}px "${fontFamily}"`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.fillStyle = textColor;
        ctx.lineJoin = outlineJoin;

        const kerningPx = (kerning / 100) * fontSize;
        ctx.letterSpacing = `${kerningPx}px`;

        const renderText = createTextRenderer(ctx, outlineColor, outlineWidth, textScaleX);
        const lines = (text || '').split('\n');
        const lineHeight = fontSize + 10;
        const totalTextHeight = lines.length * lineHeight;
        const startY = (canvas.height - totalTextHeight) / 2 + lineHeight / 2;

        lines.forEach((line, index) => {
            const y = startY + index * lineHeight;
            renderText(line, canvas.width / 2, y);
        });

        ctx.letterSpacing = '0px';
    }

    function scheduleCrawlPreview() {
        if (_crawlPreviewScheduled) return;
        _crawlPreviewScheduled = true;
        requestAnimationFrame(() => {
            _crawlPreviewScheduled = false;
            updateCrawlPreview();
        });
    }

    const _previewInputIds = [
        'crawlText', 'crawlTextColor', 'crawlFontSize', 'crawlFontFamily',
        'crawlFontStyle', 'crawlOutlineColor', 'crawlOutlineWidth',
        'crawlOutlineJoin', 'crawlBgColor', 'crawlBackgroundMode',
        'crawlKerning', 'crawlTextWidth', 'crawlCustomFontFile'
    ];

    _previewInputIds.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('input', scheduleCrawlPreview);
        el.addEventListener('change', scheduleCrawlPreview);
    });

    ensureFontsReady().then(scheduleCrawlPreview);

    function parseEASHeaderAndUpdateEasyPlusSettings(rawHeader) {
        const regex = window.EASREGEX;
        const match = regex.exec(rawHeader.trim());

        if (!match) {
            return;
        }

        const originatorCode = match[1];
        const eventCode = match[2];

        const originatorInput = document.getElementById('easyplusOriginator');
        const eventCodeInput = document.getElementById('easyplusEventCode');

        if (originatorInput) {
            originatorInput.value = originatorCode;
        }

        if (eventCodeInput) {
            eventCodeInput.value = eventCode;
        }
    }

    const initializeRawHeaderInput = () => {
        const headerInput = document.getElementById('crawlRawHeader');
        if (!headerInput) {
            return false;
        }

        const parseHeader = () => {
            parseEASHeaderAndUpdateEasyPlusSettings(headerInput.value);
        };

        headerInput.addEventListener('blur', parseHeader);

        const originatorSelect = document.getElementById('easyplusOriginator');
        const eventSelect = document.getElementById('easyplusEventCode');

        const attemptInitialParse = () => {
            if (!originatorSelect || !eventSelect) {
                return false;
            }
            if (!originatorSelect.options.length || !eventSelect.options.length) {
                return false;
            }
            parseHeader();
            return true;
        };

        if (!attemptInitialParse()) {
            const targets = [originatorSelect, eventSelect].filter(Boolean);
            if (targets.length) {
                const observer = new MutationObserver(() => {
                    if (attemptInitialParse()) {
                        observer.disconnect();
                    }
                });
                targets.forEach((target) => observer.observe(target, { childList: true }));
            }
        }

        return true;
    };

    function getCurrentSettings() {
        syncCustomScreenData();
        const collected = {};
        getPersistedCrawlSettingElements().forEach((element) => {
            if (!element.id) {
                return;
            }
            if (element.type === 'checkbox') {
                collected[element.id] = element.checked;
            } else {
                collected[element.id] = element.value;
            }
        });
        return collected;
    }

    if (!initializeRawHeaderInput() && document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initializeRawHeaderInput, { once: true });
    }

    const crawlFontFamilyInput = document.getElementById('crawlFontFamily');
    if (crawlFontFamilyInput) {
        crawlFontFamilyInput.addEventListener('change', syncCustomFontUploadVisibility);
        ensureFontsReady().then(syncCustomFontUploadVisibility);
    }

    const endecModeSelect = document.getElementById('endecMode');
    if (endecModeSelect) {
        function populateEndecModes() {
            const currentValue = endecModeSelect.value;
            const modes = allEndecModes().filter((mode) => mode.toLowerCase() !== 'json');
            endecModeSelect.length = 0;
            endecModeSelect.add(new Option('None (Default)', ''));
            for (let i = 0; i < modes.length; i++) {
                const mode = modes[i];
                endecModeSelect.add(new Option(mode, mode));
            }
            endecModeSelect.value = modes.includes(currentValue) ? currentValue : '';
        }
        resourcesReady.then(populateEndecModes).catch(() => populateEndecModes());
    }

    const premadeSelectForPsc902 = document.getElementById('crawlBackgroundPremadeSelect');
    if (!premadeSelectForPsc902.querySelector('option[value="trilithic:psc_902"]')) {
        premadeSelectForPsc902.add(new Option('Trilithic PSC-902 (Texscan-MSI)', 'trilithic:psc_902'));
    }
    if (!premadeSelectForPsc902.querySelector(`option[value="${EASYPLUS_GREEN_PREMADE}"]`)) {
        const grayOption = premadeSelectForPsc902.querySelector('option[value="easyplus:easyplus_gray"]');
        premadeSelectForPsc902.add(new Option(EASYPLUS_GREEN_LABEL, EASYPLUS_GREEN_PREMADE), grayOption ? grayOption.nextSibling : null);
    }
    Object.entries(EASYCAP_PREMADE_VALUES).forEach(([source, value]) => {
        if (!premadeSelectForPsc902.querySelector(`option[value="${value}"]`)) {
            premadeSelectForPsc902.add(new Option(EASYCAP_LABELS[source], value));
        }
    });

    document.getElementById('crawlBackgroundPremadeSelect').addEventListener('change', (event) => {
        syncEasyplusSettingsVisibility(event.target.value);
        if (event.isTrusted && event.target.value === `trilithic:${PSC_902_SOURCE}`) {
            applyCrawlStylePreset(PSC_902_SOURCE);
        }
        if (event.isTrusted && event.target.value === EASYPLUS_GREEN_PREMADE) {
            applyCrawlStylePreset(EASYPLUS_GREEN_SOURCE);
        }
    });

    document.getElementById('easyplusEventCode').addEventListener('change', syncSpanishEventPlaceholder);

    document.getElementById('crawlBackgroundPremadeSelect').dispatchEvent(new Event('change', { bubbles: true }));

    document.getElementById('saveUserPreset').addEventListener('click', () => {
        const presetData = getCurrentSettings();
        const presetNumber = document.getElementById('crawlUserPreset').value;
        if (presetNumber !== null) {
            localStorage.setItem(`crawlPreset_${presetNumber}`, JSON.stringify(presetData));
            alert(`Preset #${presetNumber} saved!`);
        }
    });

    document.getElementById('loadUserPreset').addEventListener('click', () => {
        const presetNumber = document.getElementById('crawlUserPreset').value;
        const presetData = localStorage.getItem(`crawlPreset_${presetNumber}`);
        if (presetData) {
            const settings = JSON.parse(presetData);
            applySettingsToControls(settings, { showStatus: false });
            scheduleCrawlApply(0);
            alert(`Preset #${presetNumber} loaded!`);
        } else {
            alert(`No preset found for #${presetNumber}.`);
        }
    });

    const CRAWL_STYLE_PRESET_GROUPS = Object.freeze([
        {
            label: 'Alert screens',
            presets: [
                {
                    id: 'easyplus',
                    label: 'EASyPLUS',
                    settings: {
                        crawlBackgroundMode: 'premade',
                        crawlBackgroundPremadeSelect: 'easyplus:easyplus',
                        crawlWidth: '1920',
                        crawlHeight: '1080',
                        crawlFontFamily: 'VCREAS_4.5',
                        crawlFontSize: '84',
                        crawlFontStyle: 'normal',
                        crawlTextColor: '#ABABAB',
                        crawlOutlineWidth: '0',
                        crawlUseVDSMode: false
                    }
                },
                {
                    id: EASYPLUS_GREEN_SOURCE,
                    label: EASYPLUS_GREEN_LABEL,
                    settings: {
                        crawlBackgroundMode: 'premade',
                        crawlBackgroundPremadeSelect: EASYPLUS_GREEN_PREMADE,
                        crawlWidth: String(EASYPLUS_GREEN_DIMENSIONS.width),
                        crawlHeight: String(EASYPLUS_GREEN_DIMENSIONS.height),
                        crawlFontFamily: EASYPLUS_GREEN_FONT_FAMILY,
                        crawlFontSize: String(EASYPLUS_GREEN_LAYOUT.crawlFontSize),
                        crawlFontStyle: 'normal',
                        crawlTextColor: EASYPLUS_GREEN_COLORS.text,
                        crawlOutlineColor: EASYPLUS_GREEN_COLORS.border,
                        crawlOutlineWidth: '4',
                        crawlOutlineJoin: 'miter',
                        crawlKerning: '0',
                        crawlTextWidth: String(EASYPLUS_GREEN_LAYOUT.crawlTextWidth),
                        crawlSpeed: '1',
                        crawlUseVDSMode: false
                    }
                },
                {
                    id: 'easyplus_gray',
                    label: 'EASyPLUS Gray',
                    settings: {
                        crawlBackgroundMode: 'premade',
                        crawlBackgroundPremadeSelect: 'easyplus:easyplus_gray',
                        crawlWidth: '1920',
                        crawlHeight: '1080',
                        crawlFontFamily: 'VCREAS_4.5',
                        crawlFontSize: '84',
                        crawlFontStyle: 'normal',
                        crawlTextColor: '#FFFFFF',
                        crawlOutlineColor: '#000000',
                        crawlOutlineWidth: '5',
                        crawlOutlineJoin: 'miter',
                        crawlUseVDSMode: false
                    }
                },
                { id: 'dasdec', label: 'DASDEC', settings: { crawlBackgroundMode: 'premade', crawlBackgroundPremadeSelect: 'dasdec:dasdec', endecMode: 'DAS2PLUS' } },
                { id: 'dasdec_black', label: 'DASDEC (black)', settings: { crawlBackgroundMode: 'premade', crawlBackgroundPremadeSelect: 'dasdec:dasdec_black', endecMode: 'DAS2PLUS' } },
                { id: 'dasdec_blue', label: 'DASDEC (blue)', settings: { crawlBackgroundMode: 'premade', crawlBackgroundPremadeSelect: 'dasdec:dasdec_blue', endecMode: 'DAS2PLUS' } },
                { id: 'eas_1cg', label: 'Gorman Redlich EAS-1CG', settings: { crawlBackgroundMode: 'premade', crawlBackgroundPremadeSelect: 'gorman:eas_1cg', endecMode: 'GORMAN' } },
                { id: 'atari_800xl', label: 'Atari 800XL Override Screen', settings: { crawlBackgroundMode: 'premade', crawlBackgroundPremadeSelect: 'atari:atari_800xl' } },
                { id: 'easycap', label: EASYCAP_LABELS.easycap, settings: { crawlBackgroundMode: 'premade', crawlBackgroundPremadeSelect: EASYCAP_PREMADE_VALUES.easycap } },
                { id: 'easycap_sdi', label: EASYCAP_LABELS.easycap_sdi, settings: { crawlBackgroundMode: 'premade', crawlBackgroundPremadeSelect: EASYCAP_PREMADE_VALUES.easycap_sdi } },
                {
                    id: PSC_902_SOURCE,
                    label: 'Trilithic PSC-902 (Texscan-MSI)',
                    settings: {
                        crawlBackgroundMode: 'premade',
                        crawlBackgroundPremadeSelect: 'trilithic:psc_902',
                        endecMode: 'GORMAN',
                        crawlFontFamily: PSC_902_FONT_FAMILY,
                        crawlFontSize: String(PSC_902_CRAWL_FONT_SIZE),
                        crawlFontStyle: 'normal',
                        crawlTextColor: PSC_902_TEXT_COLOR,
                        crawlOutlineWidth: '0',
                        crawlKerning: '0',
                        crawlTextWidth: '100',
                        crawlUseVDSMode: false
                    }
                }
            ]
        },
        {
            label: 'Scroll only (over your video)',
            presets: [
                {
                    id: 'easyplus_scroll',
                    label: 'EASyPLUS Scroll Only',
                    settings: {
                        crawlBackgroundMode: 'video',
                        crawlVideoBarPosition: 'safe_top',
                        crawlVideoBarHeight: '0',
                        crawlBarColor: '#000000',
                        crawlVideoBarOpacity: '100',
                        crawlImageBar: true,
                        crawlFontFamily: EASYPLUS_GREEN_FONT_FAMILY,
                        crawlFontStyle: 'normal',
                        crawlTextColor: EASYPLUS_GREEN_COLORS.text,
                        crawlOutlineWidth: '0',
                        crawlKerning: '0',
                        crawlTextWidth: '100',
                        crawlUseVDSMode: false
                    }
                }
            ]
        },
        {
            label: 'Crawl fonts by system',
            presets: [
                { id: 'vds', label: 'VDS (VDSwiss, VDS mode on)', settings: { crawlFontFamily: 'VDSwiss V1.2', crawlFontStyle: 'normal', crawlUseVDSMode: true } },
                { id: 'verizon', label: 'Verizon (Akzidenz)', settings: { crawlFontFamily: 'Akzidenz', crawlFontStyle: 'normal', crawlUseVDSMode: false } },
                { id: 'texscan', label: 'Texscan', settings: { crawlFontFamily: 'Texscan', crawlFontStyle: 'normal', crawlUseVDSMode: false } },
                { id: 'xbob4', label: 'XBOB-4 (8x13 bitmap)', settings: { crawlFontFamily: 'XBOB-4 8x13', crawlFontStyle: 'normal', crawlUseVDSMode: false } },
                { id: 'ross_mc1', label: 'Ross MC1 (PJF CharGen)', settings: { crawlFontFamily: 'PJF CharGen', crawlFontStyle: 'normal', crawlUseVDSMode: false } },
                { id: 'bevelled', label: 'Bevelled (Arial Bold)', settings: { crawlFontFamily: 'Arial Bold', crawlFontStyle: 'normal', crawlUseVDSMode: false } }
            ]
        }
    ]);

    function findCrawlStylePreset(id) {
        for (const group of CRAWL_STYLE_PRESET_GROUPS) {
            const preset = group.presets.find((entry) => entry.id === id);
            if (preset) {
                return preset;
            }
        }
        return null;
    }

    function applyCrawlStylePreset(id) {
        const preset = findCrawlStylePreset(id);
        if (!preset) {
            return false;
        }
        applySettingsToControls({ ...getCurrentSettings(), ...preset.settings }, { showStatus: false });
        if (preset.settings.crawlBackgroundPremadeSelect) {
            syncEasyplusSettingsVisibility(preset.settings.crawlBackgroundPremadeSelect);
        }
        scheduleCrawlApply(0);
        addStatus(`Applied the built-in "${preset.label}" style. Settings it does not cover kept their values.`);
        return true;
    }

    const crawlStylePresetSelect = document.getElementById('crawlStylePreset');
    const applyCrawlStylePresetButton = document.getElementById('applyCrawlStylePreset');
    if (crawlStylePresetSelect && applyCrawlStylePresetButton) {
        CRAWL_STYLE_PRESET_GROUPS.forEach((group) => {
            const optgroup = document.createElement('optgroup');
            optgroup.label = group.label;
            group.presets.forEach((preset) => optgroup.appendChild(new Option(preset.label, preset.id)));
            crawlStylePresetSelect.appendChild(optgroup);
        });
        applyCrawlStylePresetButton.addEventListener('click', () => {
            if (!applyCrawlStylePreset(crawlStylePresetSelect.value)) {
                addStatus('Choose a built-in style first.', 'WARN');
                crawlStylePresetSelect.focus();
            }
        });
    }

    const CRAWL_PRESET_FILE_TYPE = 'eas-tools-crawl-preset';

    function extractPresetSettings(parsed) {
        if (!parsed || typeof parsed !== 'object') {
            return null;
        }
        if (parsed.settings && typeof parsed.settings === 'object') {
            return parsed.settings;
        }
        return parsed;
    }

    const exportUserPresetButton = document.getElementById('exportUserPreset');
    if (exportUserPresetButton) {
        exportUserPresetButton.addEventListener('click', async () => {
            const presetNumber = document.getElementById('crawlUserPreset').value;
            const payload = JSON.stringify({
                type: CRAWL_PRESET_FILE_TYPE,
                version: 1,
                preset: presetNumber,
                settings: getCurrentSettings()
            }, null, 2);
            try {
                await saveFile(`eas-crawl-preset-${presetNumber}.json`, payload, 'application/json');
                addStatus(`Exported Preset #${presetNumber} to file.`);
            } catch (err) {
                console.error('[crawl] preset export failed:', err);
                alert('Could not export the preset to a file. Please try again.');
            }
        });
    }

    const importUserPresetButton = document.getElementById('importUserPreset');
    const importUserPresetInput = document.getElementById('importUserPresetFile');
    if (importUserPresetButton && importUserPresetInput) {
        importUserPresetButton.addEventListener('click', () => {
            importUserPresetInput.value = '';
            importUserPresetInput.click();
        });
        importUserPresetInput.addEventListener('change', () => {
            const file = importUserPresetInput.files && importUserPresetInput.files[0];
            if (!file) {
                return;
            }
            const reader = new FileReader();
            reader.onload = () => {
                let settings = null;
                try {
                    settings = extractPresetSettings(JSON.parse(reader.result));
                } catch (err) {
                    settings = null;
                }
                if (!settings) {
                    alert('That file is not a valid EAS Tools crawl preset.');
                    return;
                }
                applySettingsToControls(settings, { showStatus: false });
                scheduleCrawlApply(0);
                alert('Preset imported!');
            };
            reader.onerror = () => {
                alert('Could not read that file. Please try again.');
            };
            reader.readAsText(file);
        });
    }

    document.getElementById('crawlMode').addEventListener('change', async (event) => {
        if (event.target.value == 'custom' && !window.crawlEditor) {
            await initCrawlEditor();
            attachCrawlEditorListener();
        }
    });

    async function receiveHandoff(payload) {
        const modeInput = document.getElementById('crawlMode');
        if (!modeInput) return;
        if (payload.header) {
            const headerInput = document.getElementById('crawlRawHeader');
            if (!headerInput) return;
            modeInput.value = 'header';
            modeInput.dispatchEvent(new Event('change'));
            headerInput.value = String(payload.header).trim();
            headerInput.dispatchEvent(new Event('input'));
            parseEASHeaderAndUpdateEasyPlusSettings(headerInput.value);
            addStatus('Loaded a header from another tool.');
        } else if (typeof payload.text === 'string') {
            modeInput.value = 'custom';
            modeInput.dispatchEvent(new Event('change'));
            if (!window.crawlEditor) {
                await initCrawlEditor();
                attachCrawlEditorListener();
            }
            window.crawlEditor.setValue(payload.text);
            addStatus('Loaded crawl text from another tool.');
        }
        await flushCrawlApply();
    }

    bootstrapCrawl().then(() => receive('crawl', receiveHandoff));

    const crawlSendMenu = createSendMenu({
        label: 'Send to…',
        title: 'Open the crawl text or header in another tool',
        items: [
            {
                tool: 'encoder',
                label: 'SAME Encoder (crawl text as TTS)',
                what: 'Crawl text',
                unavailable: () => (window.crawlGenerator && window.crawlGenerator.getCrawlText()) ? '' : 'the crawl has no text yet',
                payload: () => ({ text: window.crawlGenerator.getCrawlText() }),
            },
            {
                tool: 'splicer',
                label: 'Audio Splicer (crawl text as TTS)',
                what: 'Crawl text',
                unavailable: () => (window.crawlGenerator && window.crawlGenerator.getCrawlText()) ? '' : 'the crawl has no text yet',
                payload: () => ({ text: window.crawlGenerator.getCrawlText() }),
            },
            {
                tool: 'encoder',
                label: 'SAME Encoder (header)',
                what: 'Header',
                unavailable: () => {
                    const mode = document.getElementById('crawlMode');
                    const header = document.getElementById('crawlRawHeader');
                    if (!mode || mode.value !== 'header') return 'only in EAS header mode';
                    return header && header.value.trim() ? '' : 'enter a header first';
                },
                payload: () => ({ header: document.getElementById('crawlRawHeader').value.trim() }),
            },
        ],
    });
    document.getElementById('copyCrawlText').insertAdjacentElement('afterend', crawlSendMenu.element);

    if (window.EASBridge) {
        const PREMADE_STATIC_SOURCES = new Set(['dasdec', 'dasdec_black', 'dasdec_blue', 'eas_1cg']);
        function sendEndecModesToNative() {
            const modes = allEndecModes().filter((mode) => mode.toLowerCase() !== 'json');
            const modeList = [{ value: '', label: 'None (Default)' }];
            modes.forEach(m => modeList.push({ value: m, label: m }));
            window.EASBridge.send('crawl:endecModes', { modes: modeList });
        }
        function sendCrawlFontsToNative() {
            const list = window.crawlFontsToLoad || [];
            const fonts = list
                .filter((f) => f.family !== 'User-Upload')
                .map((f) => ({ value: f.family, label: `${f.family} (${f.description})`, file: f.file }));
            window.EASBridge.send('crawl:fontsData', { fonts: fonts, renamed: renamedFontFamilies() });
        }
        function sendPremadeListToNative() {
            const sel = document.getElementById('crawlBackgroundPremadeSelect');
            if (!sel) return;
            const options = Array.from(sel.options).map((o) => ({ value: o.value, label: o.textContent }));
            window.EASBridge.send('crawl:premadeList', { options: options });
        }
        function sendStylePresetsToNative() {
            const groups = CRAWL_STYLE_PRESET_GROUPS.map((group) => ({
                label: group.label,
                presets: group.presets.map((preset) => ({ id: preset.id, label: preset.label, settings: preset.settings }))
            }));
            window.EASBridge.send('crawl:stylePresets', { groups: groups });
        }
        async function loadNativeCrawlFile(inputId, params) {
            window.__nativeCrawlFiles = window.__nativeCrawlFiles || {};
            const token = String(params.token || params.path);
            const current = window.__nativeCrawlFiles[inputId];
            if (current && current.__nativeToken === token) return current;
            const path = String(params.path);
            const fileUrl = path.startsWith('file://') ? path : 'file://' + path;
            const url = window.Capacitor && typeof window.Capacitor.convertFileSrc === 'function' ? window.Capacitor.convertFileSrc(fileUrl) : fileUrl;
            const response = await fetch(url);
            if (!responseOk(response)) throw new Error('Could not read the background video (HTTP ' + response.status + ').');
            const blob = await response.blob();
            const file = new File([blob], params.name || 'background-video.mp4', { type: params.type || blob.type || 'video/mp4', lastModified: Date.now() });
            file.__nativeToken = token;
            window.__nativeCrawlFiles[inputId] = file;
            return file;
        }
        function setOverrideSender(params) {
            const input = document.getElementById('crawlOverrideSender');
            if (input && typeof params?.overrideSender === 'string') input.value = params.overrideSender;
            const localTz = document.getElementById('crawlUseLocalTZ');
            const overrideTz = document.getElementById('crawlUseOverrideTZ');
            if (overrideTz && typeof params?.overrideTZ === 'string') {
                overrideTz.value = Array.from(overrideTz.options).some((opt) => opt.value === params.overrideTZ) ? params.overrideTZ : '';
            }
            if (localTz && typeof params?.useLocalTZ === 'boolean') localTz.checked = params.useLocalTZ && !(overrideTz && overrideTz.value);
        }

        function sendTimezonesToNative() {
            const select = document.getElementById('crawlUseOverrideTZ');
            window.EASBridge.send('crawl:timezonesData', {
                options: select ? Array.from(select.options, (opt) => ({ value: opt.value, label: opt.textContent })) : [],
            });
        }
        sendTimezonesToNative();
        resourcesReady.then(sendEndecModesToNative).catch(() => sendEndecModesToNative());
        sendCrawlFontsToNative();
        sendPremadeListToNative();
        sendStylePresetsToNative();

        window.EASBridge.on('crawl:importScreen', (params) => {
            try {
                const screen = saveScreen(parseScreenJson(String(params?.json || '')));
                refreshCustomScreenOptions();
                syncCustomScreenData();
                sendPremadeListToNative();
                window.EASBridge.send('crawl:screenImported', { ok: true, value: `${SCREEN_TYPE}:${screen.id}`, name: screen.name || '' });
            } catch (err) {
                window.EASBridge.send('crawl:screenImported', { ok: false, error: (err && err.message) || String(err) });
            }
        });

        window.EASBridge.on('crawl:requestScreenBuilderData', () => {
            window.EASBridge.send('crawl:screenBuilderData', {
                tokens: SCREEN_TOKENS.map((token) => ({ name: token.name, description: token.description })),
                templates: templateChoices(),
                fonts: crawlScreenFontChoices(),
                maxPages: MAX_SCREEN_PAGES,
                everyPage: EVERY_PAGE
            });
        });

        window.EASBridge.on('crawl:screenTemplate', async (params) => {
            const requestId = params?.requestId ?? 0;
            try {
                const layout = await createScreenTemplate(String(params?.kind || 'blank'));
                window.EASBridge.send('crawl:screenLayout', { requestId, layout });
            } catch (err) {
                window.EASBridge.send('crawl:screenLayout', { requestId, layout: null, error: (err && err.message) || String(err) });
            }
        });

        window.EASBridge.on('crawl:normalizeScreen', (params) => {
            const requestId = params?.requestId ?? 0;
            try {
                window.EASBridge.send('crawl:screenLayout', { requestId, layout: parseScreenJson(String(params?.json || '')) });
            } catch (err) {
                window.EASBridge.send('crawl:screenLayout', { requestId, layout: null, error: (err && err.message) || String(err) });
            }
        });

        window.EASBridge.on('crawl:getScreen', (params) => {
            const requestId = params?.requestId ?? 0;
            const descriptor = parseBackgroundSelectionValue(String(params?.value || ''));
            const screen = descriptor && descriptor.type === SCREEN_TYPE ? getScreen(descriptor.source) : null;
            window.EASBridge.send('crawl:screenLayout', { requestId, layout: screen, error: screen ? '' : 'That screen is not saved on this device.' });
        });

        window.EASBridge.on('crawl:renderScreenPreview', async (params) => {
            const requestId = params?.requestId ?? 0;
            try {
                const setVal = (id, val) => { const node = document.getElementById(id); if (node && val != null) node.value = val; };
                setVal('crawlMode', params?.crawlMode || 'custom');
                setVal('crawlRawHeader', params?.header != null ? params.header : '');
                setVal('crawlText', params?.text != null ? params.text : '');
                setVal('endecMode', params?.endecMode != null ? params.endecMode : '');
                setVal('easyplusOriginator', params?.easyplusOriginator);
                setVal('easyplusEventCode', params?.easyplusEventCode);
                setOverrideSender(params);
                const screen = normalizeScreen(params?.layout);
                alertPickersSuppressed = params?.alertPickers !== true;
                let tokens;
                try {
                    tokens = await buildCustomScreenTokens(screen);
                } finally {
                    alertPickersSuppressed = false;
                }
                const canvas = await renderScreenCanvas(screen, tokens, {
                    page: params?.page || 0,
                    chunk: params?.chunk || 0,
                    showTokens: params?.showTokens === true,
                    hideFlashing: params?.hideFlashing === true
                });
                window.EASBridge.send('crawl:screenPreview', {
                    requestId,
                    image: canvas.toDataURL('image/png'),
                    width: screen.width,
                    height: screen.height,
                    bounds: screenElementBounds(screen, tokens, {
                        page: params?.page || 0,
                        chunk: params?.chunk || 0,
                        showTokens: params?.showTokens === true
                    })
                });
            } catch (err) {
                window.EASBridge.send('crawl:screenPreview', { requestId, image: '', error: (err && err.message) || String(err) });
            }
        });

        window.EASBridge.on('crawl:saveScreen', (params) => {
            try {
                const screen = saveScreen(normalizeScreen(params?.layout));
                refreshCustomScreenOptions();
                syncCustomScreenData();
                sendPremadeListToNative();
                window.EASBridge.send('crawl:screenSaved', { ok: true, value: `${SCREEN_TYPE}:${screen.id}`, id: screen.id, name: screen.name, use: params?.use === true });
            } catch (err) {
                window.EASBridge.send('crawl:screenSaved', { ok: false, error: (err && err.message) || String(err) });
            }
        });

        window.EASBridge.on('crawl:deleteScreen', (params) => {
            const value = String(params?.value || '');
            const descriptor = parseBackgroundSelectionValue(value);
            if (descriptor && descriptor.type === SCREEN_TYPE) {
                deleteScreen(descriptor.source);
                refreshCustomScreenOptions();
                syncCustomScreenData();
            }
            sendPremadeListToNative();
        });

        window.EASBridge.on('crawl:convertHeader', async (params) => {
            const rawHeader = params?.header;
            if (!rawHeader) return;
            try {
                setOverrideSender(params);
                const endecMode = params?.endecMode || null;
                const useLocalTZ = document.getElementById('crawlUseLocalTZ')?.checked === true;
                const overrideTZ = document.getElementById('crawlUseOverrideTZ')?.value || '';
                const text = selectedEasycapSource(params?.premade)
                    ? await easycapHeaderText(rawHeader)
                    : await header_to_readable(rawHeader, useLocalTZ, overrideTZ, endecMode, crawlSenderOverride());
                window.EASBridge.send('crawl:headerConverted', { text: text || '' });

                try {
                    const dasdecPages = await formatDasdecEAS2Text(rawHeader);
                    if (dasdecPages && dasdecPages.length) {
                        const flatText = dasdecPages.map(page => page.join('\n')).join('\n');
                        window.EASBridge.send('crawl:dasdecFormatted', { text: flatText });
                    }
                } catch (e) { /* DASDEC formatting optional */ }
            } catch (err) {
                console.error('[EASBridge] crawl:convertHeader error:', err);
                window.EASBridge.send('crawl:headerConverted', { text: '' });
            }
        });

        window.EASBridge.on('crawl:renderPremade', async (params) => {
            const requestId = Number.isFinite(params?.requestId) ? params.requestId : 0;
            const premade = params?.premade || '';
            const applySizing = params?.applySizing === true;
            try {
                const el = (id) => document.getElementById(id);
                const setVal = (id, val) => { if (el(id) && val != null) el(id).value = val; };
                setVal('crawlBackgroundMode', 'premade');
                setVal('crawlBackgroundPremadeSelect', premade);
                nativePremadeCrawlMode = params?.crawlMode || 'custom';
                setVal('crawlMode', nativePremadeCrawlMode);
                setVal('crawlRawHeader', params?.header != null ? params.header : '');
                setVal('crawlText', params?.text != null ? params.text : '');
                setVal('endecMode', params?.endecMode != null ? params.endecMode : '');
                setVal('easyplusOriginator', params?.easyplusOriginator);
                setVal('easyplusEventCode', params?.easyplusEventCode);
                applyEasyplusGreenParams(params);
                setVal('crawlRepetitions', params?.repetitions);
                setOverrideSender(params);
                applyEasycapSettingsToControls(params?.easycap);

                alertPickersSuppressed = params?.alertPickers !== true;
                let assets;
                try {
                    assets = await loadCrawlBackgroundAssets('premade');
                } finally {
                    alertPickersSuppressed = false;
                }
                const descriptor = parseBackgroundSelectionValue(premade);
                const source = descriptor ? descriptor.source : '';

                let images = [];
                let rotationDelayMs = 0;
                let rotationDelaysMs = [];
                const dasdec = window.__dasdecBackground;
                if (dasdec && Array.isArray(dasdec.pages) && dasdec.pages.length) {
                    images = dasdec.pages.map((p) => p && p.src).filter(Boolean);
                    rotationDelayMs = Number.isFinite(dasdec.rotationDelayMs) ? dasdec.rotationDelayMs : 4000;
                    rotationDelaysMs = Array.isArray(dasdec.pageDelaysMs) && dasdec.pageDelaysMs.length === images.length ? dasdec.pageDelaysMs.slice() : [];
                } else if (assets && assets.image && assets.image.src) {
                    images = [assets.image.src];
                }
                stopDasdecRotationState();

                const topLeft = assets && assets.topLeft ? assets.topLeft : null;
                const tlx = topLeft && Number.isFinite(topLeft.x) && topLeft.x < 9999 ? topLeft.x : 0;
                const tly = topLeft && Number.isFinite(topLeft.y) && topLeft.y < 9999 ? topLeft.y : 0;
                window.EASBridge.send('crawl:premadeImage', {
                    requestId: requestId,
                    premade: premade,
                    source: source,
                    applySizing: applySizing,
                    images: images,
                    rotationDelayMs: rotationDelayMs,
                    rotationDelaysMs: rotationDelaysMs,
                    crawlStyle: assets && assets.crawlStyle ? assets.crawlStyle : null,
                    width: assets && Number.isFinite(assets.width) ? assets.width : 0,
                    height: assets && Number.isFinite(assets.height) ? assets.height : 0,
                    topLeftX: tlx,
                    topLeftY: tly,
                    introImage: assets && assets.intro ? assets.intro.image.src : null,
                    introMs: assets && assets.intro ? assets.intro.ms : 0,
                    scroll: !PREMADE_STATIC_SOURCES.has(source)
                        && !(selectedEasycapSource(premade) && !easycapCrawlActive(source, readEasycapSettings()))
                        && !(descriptor && descriptor.type === SCREEN_TYPE && getScreen(source) && getScreen(source).crawl && getScreen(source).crawl.enabled === false)
                });
            } catch (err) {
                console.error('[EASBridge] crawl:renderPremade error:', err);
                window.EASBridge.send('crawl:premadeImage', { requestId: requestId, premade: premade, images: [], error: true });
            }
        });

        window.EASBridge.on('crawl:export', async (params) => {
            try {
                const format = params?.format || 'gif';

                const el = (id) => document.getElementById(id);
                const setVal = (id, val) => { if (el(id) && val != null) el(id).value = val; };
                const setChk = (id, val) => { if (el(id) && val != null) el(id).checked = val; };

                setVal('crawlText', params.text || '');
                setVal('crawlSpeed', params.speed);
                setVal('crawlFontSize', params.fontSize);
                setVal('crawlTextColor', params.textColor);
                setVal('crawlBgColor', params.bgColor);
                setVal('crawlFontFamily', currentFontFamily(params.fontFamily));
                if (params.customFontData) {
                    const bytes = Uint8Array.from(atob(params.customFontData), (c) => c.charCodeAt(0));
                    window.__nativeCrawlFiles = window.__nativeCrawlFiles || {};
                    window.__nativeCrawlFiles.crawlCustomFontFile = new File([bytes], params.customFontName || 'custom-font.ttf', { type: 'font/ttf', lastModified: 0 });
                    setVal('crawlFontFamily', 'User-Upload');
                }
                setVal('crawlFontStyle', params.fontStyle);
                setVal('crawlWidth', params.width);
                setVal('crawlHeight', params.height);
                setVal('crawlInset', params.inset);
                setVal('crawlOutlineColor', params.outlineColor);
                setVal('crawlOutlineWidth', params.outlineWidth);
                setVal('crawlOutlineJoin', params.outlineJoin);
                setVal('crawlKerning', params.kerning);
                setVal('crawlTextWidth', params.textWidth);
                setVal('crawlRestartDelay', params.restartDelay);
                setVal('crawlBackgroundMode', params.bgMode || 'solid');
                setChk('crawlUseVDSMode', params.vdsMode);
                const premadeMode = (params.bgMode || 'solid') === 'premade';
                setVal('crawlMode', premadeMode ? (params.crawlMode || nativePremadeCrawlMode || 'custom') : 'custom');
                if (params.header != null) setVal('crawlRawHeader', params.header);
                if (params.endecMode != null) setVal('endecMode', params.endecMode);
                setOverrideSender(params);
                setChk('crawlTopLeftManual', params.topLeftManual);
                setVal('crawlTopLeftPixelX', params.topLeftX);
                setVal('crawlTopLeftPixelY', params.topLeftY);
                setVal('crawlBackgroundVideoFit', params.videoFit);
                setVal('crawlVideoBarPosition', params.videoBarPosition);
                setVal('crawlVideoBarY', params.videoBarY);
                setVal('crawlVideoBarHeight', params.videoBarHeight);
                setVal('crawlVideoBarOpacity', params.videoBarOpacity);
                setVal('crawlBarColor', params.barColor != null ? params.barColor : (params.bgMode === 'video' ? params.bgColor : null));
                setChk('crawlImageBar', params.imageBar === true);
                setVal('crawlVideoStart', params.videoStart);
                setVal('crawlVideoEnd', params.videoEnd);
                setChk('crawlVideoStopAtEnd', params.videoStopAtEnd);
                if (params.bgMode === 'video') {
                    if (!params.bgVideoPath) throw new Error('Choose a background video first.');
                    await loadNativeCrawlFile('crawlBackgroundVideoFile', { path: params.bgVideoPath, name: params.bgVideoName, type: params.bgVideoType, token: params.bgVideoToken });
                }
                setVal('crawlRepetitions', params.repetitions);
                applyEasycapSettingsToControls(params.easycap);
                applyEasyplusGreenParams(params);
                setVal('crawlExportGifFps', params.gifFps);
                setVal('crawlExportVideoFps', params.videoFps);
                setVal('crawlExportVideoFormat', params.videoFormat);

                scheduleCrawlApply(0);
                await flushCrawlApply();

                if (!window.crawlGenerator) {
                    window.EASBridge.send('crawl:exportComplete', {});
                    return;
                }

                const bgSrc = params.bgImageURL || (params.bgImageData ? 'data:image/jpeg;base64,' + params.bgImageData : null);
                if (bgSrc && params.bgMode === 'image') {
                    const bgImg = new Image();
                    await new Promise((resolve) => {
                        bgImg.onload = resolve;
                        bgImg.onerror = resolve;
                        bgImg.src = bgSrc;
                    });
                    window.crawlGenerator.setBgImage(bgImg);
                }

                window.crawlGenerator.msPerFrame = 1000 / 60;

                const progressBar = document.getElementById('crawlExportProgress');
                const progressLabel = document.getElementById('crawlExportProgressLabel');
                let progressObserver = null;
                if (progressBar) {
                    const stageLabel = () => {
                        const labelEl = document.querySelector('label[for="crawlExportProgress"]');
                        if (!labelEl) return '';
                        const prefixNode = Array.from(labelEl.childNodes)
                            .find((n) => n.nodeType === Node.TEXT_NODE);
                        if (!prefixNode) return '';
                        return prefixNode.textContent.replace(/:\s*$/, '').trim();
                    };
                    progressObserver = new MutationObserver(() => {
                        const val = parseFloat(progressBar.value) || 0;
                        const max = parseFloat(progressBar.max) || 1;
                        window.EASBridge.send('crawl:exportProgress', { progress: val / max, stage: stageLabel() });
                    });
                    progressObserver.observe(progressBar, { attributes: true });
                }

                const progressDiv = document.getElementById('crawlExportProgressDiv');
                let doneObserver = null;
                if (progressDiv) {
                    doneObserver = new MutationObserver(() => {
                        if (progressDiv.style.display === 'none' || progressDiv.style.display === '') {
                            window.EASBridge.send('crawl:exportComplete', {});
                            if (progressObserver) progressObserver.disconnect();
                            if (doneObserver) doneObserver.disconnect();
                        }
                    });
                    doneObserver.observe(progressDiv, { attributes: true, attributeFilter: ['style'] });
                }

                if (format === 'gif') {
                    exportAsGIF(window.crawlGenerator.canvas, 'text_crawl.gif');
                } else {
                    exportAsVideo(window.crawlGenerator.canvas);
                }
            } catch (err) {
                console.error('[EASBridge] crawl:export error:', err);
                window.EASBridge.send('crawl:exportError', { message: (err && err.message) || String(err) });
                window.EASBridge.send('crawl:exportComplete', {});
            }
        });

        window.EASBridge.on('crawl:cancelExport', () => {
            const btn = document.getElementById('cancelCrawlExport');
            if (btn && !btn.disabled) btn.click();
        });

        window.EASBridge.on('crawl:requestData', () => {
            resourcesReady.then(sendEndecModesToNative).catch(() => sendEndecModesToNative());
            sendTimezonesToNative();
            sendCrawlFontsToNative();
            sendPremadeListToNative();
            sendStylePresetsToNative();
        });

        console.log('[EASBridge] Crawl bridge handlers registered');
    }
})();
