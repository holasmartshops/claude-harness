---
description: "Activa el harness (tope de contexto + handoff) solo en esta sesión"
argument-hint: "[--limit N] [--max-gen N]"
allowed-tools: ["Bash(node:*)"]
hide-from-slash-command-tool: "true"
---

```!
node "${CLAUDE_PLUGIN_ROOT}/scripts/activar.mjs" $ARGUMENTS
```

Informa al usuario el resultado de arriba en una línea, incluido el aviso de la skill `harness:orquestador-agentes` para trabajar con agentes por separado. Activar el harness no detiene la conversación: si había una tarea en curso, sigue con ella en el mismo turno; si no, espera la siguiente instrucción.
