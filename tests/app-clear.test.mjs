// Prueba del flujo de la app de escritorio en compacta.mjs con HOME temporal. Uso: node plugins/harness/tests/app-clear.test.mjs
// La app limpia con /clear abriendo una sesión nueva (SessionStart "startup") cuyo transcript está vacío al arrancar;
// el transcript se escribe hasta que termina el UserPromptSubmit del primer mensaje: ese "sigue" decide; después, la línea derived-from.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import assert from 'node:assert/strict';

const HOOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../hooks/compacta.mjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-app-'));
const HOME = path.join(TMP, 'home'), ROOT = path.join(TMP, 'proyecto');
fs.mkdirSync(HOME, { recursive: true }); fs.mkdirSync(ROOT, { recursive: true });
const DIR = path.join(HOME, '.claude', 'harness');
const cwdKey = cwd => crypto.createHash('sha1').update(path.resolve(cwd).toLowerCase()).digest('hex').slice(0, 16);
const PEND = path.join(DIR, 'pending', `${cwdKey(ROOT)}.json`), HANDOFF = path.join(ROOT, 'HANDOFF.md');
const VIEJA = 'aaaaaaaa-vieja', NUEVA = 'bbbbbbbb-nueva', TRANS = path.join(TMP, 'nueva.jsonl');
const env = { ...process.env, HOME, USERPROFILE: HOME, CLAUDE_PROJECT_DIR: ROOT }; delete env.HARNESS_OFF; delete env.HC_TERMINAL_ID;
const entrada = j => JSON.stringify({ session_id: NUEVA, transcript_path: TRANS, cwd: ROOT, ...j });
const hook = j => spawnSync(process.execPath, [HOOK], { input: entrada(j), env, encoding: 'utf8' }).stdout;
const derivada = de => JSON.stringify({ type: 'derived-from', v: 1, sessionId: NUEVA, sessions: [{ type: 'claude_code_session', id: de, via: 'clear' }] }) + '\n';
const preparar = () => {
  fs.rmSync(DIR, { recursive: true, force: true }); fs.writeFileSync(TRANS, '');
  fs.mkdirSync(path.dirname(PEND), { recursive: true });
  fs.writeFileSync(PEND, JSON.stringify({ handoff: HANDOFF, from: VIEJA, cwd: ROOT, at: Date.now() - 5000 }));
  fs.writeFileSync(HANDOFF, '# handoff de prueba\nSiguiente paso: X\n');
};

// (a) SessionStart(startup) con transcript vacío: no entrega ni consume el pendiente
preparar();
assert.equal(hook({ hook_event_name: 'SessionStart', source: 'startup' }), '');
assert.ok(fs.existsSync(PEND) && fs.existsSync(HANDOFF), 'SessionStart consumió el pendiente');
console.log('(a) ok: SessionStart con transcript vacío no consume el pendiente');

