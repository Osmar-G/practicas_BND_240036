'use strict';

/** Exporta la especificacion OpenAPI a openapi.json en la raiz del proyecto. */
const fs = require('fs');
const path = require('path');
const spec = require('../src/docs/openapi');

const target = path.resolve(__dirname, '..', 'openapi.json');
fs.writeFileSync(target, `${JSON.stringify(spec, null, 2)}\n`, 'utf8');
console.log(`OpenAPI exportado en ${target}`);
console.log(`Rutas documentadas: ${Object.keys(spec.paths).length}`);
