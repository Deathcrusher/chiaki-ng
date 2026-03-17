
![chiaki-ng Logo](gui/res/chiaking-logo.svg)

# [chiaki-ng](https://streetpea.github.io/chiaki-ng/)

An open source PlayStation remote play project serving as the next-generation of Chiaki with improvements and ongoing support now that the original Chiaki project is in maintenance mode only. [Click here to see the accompanying site for documentation, updates and more](https://streetpea.github.io/chiaki-ng/).

## Discord
[chiaki-ng community Discord](https://discord.gg/tAMbRuwXDH)

## Disclaimer
This project is not endorsed or certified by Sony Interactive Entertainment LLC.

Chiaki is a Free and Open Source Software Client for PlayStation 4 and PlayStation 5 Remote Play
for Linux, FreeBSD, OpenBSD, Android, macOS, Windows, Nintendo Switch and potentially even more platforms.

## Experimental Browser Remote Play

A browser remote-play prototype is available in `web-addon/`.

Current flow:
- configure local bridge URL
- open a dedicated Remote-Play page in a browser tab
- discover hosts via real `chiaki-cli discover` (with fallback if CLI unavailable)
- pair + start/stop a browser session
- stream either demo MJPEG or configured native-decoder MJPEG
- forward keyboard input (down/up), optional native input command forwarding

Run local bridge:

```bash
node scripts/web-bridge-mock.mjs
```

Optional environment variables:
- `CHIAKI_WEB_HOSTS=192.168.1.10,192.168.1.11`
- `CHIAKI_CLI_BIN=./build/cli/chiaki-cli`
- `CHIAKI_NATIVE_MJPEG_CMD_TEMPLATE='ffmpeg ... -f mjpeg pipe:1'`
- `CHIAKI_NATIVE_INPUT_CMD_TEMPLATE='python3 ./send_input.py --host {hostAddr} --key {key} --type {type}'`

See `docs/web-addon-architecture.md` for details.
