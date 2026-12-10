// Prueba del modo Herdr de compacta.mjs con un hc falso (HARNESS_HC) y HOME temporal. Uso: node plugins/harness/tests/herdr-clear.test.mjs
// Nunca llama al hc real: HARNESS_HC apunta a un script que registra argumentos, y herdr-core se quita del PATH.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import assert from 'node:assert/strict';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.resolve(AQUI, '../hooks/compacta.mjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-herdr-'));
const HOME = path.join(TMP, 'home'), ROOT = path.join(TMP, 'proyecto'), HCLOG = path.join(TMP, 'hc.log');
fs.mkdirSync(HOME, { recursive: true }); fs.mkdirSync(ROOT, { recursive: true });
const FAKE = path.join(TMP, 'hc-falso.mjs');
fs.writeFileSync(FAKE, `import fs from 'node:fs'; const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(HCLOG)}, a.join(' ') + '\\n');
const est = ${JSON.stringify(path.join(TMP, 'estado.txt'))}; const s = fs.existsSync(est) ? fs.readFileSync(est, 'utf8').trim() : 'idle';
const lee = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
if (a[0] === 'get') process.stdout.write(JSON.stringify({ address: a[1], state: 'live', status: { app: 'claude-code', state: s }, records: lee(${JSON.stringify(path.join(TMP, 'records.json'))}, {}) }));
if (a[0] === 'ls') process.stdout.write(JSON.stringify({ hidden_finished: 0, terminals: lee(${JSON.stringify(path.join(TMP, 'hijas.json'))}, []) }));\n`);
const ponRecords = o => fs.writeFileSync(path.join(TMP, 'records.json'), JSON.stringify(o));
const ponHijas = a => fs.writeFileSync(path.join(TMP, 'hijas.json'), JSON.stringify(a));
const ESTADO = path.join(TMP, 'estado.txt'), ponEstado = s => fs.writeFileSync(ESTADO, s);

const DIR = path.join(HOME, '.claude', 'harness');
const cwdKey = cwd => crypto.createHash('sha1').update(path.resolve(cwd).toLowerCase()).digest('hex').slice(0, 16);
const PEND = path.join(DIR, 'pending', `${cwdKey(ROOT)}.json`), HANDOFF = path.join(ROOT, 'HANDOFF.md');
const TRANS = path.join(TMP, 't.jsonl'); fs.writeFileSync(TRANS, '');
const SID = 'sesion-prueba-0001', ST = path.join(DIR, 'state', `${SID}.json`);
const PATH = process.env.PATH.split(path.delimiter).filter(p => !/herdr/i.test(p)).join(path.delimiter);
const env = hc => { const e = { ...process.env, HOME, USERPROFILE: HOME, PATH, HARNESS_HC: FAKE, CLAUDE_PROJECT_DIR: ROOT };
  delete e.HARNESS_OFF; if (hc) e.HC_TERMINAL_ID = hc; else delete e.HC_TERMINAL_ID; return e; };
const hook = (file, j, hc) => spawnSync(process.execPath, [file, ...[]], { input: JSON.stringify({ session_id: SID, transcript_path: TRANS, cwd: ROOT, ...j }), env: env(hc), encoding: 'utf8' }).stdout;
const hcLog = () => fs.existsSync(HCLOG) ? fs.readFileSync(HCLOG, 'utf8') : '';
const cLog = () => { try { return fs.readFileSync(path.join(DIR, 'compacta.log'), 'utf8'); } catch { return ''; } };
const hasta = async (f, ms, msg) => { for (const fin = Date.now() + ms; Date.now() < fin; await new Promise(r => setTimeout(r, 100))) if (f()) return; throw new Error(`timeout: ${msg}`); };

assert.equal(execFileSync(process.execPath, ['-e', 'process.stdout.write(require("os").homedir())'], { env: env(), encoding: 'utf8' }), HOME, 'os.homedir() no respeta HOME/USERPROFILE');
const preparar = () => {   // estado como lo deja PostToolUse al pedir el handoff, y el handoff ya escrito por el modelo
  fs.rmSync(DIR, { recursive: true, force: true }); fs.rmSync(HCLOG, { force: true }); fs.rmSync(ESTADO, { force: true });
  const at = Date.now() - 5000;
  fs.mkdirSync(path.dirname(ST), { recursive: true });
  fs.writeFileSync(ST, JSON.stringify({ offset: 0, compactions: 1, ctx: 300000, root: ROOT, handoff: HANDOFF, requestedCtx: 300000, requestedAt: at }));
  fs.mkdirSync(path.dirname(PEND), { recursive: true });
  fs.writeFileSync(PEND, JSON.stringify({ handoff: HANDOFF, from: SID, cwd: ROOT, at }));
  fs.writeFileSync(HANDOFF, '# handoff de prueba\n');
};

