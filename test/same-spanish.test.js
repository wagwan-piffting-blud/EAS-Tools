import { describe, expect, it } from 'vitest';
import { NWS_SPANISH_EVENT_NAMES, spanishEventName, spanishTitleCase, stripDiacritics } from '../assets/js/same-spanish.js';

describe('NWS Spanish event names (NWSI 10-1712, Appendix A.4)', () => {
    it('names the common warnings, watches and tests the way the directive does', () => {
        expect(spanishEventName('TOR')).toBe('Aviso de Tornado');
        expect(spanishEventName('toa')).toBe('Vigilancia de Tornado');
        expect(spanishEventName('SVR')).toBe('Aviso de Tronada Severa');
        expect(spanishEventName('RWT')).toBe('Prueba Semanal Obligatoria');
        expect(spanishEventName('SPS')).toBe('Comunicado Especial del Estado del Tiempo');
        expect(spanishEventName('LEW')).toBe('Aviso de las Autoridades de la Ley');
        expect(spanishEventName(' evi ')).toBe('Evacuación Inmediata');
    });

    it('carries the directive typos fixed', () => {
        expect(NWS_SPANISH_EVENT_NAMES.EAN).toBe('Anuncio de acción urgente');
        expect(NWS_SPANISH_EVENT_NAMES.ADR).toBe('Mensaje administrativo');
        expect(NWS_SPANISH_EVENT_NAMES.DSW).toBe('Aviso de vendaval de polvo');
        expect(NWS_SPANISH_EVENT_NAMES.TXF).toBe('Frecuencia portadora de emisión');
    });

    it('has no name for codes the directive leaves out', () => {
        expect(spanishEventName('MEP')).toBe('');
        expect(spanishEventName('')).toBe('');
        expect(spanishEventName(null)).toBe('');
        expect(spanishEventName(undefined)).toBe('');
    });

    it('title-cases Spanish, keeping the short function words lowercase', () => {
        expect(spanishTitleCase('advertencia de enfermedad contagiosa')).toBe('Advertencia de Enfermedad Contagiosa');
        expect(spanishTitleCase('  DE la  noche  ')).toBe('De la Noche');
        expect(spanishTitleCase('práctica/demostración')).toBe('Práctica/Demostración');
        expect(spanishTitleCase('alerta azul sobre policía')).toBe('Alerta Azul sobre Policía');
        expect(spanishTitleCase('')).toBe('');
        expect(spanishTitleCase(undefined)).toBe('');
    });

    it('drops accents for screens whose character ROM has none', () => {
        expect(stripDiacritics('Aviso de Huracán')).toBe('Aviso de Huracan');
        expect(stripDiacritics('Niño Evacuación Área')).toBe('Nino Evacuacion Area');
        expect(stripDiacritics(null)).toBe('');
    });
});