// (b) primer mensaje con derived-from de la sesión vieja: entrega el handoff, archiva y borra el pendiente
fs.writeFileSync(TRANS, derivada(VIEJA));
const o = JSON.parse(hook({ hook_event_name: 'UserPromptSubmit', prompt: 'sigue' }));
assert.equal(o.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
assert.ok(/Siguiente paso: X/.test(o.hookSpecificOutput.additionalContext));
assert.ok(!fs.existsSync(PEND) && !fs.existsSync(HANDOFF), 'no se consumió el pendiente');
assert.equal(fs.readdirSync(path.join(DIR, 'handoffs')).length, 1);
assert.equal(hook({ hook_event_name: 'UserPromptSubmit', prompt: 'otra' }), '', 'segundo mensaje volvió a inyectar');
console.log('(b) ok: UserPromptSubmit entrega el handoff una sola vez');

// (c) sesión derivada de otra sesión: no recibe el handoff
preparar(); fs.writeFileSync(TRANS, derivada('cccccccc-otra'));
assert.equal(hook({ hook_event_name: 'UserPromptSubmit', prompt: 'hola' }), '');
assert.ok(fs.existsSync(PEND), 'otra sesión consumió el pendiente');
console.log('(c) ok: una sesión que no viene del /clear de la vieja no lo recibe');

// (d) primer mensaje en la app: el transcript aún no existe en disco. "sigue" lo recibe; otro texto no, y la sesión vieja tampoco
preparar(); fs.rmSync(TRANS);
assert.equal(hook({ hook_event_name: 'UserPromptSubmit', prompt: 'hola' }), '', 'primer mensaje "hola" recibió el handoff');
assert.equal(hook({ hook_event_name: 'UserPromptSubmit', prompt: 'sigue', session_id: VIEJA }), '', 'la sesión vieja recibió su handoff');
assert.ok(fs.existsSync(PEND), 'se consumió el pendiente antes de tiempo');
assert.ok(/Siguiente paso: X/.test(JSON.parse(hook({ hook_event_name: 'UserPromptSubmit', prompt: 'sigue' })).hookSpecificOutput.additionalContext));
assert.ok(!fs.existsSync(PEND), 'no se consumió el pendiente');
console.log('(d) ok: primer mensaje "sigue" sin transcript recibe el handoff; "hola" y la sesión vieja no');

// (e) CLI /clear (SessionStart source "clear") sigue entregando por SessionStart
preparar();
assert.equal(JSON.parse(hook({ hook_event_name: 'SessionStart', source: 'clear' })).hookSpecificOutput.hookEventName, 'SessionStart');
console.log('(e) ok: /clear del CLI entrega en SessionStart');

// (f) instrucciones en modo auto: sin start_session ni clear_session, piden /clear al usuario
const ST = path.join(DIR, 'state', `${NUEVA}.json`);
const pedir = pm => { fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(path.dirname(ST), { recursive: true });
  fs.writeFileSync(ST, JSON.stringify({ offset: 0, compactions: 1, ctx: 300000, handoffAt: 1000 }));
  return JSON.parse(hook({ hook_event_name: 'PostToolUse', tool_name: 'Bash', ...(pm ? { permission_mode: pm } : {}) })).reason; };
const rAuto = pedir('auto'), rDef = pedir('default');
assert.ok(/Escribe \/clear y luego 'sigue'/.test(rAuto) && !/initiation "user_asked"/.test(rAuto), 'instrucciones en auto');
assert.ok(/initiation "user_asked"/.test(rDef), 'fuera de auto se perdió start_session');
console.log('(f) ok: en modo auto va directo a archivo + /clear; fuera de auto conserva start_session');

// (g) PreToolUse: el plugin permite start_session solo para el handoff que pidió y nunca en modo auto; archive_session no
const pre = (tool, pm, input = {}) => { const s = hook({ hook_event_name: 'PreToolUse', tool_name: tool, permission_mode: pm, tool_input: input });
  return s ? JSON.parse(s).hookSpecificOutput.permissionDecision : 'nada'; };
const START = 'mcp__ccd_session__start_session', ARCHIVE = 'mcp__ccd_session_mgmt__archive_session';
const estado = o => { fs.mkdirSync(path.dirname(ST), { recursive: true }); fs.writeFileSync(ST, JSON.stringify(o)); };
estado({ offset: 0, compactions: 1, ctx: 0 });
assert.equal(pre(START, 'acceptEdits'), 'nada', 'permitió start_session sin handoff pedido');
estado({ offset: 0, compactions: 1, ctx: 0, requestedAt: Date.now() });
assert.equal(pre(START, 'auto'), 'nada', 'permitió start_session en modo auto');
assert.equal(pre(START, 'acceptEdits'), 'allow');
assert.equal(pre(ARCHIVE, 'acceptEdits', { session_id: 'self' }), 'nada', 'permitió archive_session');
console.log('(g) ok: PreToolUse permite start_session solo en el handoff y fuera de modo auto; archive nunca');

// (h) tras start_session la app reanuda la sesión vieja con el aviso de la nueva: UserPromptSubmit lo bloquea; lo del usuario pasa
estado({ offset: 0, compactions: 1, ctx: 0, requestedAt: Date.now() });
hook({ hook_event_name: 'PostToolUse', tool_name: START, permission_mode: 'acceptEdits', tool_input: { prompt: 'handoff' },
  tool_response: [{ type: 'text', text: 'Started session "Continúa: x" (session_id: local_abc-123, name: x). It runs on its own' }] });
const ups = prompt => { const s = hook({ hook_event_name: 'UserPromptSubmit', prompt }); return s ? JSON.parse(s).decision ?? 'otro' : 'nada'; };
assert.equal(ups('<system-reminder>\nThe session "Continúa: x" you started (local_abc-123) finished a turn. Its Claude Code session is z.'), 'block');
assert.equal(ups('oye, ¿cómo va?'), 'nada', 'bloqueó un mensaje del usuario');
estado({ offset: 0, compactions: 1, ctx: 0 });   // sin relevo: los avisos pasan normal
assert.equal(ups('<system-reminder>\nThe session "Otra" you started (local_zzz) finished a turn.'), 'nada', 'bloqueó avisos en una sesión sin relevo');
estado({ offset: 0, compactions: 1, ctx: 0, relevo: 'local_abc-123' });
console.log('(h) ok: la sesión vieja no procesa los avisos de la nueva; los mensajes del usuario y las sesiones sin relevo pasan');

// (i) tareas de fondo vivas: PreToolUse deja pasar start_session y agrega su lista al prompt; un texto que solo cita el formato no cuenta
const linea = o => JSON.stringify(o) + '\n';
const lanza = (id, texto) => linea({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { run_in_background: true } }] } })
  + linea({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: texto }] } });
const avisa = (id, status) => linea({ type: 'queue-operation', operation: 'enqueue', content: `<task-notification>\n<task-id>${id}</task-id>\n<tool-use-id>t</tool-use-id>\n<status>${status}</status>\n<summary>x</summary>\n</task-notification>` });
const SALIDA = 'C:\\Temp\\tasks\\bsrv.output';
fs.writeFileSync(TRANS, lanza('u1', [{ type: 'text', text: 'Async agent launched successfully.\nagentId: a123 (internal ID)\noutput_file: C:\\Temp\\tasks\\a123.output' }])
  + lanza('u2', `Command running in background with ID: bsrv. Output is being written to: ${SALIDA}. You will be notified`)
  + lanza('u3', 'grep salió: "Command running in background with ID: bfalso" en otro archivo'));
