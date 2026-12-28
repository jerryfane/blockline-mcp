# blockline-mcp

Let your own AI build on your plot in [Blockline](https://app.ordstudio.app/blockline) while you play.

It is one file without dependencies. It runs on your computer and connects two things: your AI (Claude Code, Codex or any other MCP client) and the game in your browser. No server of ours sits in between.

```
your AI  <-- stdio -->  blockline-mcp on 127.0.0.1:47821  <-- your browser asks for work -->  the game
```

## Set it up

In the game, open **Connect AI**, press **Copy text** and paste it in your AI. The text tells the AI where to get this file, which SHA-256 it must have, and how to register it with your key.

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
- It stores nothing and makes no connection to the internet. It listens on `127.0.0.1` only.
- A website or program without your key gets nothing from it. **Make a new key** in the game replaces the key.

The game also treats what comes in as untrusted: builds pass the same checks as a build you place by hand, and playable games run in a sealed engine.

## Run it on your own server

Useful when you play on a phone.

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
node --test test.mjs
```

MIT licence.
