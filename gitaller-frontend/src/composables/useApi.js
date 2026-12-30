import { getRuntimePort } from '../runtimePort'
import { pedirCausa, codificarCausa } from './useCausa'
import { posicionActual, conservarScroll } from '../utils/scrollMemoria'
import { crearRastreador, guardarCorte } from '../utils/cortesConexion'

// Un solo rastreador para toda la app: los cortes se cuentan por equipo, no por cada pantalla que use useApi.
let reintento = null
const rastreador = crearRastreador({
    pantalla: () => `${window.location.pathname}${window.location.hash || ''}`,
    guardar: guardarCorte,
    enviar: (corte) => {
        // Avisa al backend cuando vuelve (sin pasar por fetchJSON para no entrar en bucle). Si no hay sesión, solo queda en este equipo.
        try {
            const t = localStorage.getItem('gitaller_token')
            if (t && window.__ULTIMA_API_BASE__) fetch(`${window.__ULTIMA_API_BASE__}/registro-backend/cliente`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }, body: JSON.stringify(corte) }).catch(() => {})
        } catch { /* nada */ }
    }
})

export function useApi() {
    // Detectamos si estamos corriendo dentro de la ventana de Tauri
    const isTauri = window.__TAURI_INTERNALS__ !== undefined;

    // Prioridad para resolver el puerto de la API:
    //   1. Puerto real descubierto en runtime (runtimePort.js), leído del
    //      archivo que escribe el backend al arrancar — refleja lo que el
    //      admin haya configurado en Configuración, sin recompilar el front.
    //   2. VITE_API_PORT, fijado en tiempo de build (dev, o acceso por
    //      navegador desde otros dispositivos de la red, que no pueden leer
    //      el filesystem del servidor).
    //   3. 5881, el default histórico de producción.
    const port = getRuntimePort() || import.meta.env.VITE_API_PORT || 5881;

    let defaultBase = '';
    
    if (isTauri) {
        // Es un ejecutable .exe (PC Servidor o PC Cliente)
        const modo = localStorage.getItem('app_modo');
        const ip = localStorage.getItem('server_ip');
        
        if (modo === 'cliente' && ip) {
            defaultBase = `http://${ip}:${port}/api`;
        } else {
            defaultBase = `http://127.0.0.1:${port}/api`;
        }
    } else {
        // Es un Navegador Web (TV o Celular entrando por red)
        defaultBase = `${window.location.protocol}//${window.location.hostname}:${port}/api`;
    }

    const API_BASE = import.meta.env.VITE_API_BASE || defaultBase;
    window.__ULTIMA_API_BASE__ = API_BASE;

    // AUTENTICACIÓN VÍA BEARER TOKEN:
    // Se reemplazaron las cookies de sesión por un token guardado en
    // localStorage, ya que la app se usa desde múltiples dispositivos en la
    // red (PC/Tauri, celulares, TV) y cada uno accede por una IP/origen
    // distinto. Con cookies, SameSite=None exige HTTPS real (Secure), lo
    // cual no es viable de sostener en varios dispositivos dentro de una LAN.
    const TOKEN_KEY = 'gitaller_token';
    const getToken = () => localStorage.getItem(TOKEN_KEY);
    const setToken = (token) => localStorage.setItem(TOKEN_KEY, token);
    const clearToken = () => localStorage.removeItem(TOKEN_KEY);

    const parseBody = async (res) => {
        const text = await res.text()
        if (!text) return null
        try {
            return JSON.parse(text)
        } catch {
            // El backend puede devolver HTML/texto plano en errores no controlados
            return { message: text }
        }
    }

    const fetchJSON = async (endpoint, options = {}) => {
        const esCambio = !!options.method && !['GET', 'HEAD'].includes(String(options.method).toUpperCase())
        const yAntes = esCambio ? posicionActual() : 0   // las listas recargan al guardar: se conserva el scroll (utils/scrollMemoria.js)
        const url = endpoint.startsWith('http') ? endpoint : `${API_BASE}${endpoint}`

        const token = getToken()
        const headers = {
            'Content-Type': 'application/json',
            ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
            ...(options.headers || {}),
        }

        let res
        try {
            res = await fetch(url, {
                cache: 'no-cache',
                ...options,
                headers,
            })
        } catch (networkErr) {
            // Se anota el corte y, mientras dure, se vuelve a probar cada 5 s para saber cuándo volvió (aunque nadie toque nada).
            rastreador.fallo(navigator.onLine === false ? 'El equipo no tiene red' : (networkErr && networkErr.message))
            if (!reintento) reintento = setInterval(() => {
                fetch(`${API_BASE.replace(/\/api$/, '')}/status`, { cache: 'no-store' }).then((r) => { if (r.ok) { rastreador.exito(); clearInterval(reintento); reintento = null } }).catch(() => {})
            }, 5000)
            // fetch lanza TypeError cuando no hay conexión con el servidor
            return Promise.reject({ error: 'No se pudo conectar con el servidor. Verifique la red o que el backend esté activo.' })
        }

        rastreador.exito()
        const body = await parseBody(res)

        // 428: la OT ya fue controlada y el servidor pide la causa del cambio. Se pregunta y se repite el pedido.
        if (res.status === 428 && body && body.requiere_causa && !(options.headers || {})['X-Causa']) {
            const causa = await pedirCausa(body.error, body.ot)
            if (causa) {
                return fetchJSON(endpoint, { ...options, headers: { ...(options.headers || {}), 'X-Causa': codificarCausa(causa) } })
            }
            return Promise.reject({ error: 'Cambio cancelado: no se indicó la causa.' })
        }

        if (!res.ok) {
            return Promise.reject(body || { error: `Error ${res.status}` })
        }

        if (esCambio) conservarScroll(yAntes)
        return body
    }

    return {
        fetchJSON,
        API_BASE,
        getToken,
        setToken,
        clearToken,
    }
}