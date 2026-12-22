'use strict';
// ─── PRÓXIMO SERVICIO DE CADA UNIDAD ─────────────────────────────────────────────
// Calcula cuándo le toca el próximo servicio a cada unidad con los datos que ya hay (sin pedirle nada nuevo al asesor):
//   · Último servicio = el más reciente entre
//       a) la carga manual de la ficha de la unidad (ult_servicio_*),
//       b) una OT con tipo de servicio periódico (Servicio M0..M12 o Pre-entrega),
//       c) una OT con una tarea cuya operación SRT está marcada "es servicio" (se aprende hacia adelante),
//       d) una OT del historial con una tarea que dice servicio / mantenimiento / pre entrega / PDI.
//   · Vence por el primero que llegue de: tiempo (intervalo en meses), km (km por día estimado con el historial de la
//     unidad) y horas de motor (idem). Sin intervalos propios, rige el de Configuración (12 meses).
//   · Sin ningún servicio previo y con fecha de entrega: primer servicio = entrega + intervalo (oportunidad "PDI").
// Todo se resuelve con pocas consultas globales (índices por patente y por tipo), no una consulta por unidad.
const { run, all, get } = require('../../config/database');
const configModulos = require('../../services/config-modulos');
const tipos = require('../../services/tipos-servicio');
const f = require('./fechas');

const PALABRAS_SERVICIO = /\b(pdi|pre[\s-]?entrega|preentrega|servicio|service|mantenimiento)\b/i;
const PALABRAS_PDI = /\b(pdi|pre[\s-]?entrega|preentrega)\b/i;
const LIKES = ['%servicio%', '%service%', '%mantenimiento%', '%pre entrega%', '%pre-entrega%', '%preentrega%', '%pdi%'];

// OT que cuentan como servicio: Map ot → { ot, patente, fecha, km, hs, origen, pre_entrega }
async function serviciosDetectados(patente = null) {
    const mapa = new Map();
    const periodicos = tipos.clavesPeriodicas();
    // Con patente (ficha de una unidad) no hace falta recorrer toda la flota: usa idx_ordenes_patente_apertura.
    const base = `o.ot != '0000' AND COALESCE(o.anulada,0) = 0 AND o.es_retrabajo = 0${patente ? ' AND o.patente = ?' : ''}`;
    const pBase = patente ? [patente] : [];
    const pre = tipos.clavesPreEntrega();
    const marcas = (a) => a.map(() => '?').join(',');
    // Los tipos de la OT (puede tener varios) están en ot_tipos_servicio; un periódico cualquiera la cuenta como servicio.
    const filas = await all(
        `SELECT o.ot, o.patente, o.fecha_apertura, o.kilometraje, o.horas_motor,
                EXISTS (SELECT 1 FROM ot_tipos_servicio t WHERE t.ot = o.ot AND t.tipo IN (${marcas(periodicos)})) AS por_tipo,
                EXISTS (SELECT 1 FROM ot_tipos_servicio t WHERE t.ot = o.ot AND t.tipo IN (${marcas(pre)})) AS es_pre
         FROM ordenes o
         WHERE ${base} AND (EXISTS (SELECT 1 FROM ot_tipos_servicio t WHERE t.ot = o.ot AND t.tipo IN (${marcas(periodicos)}))
               OR EXISTS (SELECT 1 FROM actividades a JOIN srt_operaciones s ON s.id = a.srt_id WHERE a.ot = o.ot AND s.es_servicio = 1))`,
        [...periodicos, ...pre, ...pBase, ...periodicos]);
    for (const r of filas) {
        mapa.set(r.ot, { ot: r.ot, patente: r.patente, fecha: f.utcALocal(r.fecha_apertura), km: f.soloKm(r.kilometraje), hs: f.soloKm(r.horas_motor),
            origen: r.por_tipo ? 'tipo' : 'srt', pre_entrega: !!r.es_pre });
    }
    // Historial: palabras en la descripción de las tareas (prefiltro SQL + confirmación con palabra completa).
    const hist = await all(
        `SELECT o.ot, o.patente, o.fecha_apertura, o.kilometraje, o.horas_motor, a.descripcion
         FROM actividades a JOIN ordenes o ON o.ot = a.ot
         WHERE ${base} AND (${LIKES.map(() => 'a.descripcion LIKE ?').join(' OR ')})`, [...pBase, ...LIKES]);
    for (const r of hist) {
        if (!PALABRAS_SERVICIO.test(r.descripcion || '')) continue;
        const previo = mapa.get(r.ot);
        const pre = PALABRAS_PDI.test(r.descripcion);
        if (previo) { previo.pre_entrega = previo.pre_entrega || pre; continue; }
        mapa.set(r.ot, { ot: r.ot, patente: r.patente, fecha: f.utcALocal(r.fecha_apertura), km: f.soloKm(r.kilometraje), hs: f.soloKm(r.horas_motor), origen: 'historial', pre_entrega: pre });
    }
    return [...mapa.values()].filter(s => s.fecha);
}

