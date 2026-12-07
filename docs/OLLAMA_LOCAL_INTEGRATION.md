# FieldBase local Ollama integration

Workspace chat stays on this computer. OpenAI is used for that chat only when `AI_EXTERNAL_FALLBACK=true`. Other FieldBase features that already call OpenAI are unchanged.

## What changed

| File | Change |
| --- | --- |
| `src/lib/ollama-policy.js` | New. Loopback check and the explicit external-fallback flag. |
| `src/lib/ollama-supervisor.js` | New. Health check, start `ollama serve` if the API is down, load `LOCAL_AI_MODEL` (default `qwen2.5:3b`) with a prompt that contains no business data. |
| `src/lib/local-ai.js` | Now delegates to the supervisor. It does not call OpenAI. Previous copy: `backups/20261207-ollama-integration/local-ai.js`. |
| `src/lib/workspace-agent/operations-agent.js` | Tries the local model, restarts Ollama once on failure, and calls OpenAI only when `AI_EXTERNAL_FALLBACK=true`. Previous copy: `backups/20261207-ollama-integration/operations-agent.js`. |
| `instrumentation.js` | On Node server start, wakes Ollama in the background. Previous copy: `backups/20261207-ollama-integration/instrumentation.js`. |
| `scripts/ensure-ollama-autostart.ps1` | New. Writes the Windows Startup shortcut if it is missing. The existing shortcut already points at `ollama app.exe`. |

## Behavior

1. Windows logon runs `ollama app.exe` from the user Startup folder. That starts the local API.
2. FieldBase, when the server starts or a workspace chat begins, calls `http://127.0.0.1:11434/api/tags`.
3. If that check fails, FieldBase starts `ollama.exe serve` once. It does not start a second copy while one start is in progress.
4. If the selected model is installed but not in memory, FieldBase loads it through `POST /api/generate` with the prompt `ok`.
5. If the model is not installed, FieldBase does not download it and does not send the chat to OpenAI.
6. A later local failure runs the health check and start path one more time.
7. OpenAI receives workspace prompts only when `AI_EXTERNAL_FALLBACK=true`.

`LOCAL_AI_ENABLED=false` turns the local path off. `LOCAL_AI_BASE_URL` must stay on localhost. A non-loopback URL is ignored so business data is not sent to another host.

## Not done

A full Windows reboot was not run from this session. The Startup shortcut was checked instead, and a process restart of Ollama is the recovery test.
