let editingId = null;
let filter = "all";
let signalsCache = [];

const adminPinKey = "siyaram.admin.pin";
const clientPinKey = "siyaram.client.pin";
const clientPin = "1234";

function adminPin() {
  return sessionStorage.getItem(adminPinKey) || "";
}

async function api(path, options = {}) {
  const headers = {
    "content-type": "application/json",
    ...(options.headers || {})
  };

  if (adminPin()) {
    headers["x-admin-pin"] = adminPin();
  }

  const response = await fetch(path, {
    ...options,
    headers
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }
  return data;
}

async function loadSignals() {
  signalsCache = await api("/api/signals");
  return signalsCache;
}

function statusLabel(status) {
  return {
    active: "Active",
    targetHit: "Target Hit",
    stoplossHit: "Stoploss Hit"
  }[status] || status;
}

function money(value) {
  const number = Number(value);
  return Number.isFinite(number) ? `Rs. ${number.toFixed(2)}` : `Rs. ${value}`;
}

function stats(signals) {
  return {
    total: signals.length,
    active: signals.filter((signal) => signal.status === "active").length,
    targetHit: signals.filter((signal) => signal.status === "targetHit").length,
    stoplossHit: signals.filter((signal) => signal.status === "stoplossHit").length
  };
}

function statsHtml(signals) {
  const data = stats(signals);
  return `
    <section class="stats" aria-label="Signal statistics">
      <div class="stat"><span>Total Signals</span><strong>${data.total}</strong></div>
      <div class="stat"><span>Active</span><strong>${data.active}</strong></div>
      <div class="stat"><span>Target Hit</span><strong>${data.targetHit}</strong></div>
      <div class="stat"><span>Stoploss Hit</span><strong>${data.stoplossHit}</strong></div>
    </section>
  `;
}

function filtersHtml() {
  return `
    <div class="filters" aria-label="Signal filters">
      ${["all", "active", "targetHit", "stoplossHit"].map((value) => `
        <button class="btn ${filter === value ? "active" : ""}" data-filter="${value}">
          ${value === "all" ? "All Signals" : statusLabel(value)}
        </button>
      `).join("")}
    </div>
  `;
}

function signalCard(signal, mode) {
  return `
    <article class="signal-card">
      <div class="signal-top">
        <div>
          <h3>${escapeHtml(signal.stockName)}</h3>
          <div class="date">${new Date(signal.signalDate).toLocaleDateString("en-IN")}</div>
        </div>
        <span class="badge ${signal.status}">${statusLabel(signal.status)}</span>
      </div>
      <div class="levels">
        <div class="level"><span>Entry</span><strong>${money(signal.entryPrice)}</strong></div>
        <div class="level"><span>Target</span><strong>${money(signal.targetPrice)}</strong></div>
        <div class="level"><span>Stoploss</span><strong>${money(signal.stoploss)}</strong></div>
      </div>
      ${mode === "admin" ? `
        <div class="card-actions">
          <button class="btn" data-edit="${signal.id}">Edit</button>
          <select data-status="${signal.id}" aria-label="Update status">
            <option value="active" ${signal.status === "active" ? "selected" : ""}>Active</option>
            <option value="targetHit" ${signal.status === "targetHit" ? "selected" : ""}>Target Hit</option>
            <option value="stoplossHit" ${signal.status === "stoplossHit" ? "selected" : ""}>Stoploss Hit</option>
          </select>
          <button class="btn danger" data-delete="${signal.id}">Delete</button>
        </div>
      ` : ""}
    </article>
  `;
}

function cardsHtml(signals, mode) {
  const visible = filter === "all" ? signals : signals.filter((signal) => signal.status === filter);
  if (!visible.length) {
    return `<div class="empty">No signals found.</div>`;
  }
  return `<section class="cards">${visible.map((signal) => signalCard(signal, mode)).join("")}</section>`;
}

function bindFilters(mode) {
  document.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      filter = button.dataset.filter;
      mode === "admin" ? renderAdmin() : renderClient();
    });
  });
}

function pinGateHtml(error = "") {
  return `
    <section class="section-head">
      <div>
        <h2>Admin Login</h2>
        <p>Enter admin PIN to post and manage signals.</p>
      </div>
      <a class="btn" href="/client.html">Open Client Panel</a>
    </section>
    <form class="pin-box" id="pinForm">
      <label>Admin PIN
        <input name="pin" type="password" placeholder="Enter PIN" required />
      </label>
      ${error ? `<div class="error">${escapeHtml(error)}</div>` : ""}
      <button class="btn primary" type="submit">Unlock Admin</button>
    </form>
  `;
}

