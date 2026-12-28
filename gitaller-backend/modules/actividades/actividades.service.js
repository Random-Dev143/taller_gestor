'use strict';
// ─── SERVICE DE ACTIVIDADES ──────────────────────────────────────────
// Mismo criterio que ordenes.service.js: toda la lógica y las queries acá,
// modules/actividades/actividades.routes.js queda como controlador delgado.

const { run, all, get, cambiarEstado, recalcularTiempoEmpleado, withTransaction, sincronizarEstadoOT, sincronizarEstadoActividad } = require('../../config/database');
const clases = require('../../services/clases-servicio');

// Calcula horas transcurridas entre el inicio de una sesión abierta y ahora
function horasDesde(inicioStr) {
    const inicioUTC = new Date(inicioStr + 'Z');
    let horas = (new Date() - inicioUTC) / 3600000;
    return horas < 0 ? 0 : horas;
}

// Clase de servicio de la tarea: la que se eligió al crearla; si no se eligió ninguna, la de la operación SRT
// (queda "aprendida" de la vez anterior); y si tampoco hay, ligero. Lo elegido se guarda en el SRT para la próxima vez.
async function resolverClase(clase_servicio, srt_id) {
    const op = srt_id ? await get(`SELECT id, clase_servicio FROM srt_operaciones WHERE id = ?`, [srt_id]) : null;
    let clase = null;
    if (clase_servicio !== undefined && clase_servicio !== null && clase_servicio !== '') {
        clase = clases.normalizar(clase_servicio);
        if (!clase) { const e = new Error('Clase de servicio inválida (ligero, regular, pesado o eléctrico).'); e.status = 400; throw e; }
        if (op && op.clase_servicio !== clase) await run(`UPDATE srt_operaciones SET clase_servicio = ? WHERE id = ?`, [clase, op.id]);
    }
    return { clase: clase || (op && op.clase_servicio) || clases.DEFECTO, srtId: op ? op.id : null };
}

async function asignarAOrden(ot, { descripcion, tiempo_estimado, legajos_mecanicos, jefe_legajo, es_rutina, clase_servicio, srt_id, es_servicio }) {
    if (!Array.isArray(legajos_mecanicos) || legajos_mecanicos.length === 0) {
        const error = new Error('Debes seleccionar al menos un mecánico');
        error.status = 400;
        throw error;
    }

    const estadoOt = await get(`SELECT COALESCE(anulada,0) AS anulada FROM ordenes WHERE ot = ?`, [ot]);
    if (estadoOt && estadoOt.anulada) { const error = new Error('La OT está anulada: no se le pueden asignar tareas.'); error.status = 409; throw error; }

    await withTransaction(async () => {
        if (jefe_legajo) await run(`UPDATE ordenes SET jefe_legajo = ? WHERE ot = ?`, [jefe_legajo, ot]);

        const { clase, srtId } = await resolverClase(clase_servicio, srt_id);
        // Se aprende qué operaciones SRT son un servicio (alimenta el próximo servicio de cada unidad en el CRM).
        if (srtId && es_servicio !== undefined) await run(`UPDATE srt_operaciones SET es_servicio = ? WHERE id = ?`, [es_servicio ? 1 : 0, srtId]);
        const result = await run(`INSERT INTO actividades (ot, descripcion, tiempo_estimado, legajo_mecanico, estado, es_rutina, clase_servicio, srt_id) VALUES (?, ?, ?, ?, 'Asignada', ?, ?, ?)`, [ot, descripcion, tiempo_estimado, legajos_mecanicos[0], es_rutina ? 1 : 0, clase, srtId]);

        for (const legajo of legajos_mecanicos) {
            await run(`INSERT INTO actividad_mecanicos (actividad_id, legajo_mecanico, estado, tiempo_real) VALUES (?, ?, 'Asignada', 0)`, [result.lastID, legajo]);
            await run(`INSERT INTO asignaciones (ot, legajo_mecanico) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM asignaciones WHERE ot = ? AND legajo_mecanico = ?)`, [ot, legajo, ot, legajo]);
        }

        await sincronizarEstadoOT(ot);
    });
    return { status: 'Actividad asignada al equipo' };
}

