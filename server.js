import ws from "ws";
import { createClient } from "@supabase/supabase-js";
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
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
  {
    realtime: {
      transport: ws
    }
  }
);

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
  const { data, error } = await supabase
    .from("signals")
    .select("*")
    .order("signal_date", { ascending: false });

  if (error) {
    console.error(error);
    return [];
  }

  return (data || []).map((signal) => ({
    id: signal.id,
    stockName: signal.stock_name,
    entryPrice: signal.entry_price,
    targetPrice: signal.target_price,
    stoploss: signal.stoploss,
    signalDate: signal.signal_date,
    status: signal.status,
    createdAt: signal.created_at,
    updatedAt: signal.created_at
  }));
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
  const next = cleanSignal(input);

  const { data, error } = await supabase
    .from("signals")
    .insert([
      {
        stock_name: next.stockName,
        entry_price: Number(next.entryPrice),
        target_price: Number(next.targetPrice),
        stoploss: Number(next.stoploss),
        signal_date: next.signalDate,
        status: next.status
      }
    ])
    .select()
    .single();

  if (error) throw error;

  sendJson(res, 201, {
    id: data.id,
    stockName: data.stock_name,
    entryPrice: data.entry_price,
    targetPrice: data.target_price,
    stoploss: data.stoploss,
    signalDate: data.signal_date,
    status: data.status,
    createdAt: data.created_at
  });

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
     const { error } = await supabase
  .from("signals")
  .delete()
  .eq("id", id);

if (error) {
  sendJson(res, 400, { error: error.message });
  return;
}

sendJson(res, 200, { success: true });
return;
    }

    if (req.method === "PUT" || req.method === "PATCH") {
      try {
  const input = await readBody(req);
  const updated = cleanSignal(input, signals[index]);

  const { data, error } = await supabase
    .from("signals")
    .update({
      stock_name: updated.stockName,
      entry_price: Number(updated.entryPrice),
      target_price: Number(updated.targetPrice),
      stoploss: Number(updated.stoploss),
      signal_date: updated.signalDate,
      status: updated.status
    })
    .eq("id", id)
    .select()
    .single();

  if (error) throw error;

  sendJson(res, 200, {
    id: data.id,
    stockName: data.stock_name,
    entryPrice: data.entry_price,
    targetPrice: data.target_price,
    stoploss: data.stoploss,
    signalDate: data.signal_date,
    status: data.status,
    createdAt: data.created_at
  });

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
