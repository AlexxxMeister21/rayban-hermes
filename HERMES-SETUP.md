# Gafas Meta → Hermes (fork de RayBanClaude)

Puente para que las **Ray-Ban Meta** hablen con **Hermes** en vez de Claude.
Base: `diegohosilver/RayBanClaude` (MIT) → este fork. Fecha: 04-dic-2026.

## Qué cambia respecto al original

| Pieza | Original | Este fork |
|---|---|---|
| App iPhone (DAT: cámara, micro, wake word, TTS) | — | **sin cambios de lógica**; solo el wake word pasa a «Hey Hermes» |
| Servidor (`channel/server.ts`, Bun) | habla MCP con Claude Code | habla con **`hermes chat`** (CLI local) |
| Cerebro | Claude Code + sus MCP tools | **Hermes**: memoria, skills y tools de Alex |
| Costo por pregunta | suscripción Claude ($20/mes) o API key | tokens de DeepSeek (céntimos) |

Lo único Claude-specific era el handshake MCP; el resto del servidor (WebSocket, QR, dashboard,
historial, memoria, petición de foto) se queda igual.

## Arquitectura

```
Ray-Ban Meta ──BT──▶ app iPhone ──WiFi/Tailscale──▶ server.ts (VPS :18790) ──▶ hermes chat -q --image
   cámara · micro · parlantes        JSON por WebSocket                        memoria + skills + tools
                                            ◀── reply (texto o audio) ───────────────┘
```

- `RAYBANCLAUDE_BRAIN=hermes` (por defecto) → cerebro Hermes
- `RAYBANCLAUDE_BRAIN=echo` → cerebro de prueba, no gasta tokens (usado por los tests)
- `RAYBANCLAUDE_BRAIN=mcp` → comportamiento original con Claude Code

## Cómo decide pedir foto

El prompt del cerebro (`channel/lib/hermes.ts`) obliga a responder **`[FOTO] motivo`** solo cuando la
pregunta se refiere a algo visible y no llegó imagen. El servidor lo traduce a `capture_request`, la app
dispara la cámara de las gafas y manda la foto en el siguiente mensaje con `request_id`.

## Continuidad de conversación

`hermes chat -Q` imprime el `session_id` en **stderr**; el servidor lo guarda en
`~/.claude/channels/raybanclaude/hermes-session` y lo reutiliza con `--resume`. Las preguntas se
serializan (una cola) para que dos preguntas no compartan sesión a la vez.

## Instalación (VPS)

```bash
bash hermes-service/install.sh --start
systemctl --user status hermes-glasses
curl -s http://127.0.0.1:18790/health
```

## Parear el iPhone

En la app: **Settings → conexión**
- home: `<IP Tailscale del VPS>:18790`
- on the go: la misma IP (es la ruta por Tailscale)
- token: `cat ~/.claude/channels/raybanclaude/.channel-token`

El dashboard (`http://localhost:18790`) también da un QR, pero solo sirve si lo ves en otra pantalla;
en un VPS sin escritorio se usan los tres datos a mano.

## Compilar la IPA (sin Mac)

1. Fork de este repo en GitHub.
2. Actions → **Build iOS app** (`ios-build.yml`) → artifact `RayBanClaude-ipa`.
3. Instalar con **Sideloadly** + Apple ID normal (re-firmar cada 7 días; AltStore/SideStore también sirven).

## Registro de operaciones en vivo (uso principal)

Alex opera con las gafas puestas y dicta lo que hace; el agente escribe las filas.

- Script determinista: `/root/trading/registro_vivo.py` (no calcula el LLM, calcula Python)
- Datos: `/root/trading/eventos.csv` (event-sourcing) + `abiertas.json` + `notas-dia.md`
- Skill que se precarga en cada sesión de gafas (`HERMES_GLASSES_SKILLS=registro-operaciones-live`):
  `~/.hermes/skills/user/registro-operaciones-live/SKILL.md`
- Flujos probados por el puente (voz simulada): abrir, cerrar parcial (informa R), mover stop a BE,
  estado, estadísticas. 6,5-8,5 s por dictado.
- Toolsets de las gafas: `terminal,web,vision` (**sin `file`**: el agente no debe editar archivos).

## Asistente en vivo (avisos que él no pide)

`vigia.py` + `vigia.timer` (cada 60 s): lee `abiertas.json`, pide precio real y empuja un `reply` al
puente, que la app lee en voz alta. Reglas en fracción del recorrido: 80 % → BE + parcial, 97 % → en TP,
75 % del riesgo consumido → cerca del stop, POI a menos de 35 % de riesgo. Anti-repetición 25 min.
Niveles: `registro_vivo.py nivel BTCUSD 53800 --tipo poi --nota "FVG 4h"`.
Precios: Binance (BTC/ETH), gold-api (XAU/XAG), Yahoo (CL=F, ^DJI). Son spot, no el CFD del bróker.

## Medido en el VPS (04-dic-2026)

| Caso | Tiempo |
|---|---|
| Pregunta de texto, respuesta corta | **~6 s** |
| Seguimiento con `--resume` | ~6-7 s |
| Pregunta con foto (visión) | **~18-24 s** |
| Dictado de operación (abrir/cerrar/mover) | **~6,5-8,5 s** |

Modelo actual: deepseek-v4-flash. Toolsets por defecto: `file,terminal,web,vision`
(**`vision` es obligatorio**: el modelo es de texto y Hermes describe la foto con esa tool).

## Límites y riesgos

- La app original **nunca se probó en hardware real** (lo dice su propio STAND.md): Alex será el primer tester.
- DAT del proyecto es **1.0.1**; Meta publicó 1.1.0 (Meta AI v292+ / firmware v130+). Si las gafas llegan
  con firmware nuevo puede hacer falta subir el SDK.
- Sin acciones de teléfono (timer, llamada, recordatorio): eso era una tool de Claude. Se puede añadir.
- Memoria: la del iPhone (lista corta) se pasa como contexto; la de Hermes va aparte en el VPS.
- El audio del servidor (ElevenLabs) es opcional; por defecto habla la voz del iPhone.
- Prompt injection por texto en imagen: no se ejecuta nada peligroso desde el cerebro sin tools de escritura.

## Cómo probar sin gafas

```bash
cd channel
bun test                          # 36 tests, incluye el camino Hermes con cerebro 'echo'
bun test test/hermes.test.ts      # solo el puente
```

Y contra el servicio real, con un cliente WebSocket de prueba (ver `channel/test/hermes.test.ts`).
