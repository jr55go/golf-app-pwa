# Keep

```bash
git clone https://github.com/jr55go/golf-app-pwa.git && cd golf-app-pwa && ./scripts/setup.sh
```

Private Harada Method PWA. The home screen is one full-screen vertical feed of development goals. Data stays on the machine in SQLite.

This setup is written so it does **not** take over ports, Tailscale serve, or other services already on the machine.

## What you get

- A continuous full-screen feed of outstanding Open Window goals
- Actions for each goal, daily completion, pull to refresh, and a next-day reset
- Map and history kept off the home screen
- A daily curator that matches existing Spotify, Lichess, Open Trivia, NASA, Openverse, and MusicBrainz content to the day's goals

Default timezone is `America/Phoenix`. Set `SPOTIFY_API_KEY` in the environment file. Do not commit that key.

A key that starts with `spak_` is a Spotify Soloist key. It is not a Web API token. Soloist stays off unless `KEEP_SOLOIST=1`. When that key is present, setup asks whether to enable Soloist and sets the flag only if you say yes.

If you enable it, setup downloads the official Soloist build for this machine from Spotify, saves the key with `soloist setup-api-key` on stdin, and starts `keep-soloist.service`. The player is a Spotify Connect device named Keep. Its WebSocket binds to `127.0.0.1` on a free port that setup shows and asks you to confirm. After install, open the Spotify app on the same network and pick Keep. Premium is required. Builds expire after 90 days; update downloads a newer official build. Do not redistribute the Soloist binary.

Keep proxies play, pause, and status to that local WebSocket. Music posts show album art from Spotify oEmbed or the Cover Art Archive, plus Open in Spotify. If Keep is not paired, the post still renders and shows Connect Keep in Spotify. Track URIs come from MusicBrainz links to open.spotify.com when those exist, and from the curated playlist URIs in `curator/spotify-tracks.json`. If you later add `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`, Keep also uses Web API client-credentials search.

NASA picture-of-the-day images are used only on science and curiosity cards. Other photo cards use openly licensed Openverse images searched with the element's own terms, then Wikimedia Commons if needed. The curator stores those URLs and credits and reuses them for the day. If no relevant image exists, the card is a large-type gradient post.

The chart seeded here follows the supplied Harada map. Professional development lists 10 goals, so the map has 66 elements. The screens count the goals that are actually stored.

SQLite in `~/.local/share/keep-accountability` is the default store. Supabase is optional. Apply `deploy/supabase.sql` in the Supabase SQL editor, then set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the environment file. The service role key stays on the server.

On a systemd install, `keep-curator.timer` runs `curator/curate.py` once a day at 23:50 local time. The curator does not listen on a port. It reads the shared SQLite store, fetches API content, and writes the next day's feed. If it has not run, the app builds the feed itself. Set `KEEP_MODEL_URL` only when an existing local OpenAI-compatible or Ollama endpoint should help with ranking. Keep does not start, stop, or download models.

## Setup

Clone `https://github.com/jr55go/golf-app-pwa.git` onto the machine, then from that folder run the interactive setup:

```bash
git clone https://github.com/jr55go/golf-app-pwa.git
cd golf-app-pwa
./scripts/setup.sh
```

That is the default for a person at a terminal. It inspects first, shows the plan, and asks for confirmation before changing anything.

For SSH, a script, or any non-interactive session, review a dry run and then apply exactly those ports:

```bash
./scripts/setup.sh --dry-run
./scripts/setup.sh --apply --host-port <host-port> --https-port <https-port>
```

`--apply` is non-interactive. It fails if either reviewed port is no longer free. It will not move to a different port.

The primary install is a systemd user service named `keep-accountability`, matching a typical Spark user-service layout:

- config: `~/.config/keep-accountability/env`
- data: `~/.local/share/keep-accountability`
- bind: `127.0.0.1:<host-port>`
- health: `curl -s http://127.0.0.1:<host-port>/api/health`

Useful commands:

