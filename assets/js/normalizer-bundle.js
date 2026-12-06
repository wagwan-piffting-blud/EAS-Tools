import { CODEMIRROR_DARK_THEME_NAME, CODEMIRROR_LIGHT_THEME_NAME, USES_DARK_THEME } from './common-functions.js';
// normalizeNwsBulletin / runNwsNormalizer live in normalizer-core.js (the single source; WarnGen loads it as a classic
// script), which puts them on window
import './normalizer-core.js';
import { createSendMenu, receive } from './handoff.js';
import { formatTtsReady, isBmhMessage, parseBmhMessage } from './bmh-format.js';
import { readTableProduct } from './normalizer-tables.js';

(async function () {
    let normalizerTextEditor = null;

    function initNormalizerTextEditor() {
        if (normalizerTextEditor || !window.CodeMirror) return normalizerTextEditor;

        const normalizerTextArea = document.getElementById('productToNormalize');
        if (!normalizerTextArea) return null;

        const normalizerEditor = CodeMirror.fromTextArea(normalizerTextArea, {
            lineNumbers: true,
            mode: 'text/xml',
            matchBrackets: true,
            theme: USES_DARK_THEME ? CODEMIRROR_DARK_THEME_NAME : CODEMIRROR_LIGHT_THEME_NAME,
            lineWrapping: true,
        });

        normalizerEditor.getInputField().setAttribute('aria-label', 'Raw VTEC or AWIPS product text to normalize');
        normalizerEditor.setSize('27vw', '15rem');

        const normalizerWrapper = normalizerEditor.getWrapperElement();
        normalizerWrapper.classList.add('ttsText', 'ttsText--editor', 'normalizerCM');

        normalizerEditor.on('change', () => {
            normalizerEditor.save();
        });

        normalizerTextEditor = normalizerEditor;
        return normalizerEditor;
    }

    window.normalizerEditor = initNormalizerTextEditor();
    window.normalizerEditor.refresh();
})();

(function () {
    "use strict";

    const normalizeNwsBulletin = window.normalizeNwsBulletin;
    const runCore = window.runNwsNormalizer;

    const bmhMessageText = (raw, ttsReady) => {
        try {
            const content = parseBmhMessage(raw).content;
            return ttsReady ? formatTtsReady(content) : content.replace(/\s+/g, " ").trim();
        } catch (err) {
            return "[ERROR] Could not read the BMH message: " + ((err && err.message) || String(err));
        }
    };

    const outputElement = () => document.getElementById("normalizedProduct");
    const readOutput = () => {
        const output = outputElement();
        return output ? (output.value || output.textContent || "") : "";
    };
    const writeOutput = (text) => {
        const output = outputElement();
        if (!output) return;
        if ("value" in output) output.value = text;
        else output.textContent = text;
    };

    const run = () => {
        const input = document.getElementById("productToNormalize");
        if (!input || !outputElement()) return;
        const raw = input.value || input.textContent || "";
        const ttsReady = !!(document.getElementById("normalizerTtsReady") || {}).checked;
        if (isBmhMessage(raw)) {
            writeOutput(bmhMessageText(raw, ttsReady));
            return;
        }
        const table = readTableProduct(raw);
        if (table) {
            writeOutput(ttsReady ? formatTtsReady(table) : table);
            return;
        }
        runCore();
        if (ttsReady) writeOutput(formatTtsReady(readOutput()));
    };

    if (window.EASBridge) {
        window.EASBridge.on("normalizer:run", (params) => {
            try {
                const text = (params && params.text) || "";
                const ttsReady = !!(params && params.ttsReady);
                let result;
                if (isBmhMessage(text)) {
                    result = bmhMessageText(text, ttsReady);
                } else if ((result = readTableProduct(text))) {
                    if (ttsReady) result = formatTtsReady(result);
                } else {
                    result = normalizeNwsBulletin(text, {
                        repeat: !!(params && params.repeat),
                        labels: params && params.labels,
                        ...(params && params.timeZone ? { timeZone: true } : {}),
                    }) || "";
                    if (ttsReady) result = formatTtsReady(result);
                }
                window.EASBridge.send("normalizer:result", { result: result || "" });
            } catch (err) {
                window.EASBridge.send("normalizer:result", { result: "[ERROR] " + ((err && err.message) || String(err)) });
            }
        });
        console.log("[EASBridge] Normalizer bridge handler registered");
    }

    document.getElementById("normalizeButton").addEventListener("click", run);

    const normalizedText = () => {
        const output = document.getElementById("normalizedProduct");
        return output ? (output.value || output.textContent || "").trim() : "";
    };
    const noOutput = () => normalizedText() ? "" : "normalize a product first";
    const sourceOffice = () => {
        const input = document.getElementById("productToNormalize");
        const raw = window.normalizerEditor ? window.normalizerEditor.getValue() : (input ? input.value : "");
        const office = typeof window.nwsIssuingOffice === "function" ? window.nwsIssuingOffice(raw) : null;
        return office ? { office } : {};
    };
    const normalizerSendMenu = createSendMenu({
        label: "Send to…",
        title: "Open the normalized product in another tool",
        items: [
            { tool: "encoder", label: "SAME Encoder (as TTS text)", what: "Normalized product", unavailable: noOutput, payload: () => ({ text: normalizedText(), ...sourceOffice() }) },
            { tool: "splicer", label: "Audio Splicer (as TTS text)", what: "Normalized product", unavailable: noOutput, payload: () => ({ text: normalizedText(), ...sourceOffice() }) },
            { tool: "crawl", label: "Text Crawl Generator (as crawl text)", what: "Normalized product", unavailable: noOutput, payload: () => ({ text: normalizedText() }) },
        ],
    });
    document.getElementById("normalizeCopyToClipboard").insertAdjacentElement("afterend", normalizerSendMenu.element);

    receive("normalizer", (payload) => {
        if (typeof payload.text !== "string") return;
        if (window.normalizerEditor) {
            window.normalizerEditor.setValue(payload.text);
            window.normalizerEditor.save();
        } else {
            const input = document.getElementById("productToNormalize");
            if (input) input.value = payload.text;
        }
        run();
        requestAnimationFrame(() => window.__ensureTextEditorsRefreshed?.("normalizer"));
    });
    document.getElementById("normalizeCopyToClipboard").addEventListener("click", () => {
        const output = document.getElementById("normalizedProduct");
        if (!output) return;
        const text = output.value || output.textContent || "";
        navigator.clipboard.writeText(text);
        alert("Normalized product copied to clipboard!");
    });
    document.getElementById("normalizeClear").addEventListener("click", () => {
        const input = document.getElementById("productToNormalize");
        const output = document.getElementById("normalizedProduct");
        if (input) input.value = "";
        if (output) {
            if ("value" in output) {
                output.value = "";
            } else {
                output.textContent = "";
            }
        }
    });
})();