async function corregirTiempo(id, { inicio, fin }) {
    await withTransaction(async () => {
        const tiempo = await get(`SELECT actividad_id, legajo_mecanico FROM tiempos_actividad WHERE id = ?`, [id]);
        if (!tiempo) throw new Error('Registro de tiempo no encontrado');

        await run(`UPDATE tiempos_actividad SET inicio = ?, fin = ? WHERE id = ?`, [inicio, fin, id]);

        const sesiones = await all(`SELECT inicio, fin FROM tiempos_actividad WHERE actividad_id = ? AND legajo_mecanico = ? AND fin IS NOT NULL`, [tiempo.actividad_id, tiempo.legajo_mecanico]);
        let totalHorasReal = 0;
        for (const s of sesiones) {
            const start = new Date(s.inicio + 'Z');
            const end = new Date(s.fin + 'Z');
            if (end > start) totalHorasReal += (end - start) / 3600000;
        }

        if (tiempo.legajo_mecanico) {
            await run(`UPDATE actividad_mecanicos SET tiempo_real = ? WHERE actividad_id = ? AND legajo_mecanico = ?`, [totalHorasReal, tiempo.actividad_id, tiempo.legajo_mecanico]);
        }

        await sincronizarEstadoActividad(tiempo.actividad_id);
        const actividad = await get(`SELECT ot FROM actividades WHERE id = ?`, [tiempo.actividad_id]);
        if (actividad) await recalcularTiempoEmpleado(actividad.ot);
    });
    return { status: 'Tiempo actualizado y recalculado correctamente' };
}