estado({ offset: 0, compactions: 1, ctx: 0, requestedAt: Date.now() });
const preR = () => { const s = hook({ hook_event_name: 'PreToolUse', tool_name: START, permission_mode: 'acceptEdits', tool_input: { prompt: 'HANDOFF', title: 't' } }); return s ? JSON.parse(s).hookSpecificOutput : {}; };
let r = preR();
assert.equal(r.permissionDecision, 'allow', 'negó start_session con tareas vivas');
const pr = r.updatedInput?.prompt ?? '';
assert.ok(pr.startsWith('HANDOFF') && pr.includes('subagente a123 -> C:\\Temp\\tasks\\a123.output') && pr.includes(`comando bsrv -> ${SALIDA}`) && !/bfalso/.test(pr), pr);
assert.equal(r.updatedInput.title, 't', 'updatedInput perdió los demás campos');
fs.appendFileSync(TRANS, avisa('a123', 'completed') + avisa('bsrv', 'killed'));
r = preR(); assert.equal(r.permissionDecision, 'allow'); assert.equal(r.updatedInput, undefined, 'agregó tareas que ya avisaron');
console.log('(i) ok: con tareas de fondo vivas deja pasar start_session y agrega al prompt su lista con la ruta de salida');

// (j) tras el relevo, cualquier aviso automático (task-notification, system-reminder) se bloquea en la vieja; el usuario pasa
estado({ offset: 0, compactions: 1, ctx: 0, relevo: 'local_abc-123' });
assert.equal(ups('<task-notification>\n<task-id>a999</task-id>\n<status>completed</status>\n</task-notification>'), 'block');
assert.equal(ups('<system-reminder>\nThe session "Otra" you started (local_zzz) finished a turn.'), 'block');
assert.equal(ups('revisa <task-notification> en el log'), 'nada', 'bloqueó un mensaje del usuario que lo menciona');
console.log('(j) ok: tras el relevo la vieja bloquea todos los avisos automáticos');

// (k) /clear con una tarea de fondo viva en la sesión vieja: la sesión limpia recibe el aviso con la ruta de su salida
preparar(); const VIEJO_T = path.join(TMP, 'vieja.jsonl');
fs.writeFileSync(VIEJO_T, lanza('u2', `Command running in background with ID: bsrv. Output is being written to: ${SALIDA}. You will be notified`));
fs.writeFileSync(PEND, JSON.stringify({ ...JSON.parse(fs.readFileSync(PEND, 'utf8')), transcript: VIEJO_T }));
fs.writeFileSync(TRANS, derivada(VIEJA));
const ctxK = JSON.parse(hook({ hook_event_name: 'UserPromptSubmit', prompt: 'sigue' })).hookSpecificOutput.additionalContext;
assert.ok(ctxK.includes('1 tareas en segundo plano') && ctxK.includes(`comando bsrv -> ${SALIDA}`), ctxK.slice(-400));
console.log('(k) ok: la sesión limpia sabe qué tareas de fondo dejó la anterior y dónde está su salida');

// (l) el pendiente que escribe PostToolUse guarda el transcript de la sesión vieja
fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(path.dirname(ST), { recursive: true });
fs.writeFileSync(ST, JSON.stringify({ offset: 0, compactions: 1, ctx: 300000, handoffAt: 1000 }));
hook({ hook_event_name: 'PostToolUse', tool_name: 'Bash', permission_mode: 'acceptEdits' });
assert.equal(JSON.parse(fs.readFileSync(path.join(DIR, 'pending', fs.readdirSync(path.join(DIR, 'pending'))[0]), 'utf8')).transcript, TRANS);
console.log('(l) ok: el pendiente apunta al transcript de la sesión que pidió el handoff');

// (m) turno abierto por un aviso: las instrucciones piden la tarjeta own_initiative; la tarjeta (sin session_id) no suelta el pendiente
assert.ok(/initiation "own_initiative"/.test(pedir('acceptEdits')), 'falta la tarjeta own_initiative en las instrucciones');
const PENDM = path.join(DIR, 'pending', fs.readdirSync(path.join(DIR, 'pending'))[0]);
hook({ hook_event_name: 'PostToolUse', tool_name: START, permission_mode: 'acceptEdits', tool_input: { prompt: 'handoff', initiation: 'own_initiative' },
  tool_response: [{ type: 'text', text: 'Proposed "Continúa: x" as a card (task_id: task_9). It waits until the user starts it.' }] });
assert.ok(fs.existsSync(PENDM), 'la tarjeta soltó el pendiente');
assert.equal(JSON.parse(fs.readFileSync(ST, 'utf8')).relevo, undefined, 'la tarjeta marcó relevo');
console.log('(m) ok: la tarjeta own_initiative no suelta el pendiente ni marca relevo');

fs.rmSync(TMP, { recursive: true, force: true });
console.log('todo ok');
