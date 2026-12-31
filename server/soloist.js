import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DEVICE_NAME = "Keep";

let status = {
  configured: false,
  running: false,
  loggedIn: false,
  deviceName: DEVICE_NAME,
  detail: "No Spotify key is set.",
};

function findBinary() {
  const candidates = [
    process.env.SOLOIST_BIN,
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

function readStatus(bin, soloistDir) {
  const result = spawnSync(bin, ["ctl", "status", "--data-dir", soloistDir], {
    encoding: "utf8",
    timeout: 5000,
  });
  const text = `${result.stdout || ""}\n${result.stderr || ""}`;
  const running = /running/i.test(text);
  const loggedIn = /logged in:\s*yes/i.test(text);
  return {
    configured: true,
    running,
    loggedIn,
    deviceName: DEVICE_NAME,
    detail: loggedIn
      ? `Spotify is connected on ${DEVICE_NAME}.`
      : running
        ? `Open Spotify and connect to ${DEVICE_NAME} to play on this machine.`
        : "Spotify Soloist did not start.",
  };
}

export function spotifyStatus() {
  return status;
}

export function soloistEnabled() {
  return process.env.KEEP_SOLOIST === "1";
}

export async function startSoloist(dataDir) {
  if (!soloistEnabled()) {
    status = {
      configured: false,
      running: false,
      loggedIn: false,
      deviceName: DEVICE_NAME,
      detail: "Spotify Soloist is off. Set KEEP_SOLOIST=1 to enable the local player.",
    };
    return status;
  }
  const key = process.env.SPOTIFY_API_KEY || "";
  if (!key) {
    status = {
      configured: false,
      running: false,
      loggedIn: false,
      deviceName: DEVICE_NAME,
      detail: "No Spotify key is set.",
    };
    return status;
  }
  if (!key.startsWith("spak_")) {
    status = {
      configured: true,
      running: false,
      loggedIn: false,
      deviceName: DEVICE_NAME,
      detail: "A Spotify Web API token is set for catalog search.",
    };
    return status;
  }

  const bin = findBinary();
  if (!bin) {
    status = {
      configured: true,
      running: false,
      loggedIn: false,
      deviceName: DEVICE_NAME,
      detail: "The Spotify Soloist key is set. Install Soloist to play on this machine.",
    };
    return status;
  }

  const soloistDir = path.join(dataDir, "soloist");
  fs.mkdirSync(soloistDir, { recursive: true });
  const saved = spawnSync(bin, ["setup-api-key", "--data-dir", soloistDir], {
    input: `${key}\n`,
    encoding: "utf8",
    timeout: 15000,
  });
  if (saved.status !== 0) {
    status = {
      configured: true,
      running: false,
      loggedIn: false,
      deviceName: DEVICE_NAME,
      detail: "Spotify did not accept the Soloist key.",
    };
    return status;
  }

  const current = spawnSync(bin, ["ctl", "status", "--data-dir", soloistDir], {
    encoding: "utf8",
    timeout: 5000,
  });
  if (current.status !== 0) {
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
        "127.0.0.1:0",
      ],
      { detached: true, stdio: "ignore" }
    );
    child.unref();
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }

  status = readStatus(bin, soloistDir);
  return status;
}

export function refreshSoloistStatus(dataDir) {
  if (!soloistEnabled()) return status;
  const key = process.env.SPOTIFY_API_KEY || "";
  const bin = findBinary();
  if (!key.startsWith("spak_") || !bin) return status;
  status = readStatus(bin, path.join(dataDir, "soloist"));
  return status;
}
