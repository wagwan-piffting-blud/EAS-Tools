import { groupTtsVoices, spfyToggleState, spfyToggleTarget, ttsTierLabel, ttsVoiceGroup, ttsVoiceName } from './tts-voice-groups.js';

function optionLabel(option) {
    const text = (option.textContent || '').trim();
    if (!('legacyLabel' in option.dataset) || option.dataset.shortName !== text) {
        option.dataset.legacyLabel = text;
    }
    return option.dataset.legacyLabel;
}

export function organizeTtsVoiceSelect(select) {
    if (!select) return;
    const selected = select.value;
    const options = Array.from(select.querySelectorAll('option'));
    const entries = options.map((option) => {
        const label = optionLabel(option);
        const group = option.dataset.engine && option.dataset.tier && option.dataset.fixedGroup === 'true'
            ? { tier: option.dataset.tier, engine: option.dataset.engine }
            : ttsVoiceGroup(option.value, label);
        const name = option.dataset.name || ttsVoiceName(option.value, label);
        option.dataset.tier = group.tier;
        option.dataset.engine = group.engine;
        option.dataset.shortName = name;
        if (option.textContent !== name) option.textContent = name;
        return { option, tier: group.tier, engine: group.engine };
    });
    const current = Array.from(select.children);
    const groups = groupTtsVoices(entries);
    const unchanged = current.length === groups.length && groups.every((group, index) => {
        const node = current[index];
        return node.tagName === 'OPTGROUP' && node.label === group.engine && node.dataset.tier === group.tierLabel
            && node.children.length === group.entries.length
            && group.entries.every((entry, at) => node.children[at] === entry.option);
    });
    if (unchanged) return;
    const fragment = document.createDocumentFragment();
    for (const group of groups) {
        const optgroup = document.createElement('optgroup');
        optgroup.label = group.engine;
        optgroup.dataset.tier = group.tierLabel;
        for (const entry of group.entries) optgroup.appendChild(entry.option);
        fragment.appendChild(optgroup);
    }
    select.replaceChildren(fragment);
    if (selected && Array.from(select.options).some((option) => option.value === selected)) {
        select.value = selected;
    }
}

export function copyTtsVoiceGroup(source, target) {
    if (!source || !target) return target;
    target.dataset.legacyLabel = source.dataset.legacyLabel || (source.textContent || '').trim();
    target.dataset.tier = source.dataset.tier || '';
    target.dataset.engine = source.dataset.engine || '';
    target.dataset.fixedGroup = 'true';
    target.dataset.name = (target.textContent || '').trim();
    target.dataset.shortName = target.dataset.name;
    return target;
}

export function ttsVoiceBridgeEntries(select) {
    if (!select) return [];
    return Array.from(select.options).map((option) => {
        const legacy = option.dataset.legacyLabel || (option.textContent || '').trim();
        const group = option.dataset.tier && option.dataset.engine
            ? { tier: option.dataset.tier, engine: option.dataset.engine }
            : ttsVoiceGroup(option.value, legacy);
        const entry = {
            id: option.value,
            label: legacy,
            name: option.dataset.shortName || ttsVoiceName(option.value, legacy),
            tier: group.tier,
            tierLabel: ttsTierLabel(group.tier),
            engine: group.engine,
        };
        if (option.dataset.variantOf) entry.variantOf = option.dataset.variantOf;
        return entry;
    });
}

function spfyValues(select) {
    return Array.from(select.options).map((option) => option.value).filter((value) => value.startsWith('spfy:'));
}

export function bindSpfyVariantToggles(select, { container, khz16, s2m } = {}) {
    if (!select || !container || !khz16 || !s2m) return null;
    const wanted = { khz16: false, s2m: false };

    const sync = () => {
        const state = spfyToggleState(select.value, spfyValues(select));
        container.hidden = !state;
        if (!state) return;
        khz16.disabled = !state.can16;
        s2m.disabled = !state.canS2m;
        khz16.checked = state.khz16;
        s2m.checked = state.s2m;
    };

    const choose = (flags) => {
        const target = spfyToggleTarget(select.value, flags, spfyValues(select));
        if (target && target !== select.value) {
            select.value = target;
            select.dispatchEvent(new Event('input', { bubbles: true }));
            select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        sync();
    };

    select.addEventListener('change', () => {
        const state = spfyToggleState(select.value, spfyValues(select));
        if (!state) {
            sync();
            return;
        }
        if (state.khz16 || state.s2m) {
            wanted.khz16 = state.khz16;
            wanted.s2m = state.s2m;
            sync();
            return;
        }
        if ((wanted.khz16 && state.can16) || (wanted.s2m && state.canS2m)) {
            choose(wanted);
            return;
        }
        sync();
    });

    const onToggle = () => {
        wanted.khz16 = khz16.checked;
        wanted.s2m = s2m.checked;
        choose(wanted);
    };
    khz16.addEventListener('change', onToggle);
    s2m.addEventListener('change', onToggle);

    sync();
    return { sync };
}

let searchablePromise = null;
function loadSearchableSelect() {
    if (!document.querySelector('link[href$="searchable-select.css"]')) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = new URL('../css/searchable-select.css', import.meta.url).href;
        document.head.appendChild(link);
    }
    if (window.EASSearchableSelect) return Promise.resolve(window.EASSearchableSelect);
    if (!searchablePromise) {
        searchablePromise = import('./searchable-select.js')
            .then(() => window.EASSearchableSelect || null)
            .catch((error) => {
                console.error('Unable to load the searchable select component.', error);
                searchablePromise = null;
                return null;
            });
    }
    return searchablePromise;
}

export async function enhanceTtsVoiceSelect(select, options = {}) {
    if (!select) return null;
    const searchable = await loadSearchableSelect();
    if (!searchable) return null;
    return searchable.enhance(select, Object.assign({
        placeholder: 'Type a voice, engine or language...',
        emptyText: 'No matching voice.',
        labelWithGroup: true,
        className: 'tts-voice-combo',
    }, options));
}
