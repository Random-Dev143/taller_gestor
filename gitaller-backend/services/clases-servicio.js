'use strict';
// Clases de servicio de una tarea. La métrica de servicios en plazo cuenta, por defecto, solo las
// de CUENTAN_EN_METRICA (se puede cambiar en Configuración).
const CLASES = ['ligero', 'regular', 'pesado', 'electrico'];
const ETIQUETAS = { ligero: 'Ligeros', regular: 'Regular', pesado: 'Pesado', electrico: 'Reparación eléctrica' };
const CUENTAN_EN_METRICA = ['ligero'];
const DEFECTO = 'ligero';

const normalizar = (v) => {
    const s = String(v == null ? '' : v).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (s === 'ligeros') return 'ligero';
    if (s === 'reparacion electrica' || s === 'electrica' || s === 'electricos') return 'electrico';
    return CLASES.includes(s) ? s : null;
};

// 'ligero,regular' -> ['ligero','regular'] (ignora lo inválido; si queda vacío, el valor por defecto)
const listaDeClases = (v) => {
    const arr = (Array.isArray(v) ? v : String(v == null ? '' : v).split(',')).map(normalizar).filter(Boolean);
    const u = [...new Set(arr)];
    return u.length ? u : [...CUENTAN_EN_METRICA];
};

module.exports = { listaDeClases, CLASES, ETIQUETAS, CUENTAN_EN_METRICA, DEFECTO, normalizar };