// Ritmo de uso (km o horas por día) con el historial de OT de cada unidad: primer y último punto de los últimos 24 meses,
// con al menos 60 días entre ambos. Devuelve { ritmo, fecha, valor } (último punto conocido) o null.
function ritmoDeUso(puntos, topeDia) {
    const limite = f.sumarMeses(f.hoy(), -24);
    const p = puntos.filter(x => x.fecha >= limite).sort((a, b) => a.fecha.localeCompare(b.fecha));
    if (!p.length) return null;
    const ultimo = p[p.length - 1], primero = p[0];
    const dias = f.diasEntre(primero.fecha, ultimo.fecha);
    const dif = ultimo.valor - primero.valor;
    if (dias < 60 || dif <= 0) return { ritmo: null, fecha: ultimo.fecha, valor: ultimo.valor };
    const ritmo = dif / dias;
    return { ritmo: ritmo > topeDia ? null : ritmo, fecha: ultimo.fecha, valor: ultimo.valor };
}

async function puntosDeUso(patente = null) {
    const filas = await all(`SELECT patente, fecha_apertura, kilometraje, horas_motor FROM ordenes WHERE ot != '0000' AND COALESCE(anulada,0) = 0 AND (kilometraje != '' OR horas_motor IS NOT NULL)${patente ? ' AND patente = ?' : ''}`, patente ? [patente] : []);
    const km = new Map(), hs = new Map();
    for (const r of filas) {
        const fecha = f.utcALocal(r.fecha_apertura);
        const k = f.soloKm(r.kilometraje), h = f.soloKm(r.horas_motor);
        if (k) { if (!km.has(r.patente)) km.set(r.patente, []); km.get(r.patente).push({ fecha, valor: k }); }
        if (h) { if (!hs.has(r.patente)) hs.set(r.patente, []); hs.get(r.patente).push({ fecha, valor: h }); }
    }
    return { km, hs };
}

// Anota fecha_entrega en las unidades que todavía no la tienen, buscando una pre-entrega en su historial.
async function completarEntregas(detectados) {
    const primeras = new Map();
    for (const s of detectados) {
        if (!s.pre_entrega) continue;
        if (!primeras.has(s.patente) || s.fecha < primeras.get(s.patente)) primeras.set(s.patente, s.fecha);
    }
    if (!primeras.size) return 0;
    const sin = await all(`SELECT patente FROM unidades WHERE fecha_entrega IS NULL OR fecha_entrega = ''`);
    let n = 0;
    for (const u of sin) {
        const fecha = primeras.get(u.patente);
        if (!fecha) continue;
        await run(`UPDATE unidades SET fecha_entrega = ?, fecha_entrega_origen = 'historial' WHERE patente = ? AND (fecha_entrega IS NULL OR fecha_entrega = '')`, [fecha, u.patente]);
        n++;
    }
    return n;
}

// Cuando se abre una OT de pre-entrega: queda la fecha de entrega (y el inicio de garantía si es cargo fábrica).
async function registrarPreEntrega(patente, fecha, tipo) {
    const dia = f.utcALocal(fecha) || f.hoy();
    await run(`UPDATE unidades SET fecha_entrega = COALESCE(NULLIF(fecha_entrega, ''), ?), fecha_entrega_origen = CASE WHEN fecha_entrega IS NULL OR fecha_entrega = '' THEN 'ot' ELSE fecha_entrega_origen END WHERE patente = ?`, [dia, patente]);
    if (tipos.iniciaGarantia(tipo)) await run(`UPDATE unidades SET inicio_garantia = COALESCE(NULLIF(inicio_garantia, ''), ?) WHERE patente = ?`, [dia, patente]);
}

