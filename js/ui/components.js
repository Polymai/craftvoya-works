export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function icon(name, size = 18) {
  const paths = {
    dashboard: "M4 4h7v7H4V4Zm9 0h7v4h-7V4ZM4 13h7v7H4v-7Zm9-3h7v10h-7V10Z",
    leads: "M12 3v18M4 8h16M6 16h12",
    customers: "M16 11a4 4 0 1 0-8 0M5 21a7 7 0 0 1 14 0",
    projects: "M4 6h7l2 3h7v11H4V6Z",
    offers: "M7 3h10v18H7V3Zm3 5h4M10 12h4M10 16h3",
    payments: "M4 7h16v10H4V7Zm0 3h16M8 15h3",
    tasks: "M5 7l2 2 4-4M13 8h6M5 15l2 2 4-4M13 16h6",
    files: "M7 3h7l4 4v14H7V3Zm7 0v5h5",
    assistant: "M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3Zm-6 12l.9 2.1L9 18l-2.1.9L6 21l-.9-2.1L3 18l2.1-.9L6 15Z",
    settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v3M12 18v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M3 12h3M18 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1",
    plus: "M12 5v14M5 12h14",
    close: "M6 6l12 12M18 6 6 18",
    chevronDown: "M6 9l6 6 6-6",
    search: "M11 19a8 8 0 1 1 5.7-2.3L21 21",
    spark: "M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3Z",
    upload: "M12 16V4M7 9l5-5 5 5M5 20h14",
    logout: "M10 5H5v14h5M14 8l4 4-4 4M18 12H9",
    portal: "M4 5h16v14H4V5Zm4 4h8M8 13h5",
    calendar: "M7 3v4M17 3v4M4 8h16M5 5h14v16H5V5Z",
    message: "M4 5h16v11H8l-4 4V5Z",
    print: "M7 8V3h10v5M7 17H5v-7h14v7h-2M7 14h10v7H7v-7Z",
  };
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name] || paths.dashboard}"></path></svg>`;
}

export function button(label, options = {}) {
  const variant = options.variant ? ` button--${options.variant}` : "";
  const wide = options.wide ? " button--wide" : "";
  const iconHtml = options.icon ? icon(options.icon) : "";
  const attrs = [
    options.id ? `id="${escapeHtml(options.id)}"` : "",
    options.type ? `type="${escapeHtml(options.type)}"` : 'type="button"',
    options.className ? `class="button${variant}${wide} ${escapeHtml(options.className)}"` : `class="button${variant}${wide}"`,
    options.disabled ? "disabled" : "",
    options.data ? options.data : "",
  ].filter(Boolean).join(" ");
  return `<button ${attrs}>${iconHtml}<span>${escapeHtml(label)}</span></button>`;
}

export function linkButton(label, href, options = {}) {
  const variant = options.variant ? ` button--${options.variant}` : "";
  return `<a class="button${variant}" href="${escapeHtml(href)}">${options.icon ? icon(options.icon) : ""}<span>${escapeHtml(label)}</span></a>`;
}

export function statusPill(status, tone = "info") {
  return `<span class="status-pill" data-tone="${escapeHtml(tone)}">${escapeHtml(status)}</span>`;
}

export function metricCard(label, value, note = "") {
  return `<article class="metric-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(note)}</small></article>`;
}

export function emptyState(title, message, actionHtml = "") {
  return `<section class="empty-state"><h3>${escapeHtml(title)}</h3><p>${escapeHtml(message)}</p>${actionHtml}</section>`;
}

export function loadingState(message = "Loading workspace data...") {
  return `<section class="loading-state"><h3>Loading</h3><p>${escapeHtml(message)}</p></section>`;
}

export function processLoader(message = "Working...") {
  return `<div class="process-loader" role="status" aria-live="polite">
    <span class="process-loader__spinner" aria-hidden="true"></span>
    <span>${escapeHtml(message)}</span>
  </div>`;
}

export function workflowRail(steps = [], current = 0, note = "", options = {}) {
  const safeSteps = Array.isArray(steps) && steps.length ? steps : ["Lead", "Agreement", "Signature", "Work"];
  const safeCurrent = Math.min(safeSteps.length - 1, Math.max(0, Number(current || 0)));
  const progress = `${safeSteps.length > 1 ? Math.round((safeCurrent / (safeSteps.length - 1)) * 100) : 0}%`;
  const tone = options.tone || "info";
  const label = options.label || "Workflow progress";
  const extraClass = options.className ? ` ${escapeHtml(options.className)}` : "";
  return `<div class="offer-flow workflow-rail${extraClass}" data-tone="${escapeHtml(tone)}" style="--flow-progress: ${progress}">
    <div class="offer-flow__steps" aria-label="${escapeHtml(label)}">
      ${safeSteps.map((step, index) => {
        const state = index < safeCurrent ? "complete" : index === safeCurrent ? "active" : "pending";
        return `<span class="offer-flow__step" data-state="${escapeHtml(state)}"><span class="offer-flow__dot"></span><span>${escapeHtml(step)}</span></span>`;
      }).join("")}
    </div>
    ${note ? `<p>${escapeHtml(note)}</p>` : ""}
  </div>`;
}

