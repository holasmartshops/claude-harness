---
description: "Activa el harness (tope de contexto + handoff) solo en esta sesión"
argument-hint: "[--limit N] [--max-gen N]"
allowed-tools: ["Bash(node:*)"]
hide-from-slash-command-tool: "true"
---

```!
node "${CLAUDE_PLUGIN_ROOT}/scripts/activar.mjs" $ARGUMENTS
```

Informa al usuario el resultado de arriba en una línea y no hagas nada más.
