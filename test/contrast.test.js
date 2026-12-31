import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { openDatabase } from "../server/db.js";
import { saveWeekSettings } from "../server/plan.js";

const chrome = "/usr/bin/google-chrome";

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodePng(buffer) {
  assert.equal(buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), true);
  let offset = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colorType = 0;
  const parts = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") {
      parts.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }
  assert.equal(depth, 8);
  assert.equal(colorType === 2 || colorType === 6, true);
  const bpp = colorType === 6 ? 4 : 3;
  const inflated = inflate(Buffer.concat(parts));
  const stride = width * bpp;
  const pixels = Buffer.alloc(height * stride);
  let src = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = inflated[src];
    src += 1;
    for (let x = 0; x < stride; x += 1) {
      const raw = inflated[src + x];
      const left = x >= bpp ? pixels[y * stride + x - bpp] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? pixels[(y - 1) * stride + x - bpp] : 0;
      let value = raw;
      if (filter === 1) value = (raw + left) & 255;
      else if (filter === 2) value = (raw + up) & 255;
      else if (filter === 3) value = (raw + Math.floor((left + up) / 2)) & 255;
      else if (filter === 4) value = (raw + paeth(left, up, upLeft)) & 255;
      else assert.equal(filter, 0);
      pixels[y * stride + x] = value;
    }
    src += stride;
  }
  return { width, height, bpp, pixels };
}

function inflate(buffer) {
  const zlib = requireZlib();
  return zlib.inflateSync(buffer);
}

function requireZlib() {
  return process.getBuiltinModule("node:zlib");
}

function paeth(left, up, upLeft) {
  const p = left + up - upLeft;
  const pa = Math.abs(p - left);
  const pb = Math.abs(p - up);
  const pc = Math.abs(p - upLeft);
  if (pa <= pb && pa <= pc) return left;
  if (pb <= pc) return up;
  return upLeft;
}

function parseColor(value) {
  const match = String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  assert.equal(Boolean(match), true, value);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function luminance([r, g, b]) {
  const channel = (value) => {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a, b) {
  const left = luminance(a);
  const right = luminance(b);
  const [hi, lo] = left > right ? [left, right] : [right, left];
  return (hi + 0.05) / (lo + 0.05);
}

function requiredRatio(fontSize, fontWeight) {
  const large = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
  return large ? 3 : 4.5;
}

test("rendered card text meets WCAG AA contrast", async () => {
  assert.equal(fs.existsSync(chrome), true, "Chrome is required for the rendered contrast check");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-contrast-"));
  const db = openDatabase(dir);
  saveWeekSettings(db, {});
  db.close();

  const port = 19100 + Math.floor(Math.random() * 400);
  const child = spawn(process.execPath, ["server/index.js"], {
    cwd: path.join(path.dirname(new URL(import.meta.url).pathname), ".."),
    env: {
      ...process.env,
      DATA_DIR: dir,
      PORT: String(port),
      HOST: "127.0.0.1",
      KEEP_SKIP_CURATOR: "1",
      KEEP_NOW: "2026-06-01T16:00:00-07:00",
      KEEP_SOLOIST: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += chunk; });

  const browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
  try {
    const started = Date.now();
    let healthy = false;
    while (Date.now() - started < 8000) {
      try {
        const health = await fetch(`http://127.0.0.1:${port}/api/health`);
        if (health.ok) {
          healthy = true;
          break;
        }
      } catch {
        await wait(50);
      }
    }
    assert.equal(healthy, true, stderr || "Keep did not start");

    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
    await page.waitForSelector("article.post");
    await page.addStyleTag({ content: ".feed { scroll-behavior: auto; scroll-snap-type: none; } html.contrast-hide-text article.post, html.contrast-hide-text article.post * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }" });

    const seen = new Set();
    let checked = 0;
    for (let index = 0; index < 24; index += 1) {
      const label = await page.evaluate((cardIndex) => {
        const feed = document.querySelector("#feed");
        const posts = [...document.querySelectorAll("article.post")];
        const post = posts[cardIndex];
        if (!post) return "";
        feed.scrollTop = post.offsetTop;
        return post.querySelector(".type-pill")?.textContent.trim() || "";
      }, index);
      if (!label) break;
      await page.waitForFunction((cardIndex) => {
        const post = document.querySelectorAll("article.post")[cardIndex];
        return post && Math.abs(post.getBoundingClientRect().top) < 2;
      }, index);
      if (!seen.has(`${index}:${label}`)) {
        seen.add(`${index}:${label}`);
        const failures = await measureVisibleCard(page);
        assert.deepEqual(failures, [], `${label}\n${failures.join("\n")}`);
        checked += 1;
      }
    }
    assert.equal(checked >= 8, true, `checked ${checked} cards`);
    assert.equal([...seen].some((label) => label === "NUTRITION" || label.includes("GOLF RULES") || label.includes("COURSE MANAGEMENT")), true);
  } finally {
    await browser.close();
    child.kill("SIGTERM");
  }
});

async function measureVisibleCard(page) {
  const samples = await page.evaluate(() => {
    const post = [...document.querySelectorAll("article.post")].find((article) => Math.abs(article.getBoundingClientRect().top) < 2);
    const nodes = [...post.querySelectorAll(".type-pill, .post-head small, .stage p, .stage button, .stage label, .stage strong, .caption p, .caption .credit, .caption .more, .rail small")];
    const items = nodes.flatMap((el) => {
      const text = el.textContent.trim();
      const rect = el.getBoundingClientRect();
      if (!text || rect.width < 8 || rect.height < 8 || rect.bottom < 0 || rect.top > window.innerHeight) return [];
      const style = getComputedStyle(el);
      const insetX = el.matches(".check-row") ? 32 : 8;
      const insetY = 5;
      return [{
        text: text.slice(0, 48),
        color: style.color,
        fontSize: Number.parseFloat(style.fontSize),
        fontWeight: Number(style.fontWeight) || 400,
        rect: {
          x: rect.x + insetX,
          y: rect.y + insetY,
          width: Math.max(4, rect.width - insetX - 8),
          height: Math.max(4, rect.height - insetY * 2),
        },
      }];
    });
    document.documentElement.classList.add("contrast-hide-text");
    const box = post.getBoundingClientRect();
    return { items, box: { x: box.x, y: box.y, width: box.width, height: box.height } };
  });

  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const shot = await page.screenshot({ clip: samples.box, type: "png", animations: "disabled" });
  const png = decodePng(shot);
  await page.evaluate(() => {
    document.documentElement.classList.remove("contrast-hide-text");
  });

  const failures = [];
  for (const item of samples.items) {
    const ink = parseColor(item.color);
    const need = requiredRatio(item.fontSize, item.fontWeight);
    let worst = Infinity;
    const x0 = Math.max(0, Math.floor(item.rect.x - samples.box.x));
    const y0 = Math.max(0, Math.floor(item.rect.y - samples.box.y));
    const x1 = Math.min(png.width - 1, Math.ceil(item.rect.x - samples.box.x + item.rect.width));
    const y1 = Math.min(png.height - 1, Math.ceil(item.rect.y - samples.box.y + item.rect.height));
    for (let y = y0; y <= y1; y += 2) {
      for (let x = x0; x <= x1; x += 2) {
        const index = (y * png.width + x) * png.bpp;
        const pixel = [png.pixels[index], png.pixels[index + 1], png.pixels[index + 2]];
        worst = Math.min(worst, contrast(ink, pixel));
      }
    }
    if (!(worst >= need)) failures.push(`${item.text}: ${worst.toFixed(2)} < ${need}`);
  }
  return failures;
}
