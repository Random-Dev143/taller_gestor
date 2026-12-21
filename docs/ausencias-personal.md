# Ausencias del personal (vacaciones, licencias, francos)

**Equipo → Legajos → Ausencia…** (mecánicos y jefes de taller; permiso `ausencia_justificar` o `legajo_gestionar`).
Se elige el motivo (Vacaciones, Licencia, Enfermedad, Franco o Permiso) y el período *desde – hasta*. Se cargan solo los días de trabajo:
no cuentan domingos, feriados ni sábados sin atención, y los días que ya tenían una excepción se respetan.

Mientras dura la ausencia la persona **no suma horas disponibles** en la capacidad de turnos y órdenes, y **no se le exigen horas** en el rendimiento.
Usa la misma tabla de excepciones que ya existía (`excepciones_mecanicos`), por lo que no hay migración.
La lista de legajos muestra «Vacaciones hasta dd/mm» si está ausente, o «desde dd/mm» si es futura. Cada período se puede **cancelar** desde la misma ventana.
Cada carga o cancelación queda en la bitácora de auditoría.
