'use strict';
// Indicadores del tablero de procesos: cálculo puro desde el historial y rueda de activar/desactivar por usuario.
const { get, put, loginAdmin } = require('./helpers/api');
const ind = require('../modules/tablero/indicadores.service');

let token;
beforeAll(async () => { token = await loginAdmin(); });

describe('cálculo (puro)', () => {
    test('estadísticas: promedio, mediana y máximo; vacío sin datos', () => {
        expect(ind.estadisticas([])).toEqual({ n: 0, promedio: null, mediana: null, maximo: null });
        expect(ind.estadisticas([1, 2, 3, 10])).toEqual({ n: 4, promedio: 4, mediana: 2.5, maximo: 10 });
    });

    test('tramos: cada etapa dura hasta el paso siguiente; el último tramo sigue abierto y "cerrada" no es etapa', () => {
        const movs = [
            { tarjeta_id: 1, ts: '2026-12-01 10:00:00', etapa_a: 'en_espera' },
            { tarjeta_id: 1, ts: '2026-12-01 14:00:00', etapa_a: 'en_proceso' },
            { tarjeta_id: 1, ts: '2026-12-02 10:00:00', etapa_a: 'cerrada' }
        ];
        const t = ind.tramos(movs);
        expect(t).toHaveLength(2);
        expect((t[0].fin - t[0].ini) / 3600000).toBe(4);
        expect((t[1].fin - t[1].ini) / 3600000).toBe(20);
        expect(ind.tramos(movs.slice(0, 2))[1].fin).toBeNull();
    });

    test('tiempo por etapa: suma los tramos terminados dentro del período (una tarjeta que vuelve a la etapa suma)', () => {
        const rg = ind.rango('2026-12-01', '2026-12-31');
        const movs = [
            { tarjeta_id: 7, ts: '2026-12-03 10:00:00', etapa_a: 'en_proceso' },
            { tarjeta_id: 7, ts: '2026-12-03 12:00:00', etapa_a: 'pausado', subestado: 'Trabajos de terceros' },
            { tarjeta_id: 7, ts: '2026-12-04 12:00:00', etapa_a: 'en_proceso' },
            { tarjeta_id: 7, ts: '2026-12-04 15:00:00', etapa_a: 'a_controlar' }
        ];
        expect(ind.tiempoPorEtapa(ind.tramos(movs), 'en_proceso', rg)).toEqual([5]);
        expect(ind.tiempoPorEtapa(ind.tramos(movs), 'pausado', rg, 'Trabajos de terceros')).toEqual([24]);
        expect(ind.tiempoPorEtapa(ind.tramos(movs), 'a_controlar', rg)).toEqual([]);   // sigue abierta: no cuenta como terminada
    });
});

describe('API', () => {
    test('trae el catálogo completo con todos activos y calcula cada indicador', async () => {
        const r = await get('/api/tablero/indicadores', { token });
        expect(r.status).toBe(200);
        expect(r.data.catalogo.length).toBe(ind.CATALOGO.length);
        expect(r.data.catalogo.every((c) => c.activo)).toBe(true);
        for (const c of r.data.catalogo) expect(r.data.indicadores[c.id]).toBeTruthy();
        expect(r.data.indicadores.pausas.filas).toHaveLength(4);
        expect(r.data.indicadores.cuellos.tipo).toBe('cuellos');
    });

    test('la rueda: desactivar un indicador deja de calcularlo y se recuerda por usuario; volver a activarlo lo trae de nuevo', async () => {
        const off = await put('/api/tablero/indicadores/preferencias', { activos: { pausas: false, retrocesos: false, inexistente: false } }, { token });
        expect(off.status).toBe(200);
        expect(off.data.find((c) => c.id === 'pausas').activo).toBe(false);
        const r = await get('/api/tablero/indicadores', { token });
        expect(r.data.indicadores.pausas).toBeUndefined();
        expect(r.data.indicadores.retrocesos).toBeUndefined();
        expect(r.data.indicadores.cuellos).toBeTruthy();
        expect(r.data.catalogo.find((c) => c.id === 'pausas').activo).toBe(false);
        await put('/api/tablero/indicadores/preferencias', { activos: { pausas: true, retrocesos: true } }, { token });
        expect((await get('/api/tablero/indicadores', { token })).data.indicadores.pausas).toBeTruthy();
    });

    test('valida el período', async () => {
        expect((await get('/api/tablero/indicadores?desde=2026-12-10&hasta=2026-12-01', { token })).status).toBe(400);
        expect((await get('/api/tablero/indicadores?desde=2026-12-01&hasta=2026-12-10', { token })).status).toBe(200);
    });
});
