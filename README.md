# Keep

```bash
git clone https://github.com/jr55go/golf-app-pwa.git && cd golf-app-pwa && ./scripts/setup.sh
```

Personal accountability PWA for one golfer. Tick daily items, run a practice timer, take moderate penalties when a day is missed, and keep a reward-fund ledger. Data stays on the machine in SQLite.

This setup is written so it does **not** take over ports, Tailscale serve, or other services already on the machine.

## What you get

- Today checklist with weekday schedules, optional times, and deadlines
- Golf practice: timer that survives closing the app, areas, drills, optional scores, minute or count targets
- Penalties when a day closes, including days the app was not opened, with a daily cap and rest/sick days
- Reward fund ledger: earn, transfer, spend, optional weekly cap and savings goal
- History: streaks, recent days, practice minutes, time by area, drill scores
- First-run setup so example items can be confirmed or replaced before penalties start

Default timezone is `America/Phoenix`. Everything seeded is editable.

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

On first open, confirm or edit the example items, then tap **Start tracking**. Penalties do not accrue before that.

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
- No bank connection: the reward fund is a ledger you update yourself.
- Penalties stay moderate and are capped per day so they cannot pile up without limit.
- Do not commit `~/.config/keep-accountability/env` or any tailnet hostname.