// POR MECÁNICO: cada integrante del equipo tiene su propio play/pausa/finalizar,
// totalmente independiente del resto.
async function cambiarEstadoMiembro(id, { nuevo_estado, motivo, legajo_mecanico, es_auxiliar, fecha_estimada, nota_espera }) {
    if (!legajo_mecanico) {
        const error = new Error('Falta indicar qué mecánico está operando la tarea');
        error.status = 400;
        throw error;
    }

    await withTransaction(async () => {
        const actividad = await get(`SELECT * FROM actividades WHERE id = ?`, [id]);
        if (!actividad) throw new Error('Actividad no encontrada');

        const miEquipo = await get(`SELECT * FROM actividad_mecanicos WHERE actividad_id = ? AND legajo_mecanico = ?`, [id, legajo_mecanico]);
        if (!miEquipo) throw new Error('Este mecánico no forma parte del equipo asignado a esta tarea');

        if (nuevo_estado === 'Finalizada' && actividad.ot === '0000' && actividad.es_rutina) {
            throw new Error('Las tareas rutinarias no se cierran: quedan siempre disponibles para operar.');
        }

        // Mecánico auxiliar: solo se evalúa al finalizar y solo si el cliente envió el flag
        // (si no viene, no se toca nada: el flujo anterior queda idéntico).
        // Reglas: tiene que haber al menos OTRO mecánico en la actividad que NO sea
        // auxiliar, porque alguien tiene que escribir el aporte de la reparación.
        if (nuevo_estado === 'Finalizada' && es_auxiliar !== undefined && es_auxiliar !== null) {
            const marcar = es_auxiliar === true || es_auxiliar === 1 || es_auxiliar === '1';
            if (marcar) {
                const otros = await get(
                    `SELECT COUNT(*) AS n FROM actividad_mecanicos WHERE actividad_id = ? AND legajo_mecanico != ? AND es_auxiliar = 0`,
                    [id, legajo_mecanico]
                );
                if (!otros || otros.n < 1) {
                    const error = new Error('Solo podés marcarte como auxiliar si hay otro mecánico en la actividad que escriba el aporte.');
                    error.status = 400;
                    throw error;
                }
            }
            await run(`UPDATE actividad_mecanicos SET es_auxiliar = ? WHERE actividad_id = ? AND legajo_mecanico = ?`, [marcar ? 1 : 0, id, legajo_mecanico]);
        }

        if (nuevo_estado === 'En Curso') {
            const otrasEnCurso = await all(`
                SELECT am.actividad_id AS id, a.ot FROM actividad_mecanicos am
                JOIN actividades a ON a.id = am.actividad_id
                WHERE am.legajo_mecanico = ? AND am.estado = 'En Curso' AND am.actividad_id != ?
            `, [legajo_mecanico, id]);

            for (const otra of otrasEnCurso) {
                const sesion = await get(`SELECT id, inicio FROM tiempos_actividad WHERE actividad_id = ? AND legajo_mecanico = ? AND fin IS NULL ORDER BY id DESC LIMIT 1`, [otra.id, legajo_mecanico]);
                if (sesion) {
                    const horas = horasDesde(sesion.inicio);
                    await run(`UPDATE tiempos_actividad SET fin = CURRENT_TIMESTAMP WHERE id = ?`, [sesion.id]);
                    await run(`UPDATE actividad_mecanicos SET tiempo_real = tiempo_real + ?, estado = 'Pausada', auto_pausa = 0 WHERE actividad_id = ? AND legajo_mecanico = ?`, [horas, otra.id, legajo_mecanico]);
                    await sincronizarEstadoActividad(otra.id);
                }
            }

            await run(`INSERT INTO tiempos_actividad (actividad_id, legajo_mecanico, inicio) VALUES (?, ?, CURRENT_TIMESTAMP)`, [id, legajo_mecanico]);
            await run(`UPDATE actividad_mecanicos SET estado = 'En Curso', auto_pausa = 0 WHERE actividad_id = ? AND legajo_mecanico = ?`, [id, legajo_mecanico]);

        } else if (nuevo_estado === 'Pausada' || nuevo_estado === 'Finalizada') {
            const sesion = await get(`SELECT id, inicio FROM tiempos_actividad WHERE actividad_id = ? AND legajo_mecanico = ? AND fin IS NULL ORDER BY id DESC LIMIT 1`, [id, legajo_mecanico]);
            if (sesion) {
                const horas = horasDesde(sesion.inicio);
                await run(`UPDATE tiempos_actividad SET fin = CURRENT_TIMESTAMP WHERE id = ?`, [sesion.id]);
                await run(`UPDATE actividad_mecanicos SET tiempo_real = tiempo_real + ? WHERE actividad_id = ? AND legajo_mecanico = ?`, [horas, id, legajo_mecanico]);
            }
            await run(`UPDATE actividad_mecanicos SET estado = ?, auto_pausa = 0 WHERE actividad_id = ? AND legajo_mecanico = ?`, [nuevo_estado, id, legajo_mecanico]);

            if (nuevo_estado === 'Pausada' && (motivo === 'Espera de Repuestos' || motivo === 'Trabajos de Terceros')) {
                await cambiarEstado(actividad.ot, motivo);
                if (fecha_estimada) await require('../../services/ot-esperas.service').registrarFechaSiEsperaExterna(actividad.ot, fecha_estimada, nota_espera, miEquipo.legajo_mecanico, { yaEnTransaccion: true });
            }
        } else {
            throw new Error('Estado no soportado');
        }

        await sincronizarEstadoActividad(id);
        // FIX: este endpoint (play/pausa/finalizar por mecánico — el flujo más
        // usado del día a día) nunca recalculaba tiempo_empleado_horas de la OT.
        // Otros endpoints del mismo service (agregarTiempo, corregirTiempo,
        // eliminarTiempo, registrarAporte) sí lo hacen; a este le faltaba.
        // Detectado por tests/ordenes-actividades-flujo.test.js.
        await recalcularTiempoEmpleado(actividad.ot);
    });
    return { status: 'Estado actualizado' };
}

