# dev-2 · Cumplimiento y reemplazo de Octosis

Esta carpeta es el **acuerdo de trabajo** para llevar GITaller a los estándares del
*Recorrido por la Garantía* de IVECO (Ed. 1, 10-24) y, a largo plazo, reemplazar a Octosis.
Se escribió para que se pueda abrir la rama `dev-2` y seguir desarrollando otras funciones en
`dev` sin pisarse.

| Documento | Para qué sirve |
|---|---|
| [CONTRATO.md](CONTRATO.md) | Reglas técnicas: ramas, migraciones, carpetas, endpoints, permisos, qué se puede tocar y qué no. |
| [PLAN.md](PLAN.md) | Fases, entregables, criterios de aceptación, infraestructura, riesgos y decisiones pendientes. |
| [DEFINICIONES.md](DEFINICIONES.md) | Glosario y reglas de negocio confirmadas (RG, UT, prioridad, retorno, tipos de servicio…). |
| [REPUESTOS.md](REPUESTOS.md) | Análisis de la rama `repuestos` y cómo incorporarla a `dev`. |
| [diseno/OT_9660_borrador_diseno.pdf](diseno/OT_9660_borrador_diseno.pdf) | Borrador de la OT de ingreso (2 hojas), la Orden de Cierre y el Anexo de garantía. |

## Cómo se trabaja

1. `dev` sigue siendo producción y la rama de las funciones de siempre.
2. `dev-2` se crea desde `dev`: `git switch dev && git switch -c dev-2`.
3. Cada entrega de cumplimiento llega como **un parche** (`git apply`) sobre `dev-2`, ya verificado con sus tests.
4. Cuando una fase está probada, se fusiona `dev-2` en `dev` y se sube la versión (solo en `dev`).
5. Antes de cada entrega se trae lo nuevo de `dev` a `dev-2` con un merge (sin rebase).

> Alcance honesto: GITaller **no certifica** nada por sí mismo. La homologación como DMS la hace una
> empresa externa (ver `PLAN.md`, Fase 7). Este material interpreta el manual; lo ambiguo debe
> confirmarse con IVECO antes de construir encima.