// Lista de unidades con su próximo servicio. Opciones: { patente } para una sola unidad.
async function calcular(opc = {}) {
    const cfg = await configModulos.leer();
    const detectados = await serviciosDetectados(opc.patente || null);
    if (!opc.patente) await completarEntregas(detectados);
    const { km: puntosKm, hs: puntosHs } = await puntosDeUso(opc.patente || null);

    const ultimoPorUnidad = new Map();
    for (const s of detectados) {
        const a = ultimoPorUnidad.get(s.patente);
        if (!a || s.fecha > a.fecha || (s.fecha === a.fecha && s.ot > a.ot)) ultimoPorUnidad.set(s.patente, s);
    }
    const unidades = await all(
        `SELECT u.patente, u.unidad, u.cliente_id, u.telefono, u.contacto_nombre, u.contacto_apellido, c.nombre AS cliente, c.telefono AS cliente_telefono,
                u.intervalo_km, u.intervalo_horas_motor, u.intervalo_meses, u.ult_servicio_fecha, u.ult_servicio_km, u.ult_servicio_hs, u.fecha_entrega, u.inicio_garantia
         FROM unidades u LEFT JOIN clientes c ON c.id = u.cliente_id
         WHERE u.cliente_id IS NOT NULL ${opc.patente ? 'AND u.patente = ?' : ''}`, opc.patente ? [opc.patente] : []);

    const hoy = f.hoy();
    const salida = [];
    for (const u of unidades) {
        let ult = ultimoPorUnidad.get(u.patente) || null;
        if (u.ult_servicio_fecha && (!ult || u.ult_servicio_fecha >= ult.fecha)) {
            ult = { ot: null, patente: u.patente, fecha: u.ult_servicio_fecha, km: u.ult_servicio_km || null, hs: u.ult_servicio_hs || null, origen: 'ficha', pre_entrega: false };
        }
        let base, tipo;
        if (ult) { base = ult.fecha; tipo = ult.pre_entrega ? 'pdi' : 'servicio'; }
        else if (u.fecha_entrega) { base = u.fecha_entrega; tipo = 'pdi'; }
        else continue;

        const meses = u.intervalo_meses || cfg.crm_intervalo_meses;
        const candidatos = [{ motivo: 'tiempo', fecha: f.sumarMeses(base, meses) }];
        const uso = { km_dia: null, hs_dia: null };

        if (u.intervalo_km && ult && ult.km) {
            const r = ritmoDeUso(puntosKm.get(u.patente) || [], 2000);
            if (r && r.ritmo) {
                uso.km_dia = Math.round(r.ritmo);
                const dias = Math.max(0, Math.ceil((ult.km + u.intervalo_km - r.valor) / r.ritmo));
                candidatos.push({ motivo: 'km', fecha: f.sumarDias(r.fecha, dias) });
            }
        }
        if (u.intervalo_horas_motor && ult && ult.hs) {
            const r = ritmoDeUso(puntosHs.get(u.patente) || [], 24);
            if (r && r.ritmo) {
                uso.hs_dia = Math.round(r.ritmo * 10) / 10;
                const dias = Math.max(0, Math.ceil((ult.hs + u.intervalo_horas_motor - r.valor) / r.ritmo));
                candidatos.push({ motivo: 'horas', fecha: f.sumarDias(r.fecha, dias) });
            }
        }
        candidatos.sort((a, b) => a.fecha.localeCompare(b.fecha));
        const vence = candidatos[0];
        salida.push({
            patente: u.patente, unidad: u.unidad, cliente_id: u.cliente_id, cliente: u.cliente,
            telefono: u.telefono || u.cliente_telefono || '', contacto: [u.contacto_nombre, u.contacto_apellido].filter(Boolean).join(' '),
            tipo, base, vence: vence.fecha, motivo: vence.motivo, dias_para_vencer: f.diasEntre(hoy, vence.fecha),
            ultimo: ult ? { fecha: ult.fecha, ot: ult.ot, origen: ult.origen, km: ult.km, hs: ult.hs } : null,
            fecha_entrega: u.fecha_entrega || null, inicio_garantia: u.inicio_garantia || null, ...uso,
            clave: `${tipo}:${u.patente}:${base}`
        });
    }
    return salida;
}

module.exports = { calcular, registrarPreEntrega, serviciosDetectados, ritmoDeUso };
