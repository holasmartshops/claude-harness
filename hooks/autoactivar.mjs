// Hook SessionStart (0.8.3): el harness queda activo en todas las sesiones, sin /harness:activar.
// Registra la sesión que arranca en .claude/harness.local.json de su carpeta. Si el archivo ya apunta a esta
// sesión (la abrió el relevo de contexto.mjs con --session-id), no toca nada para no perder el estado del relevo.
// Apagar: HARNESS_OFF=1 (global) o "auto": false en el harness.local.json de la carpeta.
import fs from 'node:fs'; import path from 'node:path'; import { execSync } from 'node:child_process';
if (process.env.HARNESS_OFF === '1') process.exit(0);
let s = ''; process.stdin.on('data', d => s += d).on('end', () => {
  let j; try { j = JSON.parse(s); } catch { return; }
  if (!j.session_id || !j.cwd || j.agent_id) return;
  const dir = path.join(j.cwd, '.claude'), file = path.join(dir, 'harness.local.json');
  let st = {}; try { st = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch {}
  if (st.auto === false) return;
  if (st.session === j.session_id && !st.halted) return;       // sesión del relevo: ya está registrada
  let head = null; try { head = execSync('git rev-parse HEAD', { cwd: j.cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}
  const keep = Object.fromEntries(['limit', 'model', 'effort', 'auto'].filter(k => st[k] !== undefined).map(k => [k, st[k]]));
  const nuevo = { ...keep, session: j.session_id, gen: st.session ? (st.gen ?? 1) : 1, startHead: head };
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(nuevo, null, 2));
    fs.appendFileSync(path.join(dir, 'harness.log'), `${new Date().toISOString()} autoactivar ${j.source ?? ''} session=${j.session_id.slice(0, 8)}\n`);
  } catch {}
});
