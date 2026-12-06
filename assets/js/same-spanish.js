export const NWS_SPANISH_EVENT_NAMES = Object.freeze({
    BZW: 'Aviso de ventisca',
    CFA: 'Vigilancia de inundaciones costeras',
    CFW: 'Aviso de inundaciones costeras',
    DSW: 'Aviso de vendaval de polvo',
    EWW: 'Advertencia de viento extremo',
    FFA: 'Vigilancia de inundaciones repentinas',
    FFW: 'Aviso de inundaciones repentinas',
    FFS: 'Comunicado de inundaciones repentinas',
    FLA: 'Vigilancia de inundación',
    FLW: 'Aviso de inundación',
    FLS: 'Advertencia de inundación',
    HWA: 'Vigilancia de vientos fuertes',
    HWW: 'Aviso de vientos fuertes',
    HUA: 'Vigilancia de huracán',
    HUW: 'Aviso de huracán',
    HLS: 'Comunicado de huracán',
    SVA: 'Vigilancia de tronada severa',
    SVR: 'Aviso de tronada severa',
    SVS: 'Advertencia de tiempo severo',
    SMW: 'Aviso marítimo especial',
    SPS: 'Comunicado especial del estado del tiempo',
    SQW: 'Advertencia de tormenta de nieve',
    SSW: 'Advertencia de marejada ciclónica',
    SSA: 'Vigilancia de marejada ciclónica',
    TOA: 'Vigilancia de tornado',
    TOR: 'Aviso de tornado',
    TRA: 'Vigilancia de tormenta tropical',
    TRW: 'Aviso de tormenta tropical',
    TSA: 'Vigilancia de tsunami',
    TSW: 'Aviso de tsunami',
    WSA: 'Vigilancia de tormenta de nieve',
    WSW: 'Aviso de tormenta de nieve',
    EAN: 'Anuncio de acción urgente',
    NIC: 'Mensaje del Centro Nacional de información',
    NPT: 'Prueba periódica nacional',
    RMT: 'Prueba mensual obligatoria',
    RWT: 'Prueba semanal obligatoria',
    ADR: 'Mensaje administrativo',
    AVA: 'Vigilancia de avalancha',
    AVW: 'Aviso de avalancha',
    BLU: 'Alerta Azul sobre policía',
    CAE: 'Emergencia de rapto de menores',
    CDW: 'Aviso de peligro civil',
    CEM: 'Mensaje de emergencia',
    EQW: 'Aviso de terremoto',
    EVI: 'Evacuación inmediata',
    FRW: 'Aviso de fuego',
    HMW: 'Aviso de materiales peligrosos',
    LEW: 'Aviso de las autoridades de la ley',
    LAE: 'Emergencia de área local',
    TOE: 'Interrupción telefónica 911',
    NUW: 'Aviso de riesgo nuclear',
    RHW: 'Aviso de peligro radiológico',
    SPW: 'Aviso de refugio',
    VOW: 'Aviso de actividad volcánica',
    NMN: 'Anuncio de mensaje en red',
    DMO: 'Práctica/Demostración',
    TXF: 'Frecuencia portadora de emisión',
    TXO: 'Frecuencia portadora de emisión activada',
    TXB: 'Transmisor de respaldo activado',
    TXP: 'Transmisor principal activado',
});

const LOWERCASE_WORDS = new Set(['a', 'al', 'con', 'de', 'del', 'e', 'el', 'en', 'la', 'las', 'lo', 'los', 'o', 'para', 'por', 'sobre', 'u', 'y']);

function capitalize(word) {
    return word ? word.charAt(0).toLocaleUpperCase('es') + word.slice(1) : word;
}

export function spanishTitleCase(text) {
    return String(text ?? '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((word, index) => {
            const lower = word.toLocaleLowerCase('es');
            if (index > 0 && LOWERCASE_WORDS.has(lower)) return lower;
            return lower.split('/').map(capitalize).join('/');
        })
        .join(' ');
}

export function spanishEventName(code) {
    const name = NWS_SPANISH_EVENT_NAMES[String(code ?? '').trim().toUpperCase()];
    return name ? spanishTitleCase(name) : '';
}

export function stripDiacritics(text) {
    return String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
}
