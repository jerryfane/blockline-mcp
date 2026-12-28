# blockline-mcp

Let your own AI build on your plot in [Blockline](https://app.ordstudio.app/blockline) while you play.

In **Settings → Servers → AI connection**, **Auto** tries this open-source connector on your computer first. If none answers, it uses OrdStudio's hosted connector. You still need your own AI, such as Claude Code or Codex. The AI can preview, not sign or pay.

Choose **This computer only** for a direct connection without a relay. The local program is one file without dependencies:

```
your AI  <-- stdio -->  blockline-mcp on 127.0.0.1:47821  <-- your browser asks for work -->  the game
```

## Set it up

Open **Connect AI**, copy the setup text and paste it privately in your AI. Keep the game open while connecting. For local setup the text includes the download and expected SHA-256. For hosted setup there is no download. Restart your AI if it asks, open your plot for editing, and describe what to build. Check the preview, then keep it or ask for changes.

**OrdStudio** routes plot data, tool calls and pictures through `https://app.ordstudio.app/blockline-ai`. Each game has a separate in-memory connection, not an OrdStudio account key. Only the game can open one. It expires after two minutes without game requests. The [hosted handler](hosted.mjs) uses the same tools as the local connector. Choose a specific server instead of Auto to prevent fallback.

By hand, with Node 20 or newer:

```sh
claude mcp add --scope user blockline -- node /absolute/path/blockline-mcp.mjs --key KEY
codex mcp add blockline -- node /absolute/path/blockline-mcp.mjs --key KEY
```

`KEY` is in the text that the game shows. Your browser may ask once whether the site may reach programs on this computer.

## What the AI can do

| Tool | What it does |
| --- | --- |
| `read_plot` | Reads the plot you are editing and the build formats |
| `preview_build` | Shows a build as a preview and returns pictures of it |
| `look` | Takes a picture from another side, or close to one object |
| `read_game_guide`, `preview_game` | Shows a small playable game on the plot |

The AI only makes previews. You keep, save and pay in the game yourself.

## What it cannot do

- It has no access to your wallet and cannot sign or send anything.
- The local connector stores nothing on disk and makes no connection to the internet. It listens on `127.0.0.1` only.
- A website or program without your key gets nothing from it. **Make a new key** in the game replaces the key.

The game also treats what comes in as untrusted: builds pass the same checks as a build you place by hand, and playable games run in a sealed engine.

## Run it on your own server

Use this if you want your own relay instead of OrdStudio's, including on a phone.

```sh
BLOCKLINE_KEY=KEY node blockline-mcp.mjs --serve --port 47821
```

Put HTTPS in front of it, then enter that address in the game under **Settings, AI connection**. The game uses `https://your.address/game`, your AI uses `https://your.address/mcp` with the header `Authorization: Bearer KEY`.

## Write your own

The game accepts any program that speaks this small protocol. The game sends `POST /game` with `{key, answer, ai}` and waits. The reply is one of:

- `{id, tool, args}`: work for the game. Its next request carries `answer: {id, text, images}` or `answer: {id, error}`; images are base64 JPEG.
- `{ai: true}` or `{ai: false}`: nothing to do, and whether an AI is there.
- `{replaced: true}`: another tab took over.

A wrong key gets status 401.

## Test

```sh
node --test test.mjs hosted.test.mjs
```

MIT licence.