// Cierre manual desde el Jefe: para tareas internas EXTRAORDINARIAS que el
// mecánico se olvidó de cerrar. sincronizarEstadoActividad respeta el estado
// 'Cerrada por Jefe' como definitivo mientras nadie vuelva a poner algo en curso.
async function cerrarPorJefe(id) {
    await withTransaction(async () => {
        const actividad = await get(`SELECT * FROM actividades WHERE id = ?`, [id]);
        if (!actividad) throw new Error('Actividad no encontrada');
        if (actividad.ot !== '0000') throw new Error('Este cierre manual es solo para tareas internas');
        if (actividad.es_rutina) throw new Error('Las tareas rutinarias no se cierran: quedan siempre disponibles para operar.');

        const equipo = await all(`SELECT legajo_mecanico, estado FROM actividad_mecanicos WHERE actividad_id = ?`, [id]);
        for (const miembro of equipo) {
            if (miembro.estado === 'En Curso') {
                const sesion = await get(`SELECT id, inicio FROM tiempos_actividad WHERE actividad_id = ? AND legajo_mecanico = ? AND fin IS NULL ORDER BY id DESC LIMIT 1`, [id, miembro.legajo_mecanico]);
                if (sesion) {
                    const horas = horasDesde(sesion.inicio);
                    await run(`UPDATE tiempos_actividad SET fin = CURRENT_TIMESTAMP WHERE id = ?`, [sesion.id]);
                    await run(`UPDATE actividad_mecanicos SET tiempo_real = tiempo_real + ? WHERE actividad_id = ? AND legajo_mecanico = ?`, [horas, id, miembro.legajo_mecanico]);
                }
            }
            await run(`UPDATE actividad_mecanicos SET estado = 'Finalizada' WHERE actividad_id = ? AND legajo_mecanico = ?`, [id, miembro.legajo_mecanico]);
        }

        await run(`UPDATE actividades SET estado = 'Cerrada por Jefe' WHERE id = ?`, [id]);
        await sincronizarEstadoActividad(id);
    });
    return { status: 'Tarea interna cerrada' };
}

// Un mecánico escribe/actualiza su propio aporte sin necesariamente cambiar de estado.
async function guardarInforme(id, { legajo_mecanico, informe }) {
    if (!legajo_mecanico) {
        const error = new Error('Falta indicar el mecánico');
        error.status = 400;
        throw error;
    }
    const miEquipo = await get(`SELECT * FROM actividad_mecanicos WHERE actividad_id = ? AND legajo_mecanico = ?`, [id, legajo_mecanico]);
    if (!miEquipo) throw new Error('Este mecánico no forma parte del equipo asignado a esta tarea');
    await run(`UPDATE actividad_mecanicos SET informe = ? WHERE actividad_id = ? AND legajo_mecanico = ?`, [informe, id, legajo_mecanico]);
    return { status: 'Informe guardado' };
}

async function eliminar(id) {
    await withTransaction(async () => {
        const act = await get(`SELECT ot FROM actividades WHERE id = ?`, [id]);
        await run(`DELETE FROM tiempos_actividad WHERE actividad_id = ?`, [id]);
        await run(`DELETE FROM actividades WHERE id = ?`, [id]);
        if (act) {
            await recalcularTiempoEmpleado(act.ot);
            await sincronizarEstadoOT(act.ot);
        }
    });
    return { status: 'Actividad eliminada' };
}