export function setupState(title, message, actionHtml = "") {
  return `<section class="setup-state"><h3>${escapeHtml(title)}</h3><p>${escapeHtml(message)}</p>${actionHtml}</section>`;
}

export function renderTable(columns, rows, emptyMessage = "No records yet.") {
  if (!rows.length) return emptyState("Nothing here yet", emptyMessage);
  const head = columns.map((col) => `<th>${escapeHtml(col.label)}</th>`).join("");
  const body = rows.map((row) => `<tr>${columns.map((col) => {
    const value = col.render ? col.render(row) : escapeHtml(row[col.key]);
    return `<td data-label="${escapeHtml(col.label)}"><div class="table-cell-content">${value}</div></td>`;
  }).join("")}</tr>`).join("");
  return `<div class="table-wrap"><table class="data-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

export function timeline(items) {
  if (!items.length) return emptyState("No project activity yet", "Project changes and customer-visible updates will appear here automatically.");
  return `<div class="timeline">${items.map((item) => `
    <article class="timeline-item">
      <span class="timeline-item__dot"></span>
      <div>
        <h4>${escapeHtml(item.title)}</h4>
        <p>${escapeHtml(item.body || item.note || "")}</p>
        ${item.meta ? `<small>${escapeHtml(item.meta)}</small>` : ""}
      </div>
    </article>
  `).join("")}</div>`;
}

export function modal(title, bodyHtml, footerHtml = "") {
  return `<div class="modal-backdrop" data-modal-backdrop>
    <section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <header class="modal__head">
        <h2 id="modal-title">${escapeHtml(title)}</h2>
        <button class="button button--ghost icon-only" type="button" data-modal-close aria-label="Close dialog">${icon("close")}</button>
      </header>
      <div class="modal__body">${bodyHtml}${footerHtml}</div>
    </section>
  </div>`;
}

export function showModal(title, bodyHtml, footerHtml = "") {
  const root = document.getElementById("modal-root");
  root.innerHTML = modal(title, bodyHtml, footerHtml);
  document.body.classList.add("modal-open");
  root.querySelectorAll("[data-modal-close], [data-modal-backdrop]").forEach((element) => {
    element.addEventListener("click", (event) => {
      if (event.target === element || element.hasAttribute("data-modal-close")) closeModal();
    });
  });
}

export function closeModal() {
  const root = document.getElementById("modal-root");
  root.innerHTML = "";
  document.body.classList.remove("modal-open");
}

export function toast(message, tone = "success") {
  const root = document.getElementById("toast-root");
  const node = document.createElement("div");
  node.className = "toast";
  node.dataset.tone = tone;
  node.textContent = message;
  root.appendChild(node);
  window.setTimeout(() => node.remove(), 4200);
}

export function showPageLoader(message = "Working...") {
  let root = document.getElementById("page-loader-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "page-loader-root";
    document.body.appendChild(root);
  }
  root.hidden = false;
  root.innerHTML = `<div class="page-loader" role="status" aria-live="polite" aria-label="${escapeHtml(message)}">
    <div class="page-loader__panel">${processLoader(message)}</div>
  </div>`;
  document.body.classList.add("page-loader-open");
  return root;
}

export function hidePageLoader() {
  const root = document.getElementById("page-loader-root");
  if (root) {
    root.hidden = true;
    root.innerHTML = "";
  }
  document.body.classList.remove("page-loader-open");
}

export function getFormData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

export function setBusy(buttonElement, busy, busyLabel = "Working...") {
  if (!buttonElement) return;
  if (busy) {
    if (!buttonElement.dataset.originalHtml) {
      buttonElement.dataset.originalLabel = buttonElement.textContent;
      buttonElement.dataset.originalHtml = buttonElement.innerHTML;
      buttonElement.dataset.originalDisabled = buttonElement.disabled ? "true" : "false";
    }
    buttonElement.disabled = true;
    buttonElement.classList.add("is-busy");
    buttonElement.setAttribute("aria-busy", "true");
    buttonElement.innerHTML = `<span class="button__spinner" aria-hidden="true"></span><span>${escapeHtml(busyLabel)}</span>`;
  } else {
    buttonElement.disabled = buttonElement.dataset.originalDisabled === "true";
    buttonElement.classList.remove("is-busy");
    buttonElement.removeAttribute("aria-busy");
    const originalHtml = buttonElement.dataset.originalHtml;
    const original = buttonElement.dataset.originalLabel;
    if (originalHtml) buttonElement.innerHTML = originalHtml;
    else if (original) buttonElement.textContent = original;
    delete buttonElement.dataset.originalHtml;
    delete buttonElement.dataset.originalLabel;
    delete buttonElement.dataset.originalDisabled;
  }
}

export function formatMoney(cents, currency = "SEK") {
  const amount = Number(cents || 0) / 100;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "SEK", maximumFractionDigits: 0 }).format(amount);
}

export function dateLabel(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}
