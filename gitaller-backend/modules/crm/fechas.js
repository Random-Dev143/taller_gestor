'use strict';
// Fechas del CRM. La base guarda UTC "YYYY-MM-DD HH:MM:SS"; los días de llamada son fechas locales "YYYY-MM-DD".
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hoy = () => iso(new Date());
const deIso = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d, 12); };
const sumarDias = (s, n) => { const d = deIso(s); d.setDate(d.getDate() + n); return iso(d); };
const sumarMeses = (s, n) => {
    const d = deIso(s); const dia = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    const ult = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(dia, ult)); return iso(d);
};
const diasEntre = (a, b) => Math.round((deIso(b) - deIso(a)) / 86400000);
// "2026-05-01 13:00:00" (UTC) → fecha local; con horas se desplaza antes de pasar a local.
const utcALocal = (s, horas = 0) => {
    if (!s) return null;
    const d = new Date(String(s).replace(' ', 'T') + (String(s).includes('T') || String(s).endsWith('Z') ? '' : 'Z'));
    if (Number.isNaN(d.getTime())) return String(s).slice(0, 10);
    d.setTime(d.getTime() + horas * 3600000);
    return iso(d);
};
const soloKm = (v) => { const n = parseInt(String(v == null ? '' : v).replace(/\D/g, ''), 10); return Number.isFinite(n) && n > 0 && n < 5000000 ? n : null; };
const falla = (status, mensaje) => Object.assign(new Error(mensaje), { status });
const texto = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
module.exports = { iso, hoy, deIso, sumarDias, sumarMeses, diasEntre, utcALocal, soloKm, falla, texto };