// am.estado es el estado personal del mecánico. Se le sigue mostrando una tarea
// mientras SU parte no esté Finalizada, incluso si un compañero ya cerró la tarea entera.
async function listarPorMecanico(legajo) {
    return all(`
        SELECT a.*, 
               am.estado AS mi_estado, am.tiempo_real AS mi_tiempo_real, am.informe AS mi_informe,
               am.es_auxiliar AS soy_auxiliar,
               (SELECT COUNT(*) FROM actividad_mecanicos am3 WHERE am3.actividad_id = a.id AND am3.legajo_mecanico != am.legajo_mecanico AND am3.es_auxiliar = 0) AS otros_no_auxiliares,
               (SELECT ta.inicio FROM tiempos_actividad ta WHERE ta.actividad_id = a.id AND ta.legajo_mecanico = am.legajo_mecanico AND ta.fin IS NULL ORDER BY ta.id DESC LIMIT 1) AS mi_sesion_inicio,
               o.patente, o.fecha_apertura, o.estado_actual AS estado_ot, u.unidad, c.nombre AS cliente,
               (SELECT GROUP_CONCAT(l.nombre, ', ') FROM actividad_mecanicos am2 JOIN legajos l ON am2.legajo_mecanico = l.legajo WHERE am2.actividad_id = a.id) AS equipo
        FROM actividad_mecanicos am
        JOIN actividades a ON a.id = am.actividad_id
        JOIN ordenes o ON a.ot = o.ot
        JOIN unidades u ON o.patente = u.patente
        JOIN clientes c ON u.cliente_id = c.id
        WHERE am.legajo_mecanico = ? AND am.estado != 'Finalizada'
        ORDER BY o.fecha_apertura, a.id
    `, [legajo]);
}

// Vista del jefe de taller: qué está haciendo cada mecánico ahora (sesión abierta), qué tiene pendiente y cuántas horas lleva hoy.
// Estado: «trabajando» (tiene una tarea en marcha), «con_tareas» (pausado o sin arrancar, pero con tareas asignadas) o «libre».
async function equipo() {
    const personas = await all(`SELECT legajo, nombre, rol FROM legajos WHERE rol IN ('mecanico', 'jefe') ORDER BY nombre COLLATE NOCASE`);
    const abiertas = await all(`
        SELECT t.legajo_mecanico AS legajo, t.inicio, a.id AS actividad_id, a.ot, a.descripcion, a.tiempo_estimado, o.patente, u.unidad
        FROM tiempos_actividad t
        JOIN actividades a ON a.id = t.actividad_id
        JOIN ordenes o ON o.ot = a.ot
        LEFT JOIN unidades u ON u.patente = o.patente
        WHERE t.fin IS NULL AND t.legajo_mecanico IS NOT NULL
        ORDER BY t.id DESC`);
    const pendientes = await all(`
        SELECT am.legajo_mecanico AS legajo, am.estado AS mi_estado, a.id AS actividad_id, a.ot, a.descripcion, a.tiempo_estimado, a.es_rutina, o.patente, u.unidad
        FROM actividad_mecanicos am
        JOIN actividades a ON a.id = am.actividad_id
        JOIN ordenes o ON o.ot = a.ot
        LEFT JOIN unidades u ON u.patente = o.patente
        WHERE am.estado != 'Finalizada' AND COALESCE(o.anulada, 0) = 0 AND o.estado_actual != 'Finalizada'
        ORDER BY o.fecha_apertura, a.id`);
    const hoy = await all(`
        SELECT legajo_mecanico AS legajo, COALESCE(SUM((julianday(COALESCE(fin, CURRENT_TIMESTAMP)) - julianday(inicio)) * 24), 0) AS horas
        FROM tiempos_actividad
        WHERE legajo_mecanico IS NOT NULL AND date(inicio, 'localtime') = date('now', 'localtime')
        GROUP BY legajo_mecanico`);
    const horasHoy = new Map(hoy.map(h => [h.legajo, Math.round(h.horas * 100) / 100]));
    const mecanicos = personas.map(p => {
        const ahora = abiertas.find(a => a.legajo === p.legajo) || null;
        const mias = pendientes.filter(x => x.legajo === p.legajo && !(x.ot === '0000' && x.es_rutina));
        const estado = ahora ? 'trabajando' : (mias.length ? 'con_tareas' : 'libre');
        return {
            legajo: p.legajo, nombre: p.nombre, rol: p.rol, estado,
            ahora: ahora && { actividad_id: ahora.actividad_id, ot: ahora.ot, descripcion: ahora.descripcion, patente: ahora.patente, unidad: ahora.unidad, desde: ahora.inicio, horas_estimadas: ahora.tiempo_estimado },
            pendientes: mias.filter(x => !ahora || x.actividad_id !== ahora.actividad_id).map(x => ({ actividad_id: x.actividad_id, ot: x.ot, descripcion: x.descripcion, patente: x.patente, unidad: x.unidad, estado: x.mi_estado, horas_estimadas: x.tiempo_estimado })),
            horas_hoy: horasHoy.get(p.legajo) || 0
        };
    });
    return { actualizado: new Date().toISOString(), mecanicos };
}

