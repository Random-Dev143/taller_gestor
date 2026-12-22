'use strict';
// Tipos de servicio de la OT (los 13 de docs/dev-2/DEFINICIONES.md). Se guardan como clave neutra en ordenes.tipo_servicio;
// la etiqueta de "cargo fábrica" usa el nombre de marca configurado (vacío = neutro). Ver migración 028.
const TIPOS = [
    { clave: 'pre_entrega_fabrica', categoria: 'pre_entrega', etiqueta: 'Pre-entrega cargo fábrica', marca: 'Pre-entrega cargo {marca}', pre_entrega: true, garantia_inicio: true, periodico: true },
    { clave: 'pre_entrega_interno', categoria: 'pre_entrega', etiqueta: 'Pre-entrega cargo interno', pre_entrega: true, periodico: true },
    { clave: 'reparacion_garantia', categoria: 'reparacion', etiqueta: 'Reparación en garantía' },
    { clave: 'servicio_m0', categoria: 'servicio', etiqueta: 'Servicio M0', periodico: true },
    { clave: 'servicio_m1', categoria: 'servicio', etiqueta: 'Servicio M1', periodico: true },
    { clave: 'servicio_m2', categoria: 'servicio', etiqueta: 'Servicio M2', periodico: true },
    { clave: 'servicio_m3', categoria: 'servicio', etiqueta: 'Servicio M3', periodico: true },
    { clave: 'servicio_m12', categoria: 'servicio', etiqueta: 'Servicio M12', periodico: true },
    { clave: 'reparacion_cliente', categoria: 'reparacion', etiqueta: 'Reparación cargo cliente' },
    { clave: 'garantia_propia', categoria: 'reparacion', etiqueta: 'Garantía propia del taller' },
    { clave: 'otros_interno', categoria: 'otros', etiqueta: 'Otros cargo interno' },
    { clave: 'chapa_cliente', categoria: 'chapa', etiqueta: 'Chapa y pintura cargo cliente' },
    { clave: 'chapa_garantia', categoria: 'chapa', etiqueta: 'Chapa y pintura garantía' }
];
const POR_CLAVE = Object.fromEntries(TIPOS.map(t => [t.clave, t]));

// Devuelve la clave válida, '' si viene vacío o lanza 400 si no existe.
function validar(valor) {
    const v = String(valor == null ? '' : valor).trim();
    if (!v) return '';
    if (!POR_CLAVE[v]) throw Object.assign(new Error('Tipo de servicio inválido.'), { status: 400 });
    return v;
}
const CATEGORIAS = { servicio: 'Servicios programados', pre_entrega: 'Pre-entrega', reparacion: 'Reparaciones', chapa: 'Chapa y pintura', otros: 'Otros' };
const categoriaDe = (c) => (POR_CLAVE[c] && POR_CLAVE[c].categoria) || 'otros';

// Lista de tipos de una OT: acepta un arreglo o texto separado por comas. Sin duplicados, valida cada uno (400 si no existe).
function validarLista(valor) {
    const arr = Array.isArray(valor) ? valor : String(valor == null ? '' : valor).split(',');
    return [...new Set(arr.map(validar).filter(Boolean))];
}
const lista = (marca = '') => TIPOS.map(t => ({
    clave: t.clave, categoria: t.categoria,
    etiqueta: t.marca && marca ? t.marca.replace('{marca}', marca) : t.etiqueta,
    pre_entrega: !!t.pre_entrega, periodico: !!t.periodico
}));
const clavesPeriodicas = () => TIPOS.filter(t => t.periodico).map(t => t.clave);
const clavesPreEntrega = () => TIPOS.filter(t => t.pre_entrega).map(t => t.clave);
const esPreEntrega = (c) => !!(POR_CLAVE[c] && POR_CLAVE[c].pre_entrega);
const iniciaGarantia = (c) => !!(POR_CLAVE[c] && POR_CLAVE[c].garantia_inicio);

module.exports = { TIPOS, CATEGORIAS, categoriaDe, validarLista, validar, lista, clavesPeriodicas, clavesPreEntrega, esPreEntrega, iniciaGarantia };
