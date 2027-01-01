# Yatzy for two phones

Play Scandinavian Yatzy live against someone on another phone, in the browser. No app, no accounts.

Every player has a lasting six-character code. Enter the other player's code, or open their link or QR code, and their phone shows that you want to play. Once they tap Play, both phones show every roll as it happens. There is also a solo mode, a best score, and a record of finished games roll by roll.

## How the phones connect

GitHub Pages serves the game, but it only hands out files and cannot pass moves between phones. The moves go through free public MQTT relays (EMQX, HiveMQ and Mosquitto, all at once, so one can be down). They are encrypted with a key made from the two player codes, so the relays only see scrambled data. Anyone who has your code can ask to play you.

These relays are shared test services with no uptime promise. To use your own, change `DEFAULT_RELAYS` in `js/net.js`.

Each phone keeps its own half of the game and sends it whenever it changes. Whose turn it is and the scores are worked out from the two halves, so lost or late messages repair themselves. Dice are rolled on the phone of the player whose turn it is, so the game trusts both players not to tamper.

Player codes, names, best score and past games are stored only in the browser on each phone.

## Rules

Scandinavian Yatzy: 15 boxes. Pairs, 3 and 4 of a kind, and full house score the dice that form them. Small straight is any four in a row (15 points), large straight is any five in a row (20), Yatzy is 50. Two pairs and full house need two different numbers. 63 or more in the upper section gives 50 extra. The starting player alternates with each rematch.

## Code

Plain HTML, CSS and JavaScript with no build step. `npm test` runs the rules and sync tests. For a full game between two browsers, run `npm install`, then `npm run relay` and `npm run e2e`.

Pushing to `main` publishes the game. Raise every `v=` in `index.html` with each change, or phones may mix old and new files for a few minutes. Open phones load the new version by themselves the next time they are looked at. If scoring changes, raise `EDITION` in `js/rules.js`; if old and new versions could not play each other, change `RULES` in `js/net.js`.

Bundled in `vendor/`: MQTT.js (MIT), qrcode-generator by Kazuhiko Arase (MIT), Rubik (OFL).
