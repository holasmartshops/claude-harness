// Hook PostToolUse: tope de contexto con handoff a una sesión nueva en otra terminal.
// Solo actúa en la sesión registrada en .claude/harness.local.json (la escribe autoactivar.mjs en cada SessionStart, o /harness:activar).
import fs from 'node:fs'; import path from 'node:path'; import { spawn, execSync, execFileSync } from 'node:child_process'; import { randomUUID } from 'node:crypto';
let LOG = null;
const log = m => LOG && fs.appendFileSync(LOG, `${new Date().toISOString()} ${m}\n`);
const out = o => console.log(JSON.stringify(o));
const head = cwd => { try { return execSync('git rev-parse HEAD', { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; } };

// Programas sobreescribibles para tests; valor '["node","fake.mjs"]' = comando + args previos.
const prog = (v, d) => { const x = process.env[v] || d; return x.startsWith('[') ? JSON.parse(x) : [x]; };
const run = (v, d, args, timeout) => { const [c, ...pre] = prog(v, d); return execFileSync(c, [...pre, ...args], { timeout, stdio: ['ignore', 'pipe', 'pipe'] }).toString(); };
// Herdr: abre la sesión nueva como tab en el mismo space. true = listo; false = caer a wt.exe.
const herdrTab = (j, st, next, model, effort, prompt) => {
  try {
    const id = process.env.HC_TERMINAL_ID;
    const space = JSON.parse(run('HARNESS_HC', 'hc', ['get', id, '--json'], 5000)).labels?.['herdr.space'];
    if (typeof space !== 'string' || !space) throw new Error('sin herdr.space');
    const argv = JSON.stringify(['claude', '--session-id', next, '--model', model, '--effort', effort, prompt]);
    const args = ['do', 'tab.new', '--space', space, '--folder', j.cwd, '--name', `Continúa (gen ${st.gen + 1})`, '--argv', argv];
    if (process.env.HARNESS_DRY_RUN) { log(`-> (dry-run) herdr-app ${JSON.stringify(args)}`); return true; }
    const o = run('HARNESS_HERDR_APP', 'herdr-app', args, 15000);
    if (/"error"/.test(o)) throw new Error(`herdr-app: ${o.trim().slice(0, 200)}`);
    log(`-> tab herdr abierto en ${space}`); return true;
  } catch (e) { log(`-> herdr falló (${String(e.message).split('\n')[0]}): uso wt.exe`); return false; }
};

let s = ''; process.stdin.on('data', d => s += d).on('end', () => {
  const j = JSON.parse(s);
  if (j.agent_id) return;                                    // subagente: trae session_id y transcript_path de la sesión padre; medirlo le pediría a él el handoff de la padre
  const stPath = path.join(j.cwd, '.claude', 'harness.local.json');
  if (!fs.existsSync(stPath)) return;                        // freno 3: sin archivo de estado, el plugin no hace nada
  LOG = path.join(j.cwd, '.claude', 'harness.log');
  const st = JSON.parse(fs.readFileSync(stPath, 'utf8').replace(/^﻿/, ''));
  if (st.halted) return;                                     // detenido por un freno: espera a /harness:activar
  if (st.session !== j.session_id) return;                   // solo la sesión activada (o la que recibió el handoff)
  const save = () => fs.writeFileSync(stPath, JSON.stringify(st, null, 2));
  st.gen ??= 1;

  const totals = []; let lastModel = null;                   // modelo de la última respuesta: la sesión nueva lo hereda
  for (const l of fs.readFileSync(j.transcript_path, 'utf8').split('\n')) {
    try { const o = JSON.parse(l); const u = o.message?.usage, m = o.message?.model;
      if (o.type === 'assistant' && !o.isSidechain && /^claude-/.test(m ?? '')) lastModel = m;   // ignora "<synthetic>"
      if (o.type === 'assistant' && u) totals.push((u.input_tokens||0)+(u.cache_read_input_tokens||0)+(u.cache_creation_input_tokens||0)); } catch {}
  }
  if (!totals.length) return;
  const cur = totals.at(-1), limit = st.limit ?? (st.extra ? totals[0] + st.extra : 250000);
  log(`gen=${st.gen} session=${j.session_id.slice(0,8)} ctx=${cur} limit=${limit} requested=${!!st.requestedAt}`);
  const handoff = path.join(j.cwd, 'HANDOFF.md');

  if (!st.requestedAt && cur > limit) {
    // 0.8.3: sin freno de generaciones ni de "sin commits" (el usuario lo pidió el 2026-12-09): el relevo sigue siempre.
    st.requestedAt = Date.now(); save(); log('-> pido handoff');
    return out({ decision: 'block', reason:
      `LIMITE DE CONTEXTO: ${cur} tokens (limite ${limit}). Deja la tarea donde está. Haz commit de lo hecho solo si las reglas del workspace lo permiten sin confirmación; si piden OK, no hagas commit. Escribe HANDOFF.md en ${j.cwd} con: objetivo, qué está hecho, archivos y los siguientes pasos exactos. Después no hagas nada más.` });
  }
  if (st.requestedAt && fs.existsSync(handoff) && fs.statSync(handoff).mtimeMs > st.requestedAt) {
    const prompt = 'Lee HANDOFF.md y continua el trabajo desde ahi.'.replace(/;/g, '\\;');   // wt usa ; como separador
    const next = randomUUID();                               // solo esta sesión nueva hereda el turno
    const model = st.model ?? lastModel ?? 'claude-sonnet-5-5', effort = st.effort ?? 'high';
    if (process.env.HC_TERMINAL_ID && herdrTab(j, st, next, model, effort, prompt)) { /* abierto en Herdr */ }
    else if (process.env.HARNESS_DRY_RUN) log(`-> (dry-run) abriria: claude --session-id ${next} --model ${model} "${prompt}"`);
    else {
      // Sin las variables CLAUDE* heredadas: con CLAUDE_CODE_CHILD_SESSION la sesión nueva no guarda transcript.
      const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('CLAUDE')));
      spawn('wt.exe', ['-d', j.cwd, 'cmd', '/k', 'claude', '--session-id', next,
        '--model', model, '--effort', effort, prompt], { env, detached: true, stdio: 'ignore' }).unref();
    }
    st.gen += 1; st.session = next; st.startHead = head(j.cwd); st.requestedAt = null; save();
    log('-> handoff escrito: abro sesion nueva y detengo esta');
    return out({ continue: false, stopReason: 'Handoff escrito; sesión nueva abierta en otra ventana.' });
  }
});