async function renderAdmin(error = "") {
  if (!adminPin()) {
    document.getElementById("app").innerHTML = pinGateHtml(error);
    document.getElementById("pinForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const pin = new FormData(event.currentTarget).get("pin");
      sessionStorage.setItem(adminPinKey, String(pin));
      try {
        await loadSignals();
        renderAdmin();
      } catch (requestError) {
        sessionStorage.removeItem(adminPinKey);
        renderAdmin(requestError.message);
      }
    });
    return;
  }

  try {
    await loadSignals();
  } catch (requestError) {
    document.getElementById("app").innerHTML = pinGateHtml(requestError.message);
    sessionStorage.removeItem(adminPinKey);
    return;
  }

  const editing = signalsCache.find((signal) => signal.id === editingId);
  document.getElementById("app").innerHTML = `
    <section class="section-head">
      <div>
        <h2>Admin Panel</h2>
        <p>Post and manage signals. Client panel reads from the same online backend.</p>
      </div>
      <div class="nav">
        <a class="btn primary" href="/client.html" target="_blank" rel="noreferrer">Open Client Panel</a>
        <button class="btn" id="lockAdmin">Lock Admin</button>
      </div>
    </section>
    ${statsHtml(signalsCache)}
    <section class="workspace">
      <aside class="panel">
        <h3>${editing ? "Edit Signal" : "New Signal"}</h3>
        <form id="signalForm">
          <label>Stock Name
            <input name="stockName" value="${editing ? escapeAttr(editing.stockName) : ""}" placeholder="Example: RELIANCE" required />
          </label>
          <label>Entry Price
            <input name="entryPrice" value="${editing ? escapeAttr(editing.entryPrice) : ""}" inputmode="decimal" placeholder="2890" required />
          </label>
          <label>Target Price
            <input name="targetPrice" value="${editing ? escapeAttr(editing.targetPrice) : ""}" inputmode="decimal" placeholder="2985" required />
          </label>
          <label>Stoploss
            <input name="stoploss" value="${editing ? escapeAttr(editing.stoploss) : ""}" inputmode="decimal" placeholder="2838" required />
          </label>
          <label>Signal Date
            <input name="signalDate" type="date" value="${editing ? editing.signalDate : new Date().toISOString().slice(0, 10)}" required />
          </label>
          <label>Status
            <select name="status">
              <option value="active" ${editing?.status === "active" ? "selected" : ""}>Active</option>
              <option value="targetHit" ${editing?.status === "targetHit" ? "selected" : ""}>Target Hit</option>
              <option value="stoplossHit" ${editing?.status === "stoplossHit" ? "selected" : ""}>Stoploss Hit</option>
            </select>
          </label>
          <div class="form-actions">
            <button class="btn primary" type="submit">${editing ? "Save Changes" : "Post Signal"}</button>
            <button class="btn" type="button" id="resetForm">Clear</button>
          </div>
          <p class="notice">Client panel is separate and read-only.</p>
        </form>
      </aside>
      <section>
        ${filtersHtml()}
        ${cardsHtml(signalsCache, "admin")}
      </section>
    </section>
  `;
  bindFilters("admin");
  bindAdminEvents();
}

function bindAdminEvents() {
  document.getElementById("lockAdmin").addEventListener("click", () => {
    sessionStorage.removeItem(adminPinKey);
    editingId = null;
    renderAdmin();
  });

  document.querySelectorAll("[data-edit]").forEach((button) => {
    button.addEventListener("click", () => {
      editingId = Number(button.dataset.edit);
      renderAdmin();
    });
  });

  document.querySelectorAll("[data-delete]").forEach((button) => {
    button.addEventListener("click", async () => {
      await api(`/api/signals/${button.dataset.delete}`, { method: "DELETE" });
      if (editingId === Number(button.dataset.delete)) editingId = null;
      renderAdmin();
    });
  });

  document.querySelectorAll("[data-status]").forEach((select) => {
    select.addEventListener("change", async () => {
      await api(`/api/signals/${select.dataset.status}`, {
        method: "PATCH",
        body: JSON.stringify({ status: select.value })
      });
      renderAdmin();
    });
  });

  document.getElementById("signalForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const payload = {
      stockName: String(formData.get("stockName")).trim().toUpperCase(),
      entryPrice: String(formData.get("entryPrice")).trim(),
      targetPrice: String(formData.get("targetPrice")).trim(),
      stoploss: String(formData.get("stoploss")).trim(),
      signalDate: String(formData.get("signalDate")),
      status: String(formData.get("status"))
    };

    if (editingId) {
      await api(`/api/signals/${editingId}`, {
        method: "PUT",
        body: JSON.stringify(payload)
      });
    } else {
      await api("/api/signals", {
        method: "POST",
        body: JSON.stringify(payload)
      });
    }

    editingId = null;
    renderAdmin();
  });

  document.getElementById("resetForm").addEventListener("click", () => {
    editingId = null;
    renderAdmin();
  });
}

async function renderClient() {
  try {
    await loadSignals();
    document.getElementById("app").innerHTML = `
      <section class="section-head">
        <div>
          <h2>Client Panel</h2>
          <p>Read-only live signal board connected to admin posts.</p>
        </div>
        <a class="btn" href="/admin.html" target="_blank" rel="noreferrer">Open Admin Panel</a>
      </section>
      ${statsHtml(signalsCache)}
      ${filtersHtml()}
      ${cardsHtml(signalsCache, "client")}
    `;
    bindFilters("client");
  } catch (error) {
    document.getElementById("app").innerHTML = `<div class="empty">Unable to load signals: ${escapeHtml(error.message)}</div>`;
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttr(value) {
  return escapeHtml(value);
}

window.SiyaramApp = {
  renderAdmin,
  renderClient
};
