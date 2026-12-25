<img src="public/icon-192.png" alt="HBRA logo" width="96" height="96">

# Haxball Replay Analyzer (HBRA)

**https://haxball-replay-analyzer.com**

Watch HaxBall replays (`.hbr2`) in your browser and see what happened in the match: goals, expected goals, passes, shots, heatmaps, player ratings and race results. Free, no account needed.

- [Quick start](#quick-start)
- [Features](#features)
- [Player controls](#player-controls)
- [How the stats are counted](#how-the-stats-are-counted)
- [Your replays and privacy](#your-replays-and-privacy)
- [Discord bot](#discord-bot)
- [Match stats API](#match-stats-api)
- [For developers](#for-developers)
- [Contact](#contact)
- [License](#license)

## Quick start

1. Record a match in HaxBall with the **Rec** button in the room menu. You get a `.hbr2` file.
2. Open [haxball-replay-analyzer.com](https://haxball-replay-analyzer.com) and click **Load replay**, or drop the file anywhere on the page. You can also paste a link to an HBRA or [thehax.pl](https://replay.thehax.pl) replay.
3. Click **Game stats** in the player.

No replay at hand? Pick one from [Public replays](https://haxball-replay-analyzer.com/#replays), or download a sample: [2020-05-07.hbr2](test/fixtures/2020-05-07.hbr2).

## Features

### Game stats

- **Team stats**: score, possession, kicks, passes, shots on goal, saves and expected goals (xG).
- **Goals**: scorer, assist and time. Click a goal to watch it in the player.
- **Players**: a sortable table. Click a nick to see the player's heatmap, or a number to see those kicks, passes, shots or saves on the map.
- **Team maps**: average positions, pass network and shot map, plus the share of time the ball spent in each third.
- **Match card**: an image with the score, goals and team stats, to download or copy. Click a team name to change it first.
- **Many matches in one replay**: switch between them, or join two halves with **Connect 2 halves**.

### Match ratings

Players get a rating from 1.0 to 10.0 and a role (GK, DEF, MID or ATT), calculated on the server by a model trained on HaxBall replays. Supported formats: 3v3 Big, 3v3 and 4v4 Futsal (EU and LatAm), and 5v5 Futsal (LatAm). Not every match can be rated: see [How ratings work](https://haxball-replay-analyzer.com/#ratings).

### Racing

Race replays are detected automatically. You get the standings, lap times and gaps, and a live order table in the player. The [Racing](https://haxball-replay-analyzer.com/#racing) page has lap records for each track, with a **Watch lap** button.

### Clips

The **Clip** button in the player records a GIF or a video of up to a minute, with the camera on the ball or on any player. It can also cut a part of the replay, such as one match, into a smaller `.hbr2` file.

### Public replays

Browse the [latest and most viewed replays](https://haxball-replay-analyzer.com/#replays), and search by player, goal scorer, team, stadium, mode, date or rating.

## Player controls

| Control | Action |
|---|---|
| `Space` | Play or pause |
| `←` / `→` | Jump 5 seconds back or forward |
| `,` / `.` | One frame back or forward (when paused) |
| `1` – `4` | Change the view |
| `C` | Show or hide the chat |
| Click a player | Follow them with the camera |
| `Shift` + click | Pin the camera to that place |
| `-` / `+` buttons | Playback speed, from 0.1x to 10000x |

You can link to a moment in a saved replay. Add `t` (time from the start of the replay) and `follow` (a nick) to its link:

```text
https://haxball-replay-analyzer.com/?replayId=<id>&t=1:30&follow=<nick>
```

## How the stats are counted

- **Goals** go to the last player who touched the ball, also when it only bounced off them. Own goals are marked **OG**.
- **Expected goals (xG)** is the estimated chance that a shot on goal becomes a goal.
- **Bumps** and **Touches** are extra columns for maps with Space physics.

HaxBall does not verify nicks, so stats belong to a nick in one replay, not to a confirmed person.

## Your replays and privacy

- Replays are analysed in your browser.
- When the replay server is online, a replay you load (up to 3 MB) **is also saved on the HBRA server and shown on the public list**, where anyone can see its nicks, chat and stats.
- To keep it off the list, tick **Don't add this replay to the public list** before you load it. It then opens only from its link.
- To delete a replay, send its link to the [contact](#contact) below.

More details: [Privacy](https://haxball-replay-analyzer.com/#privacy).

## Discord bot

Type `/analyze` with a `.hbr2` file, or right-click a message with a replay and choose **Apps → Analyze replay**. The bot answers with a match card and a link to the replay. [See how it works and add it to your server](https://haxball-replay-analyzer.com/#discord).

<img src="public/discord-card.png" alt="Example match card from the Discord bot: score, goals, team stats and a table of players with ratings" width="600">

*Example card. The players and numbers are made up.*

## Match stats API

For leagues, bots and community sites: send a replay and get its stats as JSON. You need an API key.

```bash
curl -X POST "https://api.haxball-replay-analyzer.com/v1/stats" \
  -H "Authorization: Bearer <your API key>" \
  -H "Content-Type: application/octet-stream" \
  --data-binary @match.hbr2
```

Replays sent to the API are public by default. Add `?visibility=unlisted` to keep them off the list. See the [API page](https://haxball-replay-analyzer.com/#api) for keys and the [OpenAPI specification](public/openapi.yaml) for all requests.

## For developers

The site uses React, Redux Toolkit and Vite. You need Node.js 22.

```bash
git clone https://github.com/haxball-replay-analyzer/haxball-replay-analyzer.github.io.git
cd haxball-replay-analyzer.github.io
npm install
npm start
```

The page opens at http://localhost:3005.

| Command | What it does |
|---|---|
| `npm start` | Development server, not connected to the replay server |
| `npm test` | Tests of the decoder, stats and helper modules |
| `npm run lint` | ESLint |
| `npm run build` | Production build in `build/` |
| `npm run preview` | Serves the production build locally |

> [!WARNING]
> A production build connects to the live HBRA server, also when you open it with `npm run preview`. Replays you load there are uploaded. To build without the server, set `VITE_HBRA_SOCKET_URL=off` and `VITE_HBRA_API_URL=off`.

### Code map

| Path | Contents |
|---|---|
| `packages/replay-core/` | Replay decoder and all stats, without a browser |
| `src/game2.js`, `src/player/` | Replay player |
| `src/recorder/` | Clips: GIF, video and `.hbr2` cutting |
| `src/components/` | Pages, Game stats, replay lists, racing |
| `scripts/` | Command line tools |
| `test/` | Tests and sample replays |

The replay server, the Discord bot and the rating models are not in this repository. Most code comments are in Polish.

### Replays from the command line

```bash
# Match stats, saved next to the replay as match.hbr2.stats.json
node scripts/probe-node.js match.hbr2 --simulate

# Events and player positions as JSON
node scripts/export-replay-json.js match.hbr2 --out=match.json
```

The same decoder in code, inside this repository (the package is not on npm):

```js
import fs from 'node:fs';
import { analyzeReplay } from '@hbra/replay-core';

const { matches } = analyzeReplay(fs.readFileSync('match.hbr2'), { simulate: true });
console.log(matches[0].scoreRed, matches[0].scoreBlue);
```

## Contact

- Bugs and ideas: [GitHub issues](https://github.com/haxball-replay-analyzer/haxball-replay-analyzer.github.io/issues)
- Discord: falafel96, on [haxracing.com/discord](https://haxracing.com/discord)
- E-mail: turbofalafel@gmail.com

## License

HBRA's own code is available under the [MIT License](LICENSE.MD). It does not cover `src/game2.js` and `packages/replay-core/src/haxball.js`: they contain modified code of the HaxBall client, which is not ours to license.

HBRA is a fan project and is not affiliated with HaxBall.
