import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "public");
const dataDir = path.join(__dirname, "data");
const dataFile = path.join(dataDir, "signals.json");
const port = Number(process.env.PORT || 3000);
const adminPin = process.env.ADMIN_PIN || "1234";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8"
};

async function ensureDataFile() {
  await mkdir(dataDir, { recursive: true });
  if (!existsSync(dataFile)) {
    await writeFile(dataFile, "[]\n", "utf8");
  }
}

async function readSignals() {
  await ensureDataFile();
  try {
    const raw = await readFile(dataFile, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeSignals(signals) {
  await ensureDataFile();
  await writeFile(dataFile, JSON.stringify(signals, null, 2) + "\n", "utf8");
}

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type,x-admin-pin"
  });
  res.end(text);
}

function isAdmin(req) {
  return req.headers["x-admin-pin"] === adminPin;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error("Request body is too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function cleanSignal(input, existing = {}) {
  const stockName = String(input.stockName ?? existing.stockName ?? "").trim().toUpperCase();
  const entryPrice = String(input.entryPrice ?? existing.entryPrice ?? "").trim();
  const targetPrice = String(input.targetPrice ?? existing.targetPrice ?? "").trim();
  const stoploss = String(input.stoploss ?? existing.stoploss ?? "").trim();
  const signalDate = String(input.signalDate ?? existing.signalDate ?? "").trim();
  const status = String(input.status ?? existing.status ?? "active");

  if (!stockName || !entryPrice || !targetPrice || !stoploss || !signalDate) {
    throw new Error("All signal fields are required");
  }

  if (!["active", "targetHit", "stoplossHit"].includes(status)) {
    throw new Error("Invalid status");
  }

  return {
    ...existing,
    id: existing.id || Date.now(),
    stockName,
    entryPrice,
    targetPrice,
    stoploss,
    signalDate,
    status,
    createdAt: existing.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

async function handleApi(req, res, pathname) {
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {});
    return;
  }

  if (pathname === "/api/health") {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === "/api/signals" && req.method === "GET") {
    const signals = await readSignals();
    sendJson(res, 200, signals.sort((a, b) => new Date(b.signalDate) - new Date(a.signalDate)));
    return;
  }

  if (pathname === "/api/signals" && req.method === "POST") {
    if (!isAdmin(req)) {
      sendJson(res, 401, { error: "Invalid admin PIN" });
      return;
    }
    try {
      const input = await readBody(req);
      const signals = await readSignals();
      const next = cleanSignal(input);
      await writeSignals([next, ...signals]);
      sendJson(res, 201, next);
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }
    return;
  }

  const match = pathname.match(/^\/api\/signals\/(\d+)$/);
  if (match) {
    if (!isAdmin(req)) {
      sendJson(res, 401, { error: "Invalid admin PIN" });
      return;
    }

    const id = Number(match[1]);
    const signals = await readSignals();
    const index = signals.findIndex((signal) => signal.id === id);

    if (index === -1) {
      sendJson(res, 404, { error: "Signal not found" });
      return;
    }

    if (req.method === "DELETE") {
      signals.splice(index, 1);
      await writeSignals(signals);
      sendJson(res, 200, { success: true });
      return;
    }

    if (req.method === "PUT" || req.method === "PATCH") {
      try {
        const input = await readBody(req);
        signals[index] = cleanSignal(input, signals[index]);
        await writeSignals(signals);
        sendJson(res, 200, signals[index]);
      } catch (error) {
        sendJson(res, 400, { error: error.message });
      }
      return;
    }
  }

  sendJson(res, 404, { error: "Not found" });
}

async function serveStatic(res, pathname) {
  const safePath = pathname === "/" ? "/client.html" : pathname;
  const resolved = path.normalize(path.join(publicDir, safePath));

  if (!resolved.startsWith(publicDir)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }

  try {
    const file = await readFile(resolved);
    const ext = path.extname(resolved);
    res.writeHead(200, {
      "content-type": mimeTypes[ext] || "application/octet-stream",
      "cache-control": "no-store"
    });
    res.end(file);
  } catch {
    sendJson(res, 404, { error: "Page not found" });
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url.pathname);
    } else {
      await serveStatic(res, url.pathname);
    }
  } catch (error) {
    sendJson(res, 500, { error: error.message || "Server error" });
  }
});

server.listen(port, () => {
  console.log(`Siyaram panels running on http://localhost:${port}`);
  console.log(`Admin PIN: ${adminPin}`);
});
