// db/migrations/031_encuesta_tres_preguntas.js
// La encuesta de satisfacción pasa a tener 3 preguntas (marca, unidad y concesionario), cada una con nota de 1 a 10.
//   · `nota` sigue siendo la nota del NPS interno y pasa a ser la del CONCESIONARIO (lo único que mide el NPS interno).
//   · nota_marca / nota_unidad / nota_concesionario guardan cada respuesta; nota_promedio es el promedio de las tres.
// Las respuestas anteriores (una sola nota) quedan con esas columnas en NULL. Idempotente.
async function up({ run, all }) {
    const cols = (await all(`PRAGMA table_info(encuestas_respuestas)`)).map(c => c.name);
    for (const c of ['nota_marca', 'nota_unidad', 'nota_concesionario']) {
        if (!cols.includes(c)) await run(`ALTER TABLE encuestas_respuestas ADD COLUMN ${c} INTEGER CHECK(${c} IS NULL OR ${c} BETWEEN 1 AND 10)`);
    }
    if (!cols.includes('nota_promedio')) await run(`ALTER TABLE encuestas_respuestas ADD COLUMN nota_promedio REAL`);
}
module.exports = { up };