async function agregarTiempo(id, { inicio, fin, legajo_mecanico }) {
    if (!inicio) {
        const error = new Error('El inicio es obligatorio');
        error.status = 400;
        throw error;
    }
    await withTransaction(async () => {
        const actividad = await get(`SELECT ot FROM actividades WHERE id = ?`, [id]);
        if (!actividad) throw new Error('Actividad no encontrada');

        await run(`INSERT INTO tiempos_actividad (actividad_id, legajo_mecanico, inicio, fin) VALUES (?, ?, ?, ?)`, [id, legajo_mecanico || null, inicio, fin || null]);

        if (legajo_mecanico && fin) {
            const start = new Date(inicio + 'Z');
            const end = new Date(fin + 'Z');
            const horas = end > start ? (end - start) / 3600000 : 0;
            await run(`UPDATE actividad_mecanicos SET tiempo_real = tiempo_real + ? WHERE actividad_id = ? AND legajo_mecanico = ?`, [horas, id, legajo_mecanico]);
            await sincronizarEstadoActividad(id);
        }
        await recalcularTiempoEmpleado(actividad.ot);
    });
    return { status: 'Tiempo agregado' };
}

async function eliminarTiempo(id) {
    await withTransaction(async () => {
        const tiempo = await get(`SELECT actividad_id, legajo_mecanico, inicio, fin FROM tiempos_actividad WHERE id = ?`, [id]);
        if (!tiempo) throw new Error('Registro de tiempo no encontrado');

        const actividad = await get(`SELECT ot FROM actividades WHERE id = ?`, [tiempo.actividad_id]);
        await run(`DELETE FROM tiempos_actividad WHERE id = ?`, [id]);

        if (tiempo.legajo_mecanico && tiempo.fin) {
            const start = new Date(tiempo.inicio + 'Z');
            const end = new Date(tiempo.fin + 'Z');
            const horas = end > start ? (end - start) / 3600000 : 0;
            await run(`UPDATE actividad_mecanicos SET tiempo_real = MAX(0, tiempo_real - ?) WHERE actividad_id = ? AND legajo_mecanico = ?`, [horas, tiempo.actividad_id, tiempo.legajo_mecanico]);
            await sincronizarEstadoActividad(tiempo.actividad_id);
        }

        if (actividad) await recalcularTiempoEmpleado(actividad.ot);
    });
    return { status: 'Tiempo eliminado' };
}