```bash
systemctl --user status keep-accountability
systemctl --user status keep-curator.timer
journalctl --user -u keep-accountability -f
```

Storage uses Node's built-in SQLite on Node 22+ and a WASM SQLite driver on Node 20, so install does not need a compiler. If the Node storage install still fails, setup falls back to Docker when Docker is available. It never upgrades or replaces the system Node. If the host Node is older than 20, or a systemd user session is unavailable, setup also falls back to Docker.

To update an existing install without losing data or changing ports:

```bash
./scripts/setup.sh --update
# or
./scripts/update.sh
```

Update runs `git pull --ff-only` when this folder is a git checkout, rebuilds, and restarts only `keep-accountability` if the rebuild succeeds.

The setup script:

1. Reads listening ports (`ss`), Docker-published ports for running **and stopped** containers when Docker is present, Docker port ranges, and `tailscale serve status --json`
2. Treats backend ports named by existing serve `Proxy` or `TCPForward` handlers as taken, even if that service is currently stopped
3. Stops without changing anything if it cannot verify that state
4. Picks a free localhost port and a free dedicated Tailscale HTTPS port
5. Never uses these host ports, even if they look free: 4096, 8787, 8000, 11434, 8888, 5173, and Tailscale HTTPS 443
6. Does **not** mount a path on an existing serve config
7. Detects whether Docker or `tailscale serve` writes need `sudo`, and shows those exact commands
8. Re-checks that the chosen ports are still free immediately before applying
9. Reuses this app's own ports on update; if a saved port is now taken, it stops instead of moving

It will not run `tailscale serve reset`, overwrite another serve handler, stop other containers, touch `opencode` or `spark-remote`, use host networking, restart Docker or `tailscaled`, change operator settings, or touch firewall rules.

If Tailscale needs elevated rights, the plan will show a command such as:

```bash
sudo tailscale serve --bg --https=<https-port> http://127.0.0.1:<host-port>
```

After apply, open the printed URL on your phone, for example:

```text
https://<host>.<tailnet>.ts.net:<https-port>/
```

The app is served from the root of that dedicated HTTPS port. Tailscale HTTPS is required for Add to Home Screen. Do not enable Funnel; Keep stays on the tailnet only.

### If you prefer to inspect first

```bash
ss -lnt
docker ps -a
tailscale serve status
systemctl --user status keep-accountability
```

## Install on your phone

1. Join the same Tailscale network.
2. Open the Keep HTTPS URL in Safari or Chrome.
3. iPhone: Share → Add to Home Screen.
4. Android: menu → Install app / Add to Home Screen.

The app needs the host reachable on Tailscale. Brief offline periods show the last loaded day; saving waits until the connection returns.

The home screen is today's feed. Swipe vertically, double-tap or use the check to complete a post, and open Actions from the right-hand rail.

## Backups

SQLite lives in `~/.local/share/keep-accountability`. Use the online backup API so the copy is consistent even while Keep is running:

```bash
./scripts/backup.sh ./keep-backup.sqlite
```

Restore onto this app only:

```bash
./scripts/restore.sh ./keep-backup.sqlite
```

The restore script stops only Keep, replaces the SQLite file, and starts Keep again.

## Teardown

Remove only this app's serve port and service:

```bash
./scripts/teardown.sh
```

That turns off Keep's saved HTTPS port only if that port still has Keep's single root handler. If any other handler shares the port, teardown refuses. It does not reset Tailscale serve. Data stays unless you run:

```bash
./scripts/teardown.sh --purge-data
```

## Local development

Needs Node 20 or newer.

```bash
npm install
npm test
DATA_DIR=./data PORT=18787 HOST=127.0.0.1 npm start
```

## Notes

- No login: the app is meant to stay on the tailnet only.
- SQLite is the default store. Supabase is used only when both server-side credentials are set.
- Do not commit `~/.config/keep-accountability/env`, the Spotify key, the Supabase service role key, or any tailnet hostname.
