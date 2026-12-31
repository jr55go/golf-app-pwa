import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { connectWs } from "./ws-client.js";

const DEVICE_NAME = "Keep";

let status = {
  configured: false,
  enabled: false,
  running: false,
  loggedIn: false,
  deviceName: DEVICE_NAME,
  playback: "idle",
  detail: "Spotify Soloist is off. Set KEEP_SOLOIST=1 to enable the local player.",
};

export function soloistEnabled() {
  return process.env.KEEP_SOLOIST === "1";
}

function findBinary(dataDir) {
  const candidates = [
    process.env.SOLOIST_BIN,
    dataDir ? path.join(dataDir, "soloist", "bin", "soloist") : "",
    "/usr/local/bin/soloist",
    path.join(process.env.HOME || "", ".local", "bin", "soloist"),
  ].filter(Boolean);
  return candidates.find((candidate) => {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }) || "";
}

function wsPort() {
  const port = Number(process.env.SOLOIST_WS_PORT || process.env.KEEP_SOLOIST_PORT || 0);
  return Number.isInteger(port) && port > 0 ? port : 0;
}

function readCtlStatus(bin, soloistDir) {
  const result = spawnSync(bin, ["ctl", "status", "--data-dir", soloistDir], {
    encoding: "utf8",
    timeout: 5000,
  });
  const text = `${result.stdout || ""}\n${result.stderr || ""}`;
  return {
    running: /running/i.test(text),
    loggedIn: /logged in:\s*yes/i.test(text),
  };
}

async function wsCommand(command, extra = {}) {
  const port = wsPort();
  if (!port) throw new Error("Soloist WebSocket port is not set");
  const client = await connectWs("127.0.0.1", port);
  try {
    const first = JSON.parse(await client.next());
    let auth = first?.type === "auth_state" ? first : null;
    if (!auth) {
      client.send({ type: "command", command: "get_auth_state" });
      auth = JSON.parse(await client.next());
    }
    if (command === "status") {
      let playback = null;
      if (auth?.logged_in) {
        client.send({ type: "command", command: "get_state" });
        playback = JSON.parse(await client.next(1500).catch(() => "null"));
      }
      return { auth, playback };
    }
    client.send({ type: "command", command, ...extra });
    const reply = JSON.parse(await client.next());
    if (reply?.type === "error") throw new Error(reply.message || "Soloist rejected the command");
    return { auth, reply };
  } finally {
    client.close();
  }
}

function applyAuth(auth, playback) {
  const loggedIn = Boolean(auth?.logged_in);
  status = {
    configured: true,
    enabled: true,
    running: true,
    loggedIn,
    deviceName: auth?.device_name || DEVICE_NAME,
    playback: playback?.status || "idle",
    detail: loggedIn
      ? `Spotify is connected on ${DEVICE_NAME}.`
      : "Connect Keep in Spotify",
  };
  return status;
}

export function spotifyStatus() {
  return status;
}

export async function refreshSoloistStatus(dataDir) {
  if (!soloistEnabled()) {
    status = {
      configured: false,
      enabled: false,
      running: false,
      loggedIn: false,
      deviceName: DEVICE_NAME,
      playback: "idle",
      detail: "Spotify Soloist is off. Set KEEP_SOLOIST=1 to enable the local player.",
    };
    return status;
  }
  try {
    const result = await wsCommand("status");
    return applyAuth(result.auth, result.playback);
  } catch {
    const bin = findBinary(dataDir);
    const ctl = bin ? readCtlStatus(bin, path.join(dataDir, "soloist")) : { running: false, loggedIn: false };
    status = {
      configured: true,
      enabled: true,
      running: ctl.running,
      loggedIn: ctl.loggedIn,
      deviceName: DEVICE_NAME,
      playback: "idle",
      detail: ctl.loggedIn ? `Spotify is connected on ${DEVICE_NAME}.` : "Connect Keep in Spotify",
    };
    return status;
  }
}

export async function startSoloist(dataDir) {
  if (!soloistEnabled()) return refreshSoloistStatus(dataDir);
  const key = process.env.SPOTIFY_API_KEY || "";
  if (!key.startsWith("spak_")) {
    status = {
      configured: Boolean(key),
      enabled: true,
      running: false,
      loggedIn: false,
      deviceName: DEVICE_NAME,
      playback: "idle",
      detail: key ? "A Spotify Web API token is set for catalog search." : "No Spotify Soloist key is set.",
    };
    return status;
  }

  const bin = findBinary(dataDir);
  const soloistDir = path.join(dataDir, "soloist");
  fs.mkdirSync(soloistDir, { recursive: true });
  if (bin) {
    spawnSync(bin, ["setup-api-key", "--data-dir", soloistDir], {
      input: `${key}\n`,
      encoding: "utf8",
      timeout: 15000,
    });
  }

  const port = wsPort();
  if (bin && port && process.env.KEEP_SOLOIST_AUTOSTART !== "0") {
    try {
      await wsCommand("status");
    } catch {
      const child = spawn(
        bin,
        [
          "--device-name",
          DEVICE_NAME,
          "--integrator-name",
          "Keep",
          "--data-dir",
          soloistDir,
          "--cache-dir",
          path.join(soloistDir, "cache"),
          "--ws",
          `127.0.0.1:${port}`,
        ],
        { detached: true, stdio: "ignore" }
      );
      child.unref();
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
  }
  return refreshSoloistStatus(dataDir);
}

export async function soloistPlay(uri) {
  if (!soloistEnabled()) {
    const err = new Error("Connect Keep in Spotify");
    err.status = 409;
    throw err;
  }
  const extra = uri ? { uri } : {};
  let result;
  try {
    result = await wsCommand("play", extra);
  } catch (err) {
    const wrapped = new Error("Connect Keep in Spotify");
    wrapped.status = 409;
    wrapped.cause = err;
    throw wrapped;
  }
  if (!result.auth?.logged_in) {
    const err = new Error("Connect Keep in Spotify");
    err.status = 409;
    throw err;
  }
  await refreshSoloistStatus(process.env.DATA_DIR || "");
  return spotifyStatus();
}

export async function soloistPause() {
  if (!soloistEnabled()) {
    const err = new Error("Connect Keep in Spotify");
    err.status = 409;
    throw err;
  }
  await wsCommand("pause");
  await refreshSoloistStatus(process.env.DATA_DIR || "");
  return spotifyStatus();
}