// (b) sin HC_TERMINAL_ID: Stop no llama a hc y el texto de instrucciones es igual al original (HEAD)
preparar();
hook(HOOK, { hook_event_name: 'Stop' }, null);
await new Promise(r => setTimeout(r, 1500));
assert.equal(hcLog(), '', 'Stop sin Herdr llamó a hc'); assert.ok(!/herdr-clear/.test(cLog()), 'Stop sin Herdr lanzó watcher');
const pedir = file => { fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(path.dirname(ST), { recursive: true });
  fs.writeFileSync(ST, JSON.stringify({ offset: 0, compactions: 1, ctx: 300000, handoffAt: 1000 }));
  return JSON.parse(hook(file, { hook_event_name: 'PostToolUse', tool_name: 'Bash' }, null)).reason; };
const rNuevo = pedir(HOOK);
assert.ok(!/Herdr/.test(rNuevo) && /Escribe \/clear y luego 'sigue'/.test(rNuevo), 'sin Herdr las instrucciones deben pedir /clear a mano y no mencionar Herdr');
const rHerdr = (fs.rmSync(DIR, { recursive: true, force: true }), fs.mkdirSync(path.dirname(ST), { recursive: true }),
  fs.writeFileSync(ST, JSON.stringify({ offset: 0, compactions: 1, ctx: 300000, handoffAt: 1000 })),
  JSON.parse(hook(HOOK, { hook_event_name: 'PostToolUse', tool_name: 'Bash' }, 'tTEST')).reason);
assert.ok(/Herdr limpiará/.test(rHerdr) && !/Escribe \/clear/.test(rHerdr), 'instrucciones en Herdr');
console.log('(b) ok: sin Herdr no hay llamadas a hc; instrucciones piden /clear a mano');

// (a) con HC_TERMINAL_ID=tTEST: Stop lanza el watcher -> get, send /clear; al borrar el pendiente -> send sigue
preparar();
hook(HOOK, { hook_event_name: 'Stop' }, 'tTEST');
await hasta(() => /send tTEST \/clear/.test(hcLog()), 10000, 'no llegó /clear');
// (c) segundo Stop mientras el watcher espera: no lanza otro
hook(HOOK, { hook_event_name: 'Stop' }, 'tTEST');
await new Promise(r => setTimeout(r, 1500));
assert.ok(!/sigue/.test(hcLog()), 'mandó sigue antes de consumir el pendiente');
fs.rmSync(PEND);   // lo que hace SessionStart(clear)
await hasta(() => /send tTEST sigue/.test(hcLog()), 10000, 'no llegó sigue');
await new Promise(r => setTimeout(r, 1000));
const lineas = hcLog().trim().split('\n');
console.log('hc falso recibió:\n  ' + lineas.join('\n  '));
assert.equal(lineas[0], 'get tTEST --json');
assert.deepEqual(lineas.filter(l => l.startsWith('send')), ['send tTEST /clear', 'send tTEST sigue']);
console.log('(a) ok: get -> send /clear -> send sigue contra tTEST');
assert.equal((cLog().match(/lanza herdr-clear/g) || []).length, 1, 'se lanzó más de un watcher');
console.log('(c) ok: el segundo Stop no lanzó otro watcher');

// (d) terminal "working" tras el Stop (subagente de fondo pendiente): no teclea; al quedar libre 3 s, manda /clear
preparar(); ponEstado('working');
hook(HOOK, { hook_event_name: 'Stop' }, 'tTEST');
await new Promise(r => setTimeout(r, 4000));
assert.ok(!/send/.test(hcLog()), 'tecleó con la terminal ocupada');
ponEstado('idle'); const libreDesde = Date.now();
await hasta(() => /send tTEST \/clear/.test(hcLog()), 10000, 'no llegó /clear tras liberarse');
assert.ok(Date.now() - libreDesde >= 2000, 'mandó /clear sin esperar 3 s libre');
fs.rmSync(PEND); await hasta(() => /send tTEST sigue/.test(hcLog()), 10000, 'no llegó sigue');
console.log('(d) ok: espera mientras está ocupada y limpia cuando queda libre');

// (e) /clear a mano mientras espera ocupada: el pendiente desaparece y el watcher no teclea nada
preparar(); ponEstado('working');
hook(HOOK, { hook_event_name: 'Stop' }, 'tTEST');
await new Promise(r => setTimeout(r, 2000));
fs.rmSync(PEND); ponEstado('idle');
await hasta(() => /ya se consumió/.test(cLog()), 5000, 'el watcher no notó el pendiente consumido');
await new Promise(r => setTimeout(r, 1500));
assert.ok(!/send/.test(hcLog()), 'tecleó tras un /clear a mano');
console.log('(e) ok: /clear a mano durante la espera -> no teclea nada');

