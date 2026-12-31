<template>
  <div id="app">
    <router-view />
    <ToastContainer />
    <SessionExpiryModal />
    <ModalCausa />
    <BloqueoInactividad />
    <VisorPdf />
  </div>
</template>

<script setup>
import ToastContainer from './components/common/ToastContainer.vue';
import SessionExpiryModal from './components/common/SessionExpiryModal.vue';
import ModalCausa from './components/common/ModalCausa.vue';
import BloqueoInactividad from './components/common/BloqueoInactividad.vue';
import VisorPdf from './components/common/VisorPdf.vue';
import { onMounted } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { check } from '@tauri-apps/plugin-updater';
import { relaunch, exit } from '@tauri-apps/plugin-process';
import { useConfigStore } from './stores/useConfigStore';
import { useApi } from './composables/useApi'; 
import { useToast } from './composables/useToast'; 

const configStore = useConfigStore();
const { API_BASE, fetchJSON } = useApi(); 
const toast = useToast(); 

// Cierre de la app ────────────────────────────────────────────────
// Con onCloseRequested se cancela el cierre normal (preventDefault) para poder hacer el
// checkpoint antes. Por eso la ventana hay que cerrarla "a mano": destroy() necesita el permiso
// `core:window:allow-destroy` en src-tauri/capabilities/default.json (sin él, la X queda muerta).
// Si aun así fallara, exit() (permiso `process:default`) cierra la app entera y Rust detiene el backend.
let cerrando = false;
const cerrarVentana = async () => {
  try {
    await getCurrentWindow().destroy();
  } catch (err) {
    console.error('destroy() falló, se cierra con exit():', err);
    try {
      await exit(0);
    } catch (err2) {
      console.error('exit() también falló:', err2);
      cerrando = false; // que un nuevo clic en la X pueda reintentar
    }
  }
};

onMounted(async () => {
  const temaGuardado = localStorage.getItem('theme');
  if (temaGuardado === 'dark') {
    document.documentElement.classList.add('dark-theme');
  }

  const isTauri = window.__TAURI_INTERNALS__ !== undefined;
  const modo = localStorage.getItem('app_modo');

  // --- MOSTRAR VERSIÓN INSTALADA EN EL TÍTULO ---
  if (isTauri) {
    try {
      const version = await getVersion();
      await getCurrentWindow().setTitle(`GITaller v${version}`);
    } catch (err) {
      console.error('No se pudo obtener/setear la versión en el título:', err);
    }
  }

  // --- CHEQUEO DE ACTUALIZACIONES VISUAL ---
  if (isTauri) {
    try {
      const update = await check();
      if (update) {
        // Alerta visual de que el proceso arrancó
        toast.info(`Descargando actualización v${update.version}... No cierre la aplicación.`, 10000);
        
        await update.downloadAndInstall((event) => {
          switch (event.event) {
            case 'Started':
              console.log(`Descargando actualización (${event.data.contentLength} bytes)...`);
              break;
            case 'Progress':
              console.log(`Progreso: ${event.data.chunkLength} bytes`);
              break;
            case 'Finished':
              console.log('Descarga finalizada, instalando...');
              break;
          }
        });
        
        // Alerta visual de éxito y reinicio
        toast.success('Actualización instalada. Reiniciando en 3 segundos...', 3000);
        setTimeout(async () => {
          await relaunch();
        }, 3000);

      } else {
        console.log('No hay actualizaciones disponibles.');
      }
    } catch (err) {
      // Capturamos cualquier fallo silencioso (firma inválida, red caída, etc.) y lo mostramos en pantalla
      toast.error(`Error al actualizar: ${err.message || err}`, 15000);
      console.error('Error detallado al chequear actualizaciones:', err);
    }
  }

  if (isTauri && modo === 'servidor') {
    try {
      await invoke('start_server');
    } catch (e) {
      console.error('Error al iniciar el servidor de fondo:', e);
    }

    // NOTA: la defensa PRINCIPAL contra un WAL gigante ya no depende de
    // este momento — el backend hace un checkpoint (PRAGMA
    // wal_checkpoint) solo, cada 3 minutos, sin importar cómo se cierre
    // la app (ver server.js, CHECKPOINT_PERIODICO_MS). Así que perder
    // este intento de acá abajo, en el peor caso, cuesta como máximo un
    // par de minutos de WAL sin volcar — nunca "enorme".
    //
    // Esto de acá es solo un intento best-effort de capturar también los
    // últimos segundos antes de cerrar. Con un timeout REAL (AbortController,
    // que corta la petición de verdad, no solo "deja de esperar" — la
    // versión anterior con Promise.race dejaba el pedido viajando de
    // fondo igual) y corto (2s), para que bajo ninguna circunstancia
    // pueda impedir que la ventana cierre. destroy() SIEMPRE se llama en
    // el finally, pase lo que pase con el fetch.
    getCurrentWindow().onCloseRequested(async (event) => {
      event.preventDefault();
      // Un segundo clic en la X mientras ya se está cerrando no debe lanzar otro checkpoint.
      if (cerrando) return;
      cerrando = true;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      try {
        await fetchJSON('/sistema/checkpoint-seguro', { method: 'POST', signal: controller.signal });
      } catch (err) {
        // Llega acá tanto si el pedido falló como si se canceló por el
        // timeout — en cualquier caso, se sigue cerrando igual.
        console.warn('Checkpoint de cierre no se pudo confirmar (se sigue cerrando igual, el checkpoint periódico ya cubre esto):', err);
      } finally {
        clearTimeout(timeoutId);
        await cerrarVentana();
      }
    });

    // --- PERRO GUARDIÁN (Watchdog) DINÁMICO ---
    setInterval(async () => {
      if (cerrando) return; // cerrando la app: no revivir el backend
      try {
        const pingUrl = API_BASE.replace('/api', '/status'); 
        
        const res = await fetch(pingUrl, { cache: 'no-store' });
        if (!res.ok) throw new Error('Servidor responde con error');
      } catch (err) {
        console.warn('Backend no responde. Intentando revivir el subproceso...');
        try {
          await invoke('start_server');
        } catch (invokeErr) {
          console.error('No se pudo revivir el backend:', invokeErr);
        }
      }
    }, 8000);
  }

  // --- CARGA DE CONFIGURACIÓN CON BACKOFF ---
  let intentos = 0;
  const intentarCargar = async () => {
    await configStore.cargarConfig();

    if (configStore.config.nombre_taller === 'Cargando...') {
      intentos++;
      const espera = Math.min(500 * intentos, 3000);
      setTimeout(intentarCargar, espera);
    }
  };

  intentarCargar();
});
</script>