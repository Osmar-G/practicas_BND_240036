'use strict';

/**
 * Valida la sintaxis de todos los archivos JavaScript del proyecto sin
 * ejecutarlos ni requerir conexiones a base de datos.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const IGNORE = new Set(['node_modules', '.git', 'coverage', 'dist']);
const EXTRA = ['.json'];

function walk(dir, collected = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, collected);
    else collected.push(full);
  }
  return collected;
}

const files = walk(ROOT).filter((file) => file.endsWith('.js') || EXTRA.some((ext) => file.endsWith(ext)));
const failures = [];
let checked = 0;

for (const file of files) {
  const relative = path.relative(ROOT, file);
  try {
    const source = fs.readFileSync(file, 'utf8');
    if (file.endsWith('.json')) {
      JSON.parse(source);
    } else {
      // node --check respeta el package.json del directorio (type: module) y
      // detecta si el archivo usa CommonJS o ESM.
      const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
      if (result.status !== 0) {
        const message = (result.stderr || result.stdout || 'Error de sintaxis').trim().split('\n').slice(-1)[0];
        throw new Error(message);
      }
    }
    checked += 1;
  } catch (error) {
    failures.push({ file: relative, message: error.message });
  }
}

console.log(`Archivos revisados: ${checked}`);
console.log(`Archivos con error: ${failures.length}`);
for (const failure of failures) {
  console.error(`- ${failure.file}: ${failure.message}`);
}

if (failures.length) process.exit(1);