// (f) terminal idle pero con un subagente de fondo trabajando (records): no teclea hasta que el record termine
preparar(); ponEstado('idle'); ponRecords({ a1: { app: 'claude-code', state: 'working', title: 'worker T1' } });
hook(HOOK, { hook_event_name: 'Stop' }, 'tTEST');
await new Promise(r => setTimeout(r, 4500));
assert.ok(!/send/.test(hcLog()), 'tecleó con un record working');
ponRecords({ a1: { app: 'claude-code', state: 'done', title: 'worker T1' } });
await hasta(() => /send tTEST \/clear/.test(hcLog()), 10000, 'no llegó /clear tras terminar el record');
fs.rmSync(PEND); await hasta(() => /send tTEST sigue/.test(hcLog()), 10000, 'no llegó sigue');
ponRecords({});
console.log('(f) ok: espera a los subagentes de fondo (records) aunque la terminal esté idle');

// (g) terminal idle con una hija Neon viva (hc run --bg, parent tTEST): no teclea hasta que la hija termine; hijas de otro padre no cuentan
preparar(); ponEstado('idle');
ponHijas([{ address: 't9', name: 'neon-T3', parent: 'tTEST', state: 'live' }, { address: 't8', name: 'otro', parent: 'tOTRO', state: 'live' }]);
hook(HOOK, { hook_event_name: 'Stop' }, 'tTEST');
await new Promise(r => setTimeout(r, 4500));
assert.ok(!/send/.test(hcLog()), 'tecleó con una hija viva');
assert.ok(/espera: hijas vivas t9$/m.test(cLog()), 'no registró la hija como motivo');
ponHijas([{ address: 't9', name: 'neon-T3', parent: 'tTEST', state: 'exited', exit_code: 0 }, { address: 't8', name: 'otro', parent: 'tOTRO', state: 'live' }]);
await hasta(() => /send tTEST \/clear/.test(hcLog()), 10000, 'no llegó /clear tras salir la hija');
fs.rmSync(PEND); await hasta(() => /send tTEST sigue/.test(hcLog()), 10000, 'no llegó sigue');
ponHijas([]);
console.log('(g) ok: espera a las hijas Neon vivas; las de otra terminal no cuentan');

// (h) re-petición a ms de escribir el handoff (6-dic): requestedAt > mtime, pero mtime > firstRequestedAt -> Stop sí lanza
preparar();
{ const s = JSON.parse(fs.readFileSync(ST, 'utf8')); s.firstRequestedAt = s.requestedAt; s.requestedAt = Date.now() + 2000; fs.writeFileSync(ST, JSON.stringify(s)); }
hook(HOOK, { hook_event_name: 'Stop' }, 'tTEST');
await hasta(() => /send tTEST \/clear/.test(hcLog()), 10000, 'no lanzó tras una re-petición posterior al handoff');
fs.rmSync(PEND); await hasta(() => /send tTEST sigue/.test(hcLog()), 10000, 'no llegó sigue');
console.log('(h) ok: el handoff de la primera petición vale aunque llegue una re-petición');

// (i) dos watchers en la misma terminal: el viejo se retira y solo se teclea un /clear
preparar(); ponEstado('working');
const lanza = () => spawnSync(process.execPath, ['-e', `require('child_process').spawn(process.execPath, [${JSON.stringify(HOOK)}, '--herdr-clear', 'tTEST', ${JSON.stringify(PEND)}], { detached: true, stdio: 'ignore' }).unref()`], { env: env('tTEST') });
lanza(); await new Promise(r => setTimeout(r, 1500)); lanza(); await new Promise(r => setTimeout(r, 1500));
ponEstado('idle');
await hasta(() => /se retira/.test(cLog()), 10000, 'el watcher viejo no se retiró');
await hasta(() => /send tTEST \/clear/.test(hcLog()), 10000, 'no llegó /clear');
await new Promise(r => setTimeout(r, 2000));
assert.equal((hcLog().match(/send tTEST \/clear/g) || []).length, 1, 'se tecleó /clear más de una vez');
fs.rmSync(PEND); await hasta(() => /send tTEST sigue/.test(hcLog()), 10000, 'no llegó sigue');
console.log('(i) ok: un solo watcher por terminal');

// (j) tope por defecto = la ventana: 250000 con CLAUDE_CODE_AUTO_COMPACT_WINDOW=250000
{ const e = { ...env(null), CLAUDE_CODE_AUTO_COMPACT_WINDOW: '250000' }; delete e.HARNESS_WINDOW; delete e.HARNESS_HANDOFF_AT;
  const corre = ctx => { fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(path.dirname(ST), { recursive: true });
    fs.writeFileSync(ST, JSON.stringify({ offset: 0, compactions: 1, ctx }));
    return spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ session_id: SID, transcript_path: TRANS, cwd: ROOT, hook_event_name: 'PostToolUse', tool_name: 'Bash' }), env: e, encoding: 'utf8' }).stdout; };
  assert.equal(corre(240000), '', 'pidió handoff antes de 250k'); assert.match(corre(250001), /tope 250000/, 'no pidió handoff pasando 250k'); }
console.log('(j) ok: el handoff se pide al pasar 250k, no a 200k');

console.log('compacta.log:\n  ' + cLog().trim().split('\n').join('\n  '));
fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
