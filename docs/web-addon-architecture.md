# Experimental: Chiaki-ng Browser Remote Play Surface

> Status: Hybrid-Prototyp mit echter Discovery + optionalem nativen Decoder-Stream

## Was jetzt realer ist

- Host-Discovery über `chiaki-cli discover` (wenn verfügbar)
- Optionaler **nativer Decoder-Stream** via externem Kommando (MJPEG stdout)
- Browser-Session kann zwischen Demo-Stream und Native-Stream umschalten (je nach Env-Konfiguration)

## Native Decoder + Input aktivieren

Setze ein Kommando, das MJPEG nach stdout schreibt:

```bash
export CHIAKI_NATIVE_MJPEG_CMD_TEMPLATE='ffmpeg -re -f lavfi -i testsrc=size=1280x720:rate=30 -f mjpeg -q:v 6 pipe:1'
export CHIAKI_NATIVE_INPUT_CMD_TEMPLATE='python3 send_input.py --host {hostAddr} --key {key} --type {type}'
node scripts/web-bridge-mock.mjs
```

Platzhalter in Command-Templates:
- `{hostId}`
- `{hostAddr}`
- `{sessionId}`

## Wichtiger Hinweis

Diese Integration aktiviert den nativen Decoder-Pfad der Bridge nur dann, wenn ein passendes natives Kommando konfiguriert ist.
Die vollständige Chiaki-A/V-Session-Kopplung bleibt als nächster Integrationsschritt bestehen.

Zusätzliche Input-Platzhalter:
- `{key}`
- `{type}` (`down` oder `up`)