async function actualizar(id, { legajos_mecanicos, descripcion, tiempo_estimado, tiempo_real, fecha_inicio, fecha_fin, clase_servicio, srt_id, es_servicio }) {
    await withTransaction(async () => {
        const actividad = await get(`SELECT ot FROM actividades WHERE id = ?`, [id]);
        if (!actividad) throw new Error('Actividad no encontrada');

        await run(
            `UPDATE actividades 
             SET descripcion = ?, tiempo_estimado = ?,
                 fecha_inicio = COALESCE(NULLIF(?, ''), fecha_inicio),
                 fecha_fin = COALESCE(NULLIF(?, ''), fecha_fin)
             WHERE id = ?`,
            [descripcion, tiempo_estimado, fecha_inicio, fecha_fin, id]
        );
        // Completar el SRT después: la tarea se crea "en criollo" para que el mecánico arranque y la operación
        // del catálogo se vincula más tarde (o se corrige). El tiempo y la descripción los decide quien edita.
        if (srt_id !== undefined && srt_id !== null && srt_id !== '') {
            const op = await get(`SELECT id FROM srt_operaciones WHERE id = ?`, [Number(srt_id)]);
            if (!op) { const e = new Error('La operación SRT no existe.'); e.status = 400; throw e; }
            await run(`UPDATE actividades SET srt_id = ? WHERE id = ?`, [op.id, id]);
            if (es_servicio !== undefined) await run(`UPDATE srt_operaciones SET es_servicio = ? WHERE id = ?`, [es_servicio ? 1 : 0, op.id]);
        }
        if (clase_servicio !== undefined && clase_servicio !== null && clase_servicio !== '') {
            const actual = await get(`SELECT srt_id FROM actividades WHERE id = ?`, [id]);
            const { clase } = await resolverClase(clase_servicio, actual && actual.srt_id);
            await run(`UPDATE actividades SET clase_servicio = ? WHERE id = ?`, [clase, id]);
        }

        if (legajos_mecanicos && legajos_mecanicos.length > 0) {
            const actuales = (await all(`SELECT legajo_mecanico FROM actividad_mecanicos WHERE actividad_id = ?`, [id])).map(r => r.legajo_mecanico);
            const aAgregar = legajos_mecanicos.filter(l => !actuales.includes(l));
            const aQuitar = actuales.filter(l => !legajos_mecanicos.includes(l));

            for (const legajo of aQuitar) {
                await run(`DELETE FROM actividad_mecanicos WHERE actividad_id = ? AND legajo_mecanico = ?`, [id, legajo]);
            }
            for (const legajo of aAgregar) {
                await run(`INSERT INTO actividad_mecanicos (actividad_id, legajo_mecanico, estado, tiempo_real) VALUES (?, ?, 'Asignada', 0)`, [id, legajo]);
                await run(`INSERT INTO asignaciones (ot, legajo_mecanico) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM asignaciones WHERE ot = ? AND legajo_mecanico = ?)`, [actividad.ot, legajo, actividad.ot, legajo]);
            }

            await run(`UPDATE actividades SET legajo_mecanico = ? WHERE id = ?`, [legajos_mecanicos[0], id]);

            // Siempre tiene que quedar al menos un mecánico NO auxiliar (el que escribe el
            // aporte). Si el cambio de equipo dejó solo auxiliares (ej. se quitó al otro), se limpia.
            const sinAux = await get(`SELECT COUNT(*) AS n FROM actividad_mecanicos WHERE actividad_id = ? AND es_auxiliar = 0`, [id]);
            if (!sinAux || sinAux.n === 0) {
                await run(`UPDATE actividad_mecanicos SET es_auxiliar = 0 WHERE actividad_id = ?`, [id]);
            }

            if (tiempo_real !== undefined && tiempo_real !== null && !Number.isNaN(Number(tiempo_real))) {
                const rep = legajos_mecanicos[0];
                const otros = await get(`SELECT COALESCE(SUM(tiempo_real),0) AS s FROM actividad_mecanicos WHERE actividad_id = ? AND legajo_mecanico != ?`, [id, rep]);
                const nuevoRepTiempo = Math.max(0, Number(tiempo_real) - (otros.s || 0));
                await run(`UPDATE actividad_mecanicos SET tiempo_real = ? WHERE actividad_id = ? AND legajo_mecanico = ?`, [nuevoRepTiempo, id, rep]);
            }
        }

        await sincronizarEstadoActividad(id);
        await recalcularTiempoEmpleado(actividad.ot);
    });
    return { status: 'Actividad actualizada' };
}

module.exports = {
    asignarAOrden, corregirTiempo, cambiarEstadoMiembro, cerrarPorJefe, guardarInforme,
    eliminar, listarPorMecanico, agregarTiempo, eliminarTiempo, actualizar, equipo
};
