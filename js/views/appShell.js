import { getSessionState, signOutSession } from "../state/session.js";
import { clearWorkScope, enrichProjectScope, getWorkScope, setWorkScope, setWorkScopeFromQuery, workScopeLabel, workScopeValue } from "../state/workScope.js";
import { listCustomers } from "../api/customers.js";
import { listProjects } from "../api/projects.js";
import { navigate } from "../lib/router.js";
import { button, icon, escapeHtml, toast } from "../ui/components.js";
import { renderDashboard, mountDashboard } from "./dashboard.js";
import { renderLeads, mountLeads } from "./leads.js";
import { renderCustomers, mountCustomers } from "./customers.js";
import { renderProjects, mountProjects } from "./projects.js";
import { renderOffersContracts, mountOffersContracts } from "./offersContracts.js";
import { renderPaymentsInvoices, mountPaymentsInvoices } from "./paymentsInvoices.js";
import { renderTasksCalendar, mountTasksCalendar } from "./tasksCalendar.js";
import { renderFilesMessages, mountFilesMessages } from "./filesMessages.js";
import { renderAssistant, mountAssistant } from "./assistant.js";
import { renderSettings, mountSettings } from "./settings.js";

const modules = [
  { key: "dashboard", label: "Start", icon: "dashboard" },
  { key: "leads", label: "Intake", icon: "leads" },
  { key: "offers", label: "Agreements", icon: "offers" },
  { key: "projects", label: "Projects", icon: "projects" },
  { key: "customers", label: "Customers", icon: "customers" },
  { key: "payments", label: "Payments", icon: "payments" },
  { key: "tasks", label: "Tasks", icon: "tasks" },
  { key: "files", label: "Files", icon: "files" },
  { key: "messages", label: "Messages", icon: "message" },
  { key: "assistant", label: "AI Tools", icon: "assistant" },
  { key: "settings", label: "Settings", icon: "settings" },
];

const viewMap = {
  dashboard: { render: renderDashboard, mount: mountDashboard, eyebrow: "", title: "Start" },
  leads: { render: renderLeads, mount: mountLeads, eyebrow: "Pipeline", title: "Project intake" },
  customers: { render: renderCustomers, mount: mountCustomers, eyebrow: "Registry", title: "Customers" },
  projects: { render: renderProjects, mount: mountProjects, eyebrow: "Workspaces", title: "Projects" },
  offers: { render: renderOffersContracts, mount: mountOffersContracts, eyebrow: "Documents", title: "Agreements" },
  contracts: { render: renderOffersContracts, mount: mountOffersContracts, eyebrow: "Documents", title: "Agreements" },
  payments: { render: renderPaymentsInvoices, mount: mountPaymentsInvoices, eyebrow: "Money", title: "Payments" },
  tasks: { render: renderTasksCalendar, mount: mountTasksCalendar, eyebrow: "Work", title: "Tasks" },
  calendar: { render: renderTasksCalendar, mount: mountTasksCalendar, eyebrow: "Work", title: "Tasks" },
  files: { render: renderFilesMessages, mount: mountFilesMessages, eyebrow: "Files", title: "Files" },
  messages: { render: renderFilesMessages, mount: mountFilesMessages, eyebrow: "Communication", title: "Messages" },
  assistant: { render: renderAssistant, mount: mountAssistant, eyebrow: "AI", title: "AI Tools" },
  settings: { render: renderSettings, mount: mountSettings, eyebrow: "Company", title: "Settings" },
};

export function isKnownModule(moduleName) {
  return Boolean(viewMap[moduleName]);
}

function navActiveKey(active) {
  if (active === "contracts") return "offers";
  if (active === "calendar") return "tasks";
  return active;
}

function navItems(active, limit = modules.length) {
  const current = navActiveKey(active);
  return modules.slice(0, limit).map((item) => `
    <button class="nav-item ${current === item.key ? "is-active" : ""}" type="button" data-route="${item.key}" aria-label="${escapeHtml(item.label)}">
      ${icon(item.icon)}
      <span>${escapeHtml(item.label)}</span>
    </button>
  `).join("");
}

function mobileMoreItems(active) {
  const current = navActiveKey(active);
  return modules.slice(5).map((item) => `
    <button class="mobile-menu__item ${current === item.key ? "is-active" : ""}" type="button" data-route="${item.key}">
      ${icon(item.icon)}
      <span>${escapeHtml(item.label)}</span>
    </button>
  `).join("");
}

function scopeInputLabel(scope = getWorkScope()) {
  return workScopeLabel(scope).replace(/^(Project|Customer):\s*/, "");
}

export function renderAppShell(route) {
  const state = getSessionState();
  const active = isKnownModule(route.module) ? route.module : "dashboard";
  const activeNav = navActiveKey(active);
  const view = viewMap[active] || viewMap.dashboard;
  const title = view.title || modules.find((item) => item.key === activeNav)?.label || "Dashboard";
  const workspaceName = state.workspace?.name || "Craftvoya Workspace";
  const role = state.member?.role || state.role || "member";
  const scope = getWorkScope();
  return `<div class="workspace-shell">
    <aside class="sidebar">
      <div class="sidebar__brand">
        <a class="brand-wordmark" href="#/app/dashboard">
          <span class="brand-wordmark__craft">Craftvoya</span>
          <span class="brand-wordmark__works">Works</span>
        </a>
      </div>
      <nav class="sidebar__nav" aria-label="Workspace modules">
        ${navItems(activeNav)}
      </nav>
      <div class="sidebar__foot">
        <div class="workspace-card">
          <strong>${escapeHtml(workspaceName)}</strong>
          <span>${escapeHtml(role)} access</span>
        </div>
        <button id="sidebar-logout" class="button button--secondary" type="button">${icon("logout")}<span>Sign out</span></button>
      </div>
    </aside>
    <div class="workspace-main">
      <header class="topbar">
        <div class="topbar__left">
          ${view.eyebrow ? `<span>${escapeHtml(view.eyebrow)}</span>` : ""}
          <h2>${escapeHtml(title)}</h2>
        </div>
        ${button("Tools", { id: "mobile-top-tools", variant: "secondary", icon: "settings", className: "topbar__tools-trigger", data: 'aria-expanded="false" aria-controls="topbar-actions"' })}
        <div class="topbar__actions" id="topbar-actions">
          <div class="work-scope" aria-label="Work scope">
            <label for="work-scope-select">Scope</label>
            <div class="scope-combobox" id="work-scope-combobox">
              <div class="scope-combobox__control">
                ${icon("search", 16)}
                <input id="work-scope-select" type="search" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="work-scope-list" aria-label="Search work scope" value="${escapeHtml(scopeInputLabel(scope))}" placeholder="Search customers or projects">
                <button class="scope-combobox__toggle" id="work-scope-toggle" type="button" aria-label="Show work scopes">${icon("chevronDown", 16)}</button>
              </div>
              <div class="scope-combobox__list" id="work-scope-list" role="listbox" hidden>
                <div class="scope-combobox__empty">Loading scopes...</div>
              </div>
            </div>
            <button class="work-scope__clear" id="work-scope-clear" type="button" ${scope.type === "all" ? "hidden" : ""}>Clear</button>
          </div>
          ${button("Start Project", { id: "top-new-project", icon: "plus", className: "hide-mobile" })}
          ${active === "assistant" ? "" : button("AI Tools", { id: "top-ai", variant: "soft", icon: "assistant" })}
        </div>
      </header>
      <main class="workspace-content" id="workspace-content">${view.render(route)}</main>
    </div>
    <nav class="mobile-nav" aria-label="Mobile workspace modules">
      ${navItems(active, 5)}
      <button class="nav-item mobile-more-trigger ${modules.slice(5).some((item) => item.key === activeNav) ? "is-active" : ""}" type="button" id="mobile-more" aria-label="More modules" aria-expanded="false">
        ${icon("settings")}
        <span>More</span>
      </button>
    </nav>
    <div class="mobile-menu" id="mobile-menu" hidden>
      <div class="mobile-menu__panel">
        <div class="mobile-menu__head">
          <strong>More modules</strong>
          <button class="button button--ghost icon-only" type="button" id="mobile-menu-close" aria-label="Close mobile menu">${icon("close")}</button>
        </div>
        <div class="mobile-menu__grid">${mobileMoreItems(active)}</div>
      </div>
    </div>
  </div>`;
}

function buildScopeItems(customers = [], projects = []) {
  return [
    { value: "all", type: "all", id: "", label: "All work", meta: "Every customer and project", customerId: "" },
    ...customers.map((customer) => ({
      value: `customer:${customer.id}`,
      type: "customer",
      id: customer.id,
      label: customer.name,
      meta: "Customer",
      customerId: customer.id,
    })),
    ...projects.map((project) => ({
      value: `project:${project.id}`,
      type: "project",
      id: project.id,
      label: project.customers?.name ? `${project.customers.name} / ${project.name}` : project.name,
      meta: "Project",
      customerId: project.customer_id || "",
    })),
  ];
}

function scopeItemSearchText(item) {
  return `${item.label} ${item.meta}`.toLowerCase();
}

function scopeOptionButton(item, selected) {
  return `<button class="scope-combobox__option ${item.value === selected ? "is-selected" : ""}" type="button" role="option" aria-selected="${item.value === selected ? "true" : "false"}" data-scope-value="${escapeHtml(item.value)}">
    <span>${escapeHtml(item.label)}</span>
    <small>${escapeHtml(item.meta)}</small>
  </button>`;
}

function currentRouteWithoutScopeQuery() {
  const raw = window.location.hash.replace(/^#/, "") || "/app/dashboard";
  const [pathPart, queryPart = ""] = raw.split("?");
  const params = new URLSearchParams(queryPart);
  params.delete("project");
  params.delete("customer");
  const nextQuery = params.toString();
  return `${pathPart}${nextQuery ? `?${nextQuery}` : ""}`;
}

async function hydrateWorkScopeSelector() {
  const combo = document.getElementById("work-scope-combobox");
  const input = document.getElementById("work-scope-select");
  const toggle = document.getElementById("work-scope-toggle");
  const list = document.getElementById("work-scope-list");
  if (!combo || !input || !toggle || !list) return;
  try {
    const [customers, projects] = await Promise.all([listCustomers(), listProjects()]);
    const scope = enrichProjectScope(projects, getWorkScope());
    const items = buildScopeItems(customers, projects);
    let selected = workScopeValue(scope);
    let filteredItems = items;
    input.value = scopeInputLabel(scope);
    const clear = document.getElementById("work-scope-clear");
    if (clear) clear.hidden = scope.type === "all";

    const chooseItem = (item) => {
      if (!item) return;
      if (item.type === "all") clearWorkScope();
      if (item.type === "customer") setWorkScope({ type: "customer", id: item.id, label: item.label });
      if (item.type === "project") {
        setWorkScope({ type: "project", id: item.id, label: item.label, customerId: item.customerId });
      }
      navigate(currentRouteWithoutScopeQuery());
    };

    const renderOptions = (query = "") => {
      const normalized = query.trim().toLowerCase();
      selected = workScopeValue(getWorkScope());
      filteredItems = items.filter((item) => !normalized || scopeItemSearchText(item).includes(normalized));
      list.innerHTML = filteredItems.length
        ? filteredItems.map((item) => scopeOptionButton(item, selected)).join("")
        : `<div class="scope-combobox__empty">No matching scope</div>`;
      list.querySelectorAll("[data-scope-value]").forEach((option) => {
        option.addEventListener("click", () => chooseItem(filteredItems.find((item) => item.value === option.dataset.scopeValue)));
      });
    };

    const openList = () => {
      const currentLabel = scopeInputLabel(getWorkScope());
      renderOptions(input.value === currentLabel ? "" : input.value);
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
    };

    const closeList = (reset = true) => {
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      if (reset) input.value = scopeInputLabel(getWorkScope());
    };

    renderOptions();
    input.addEventListener("focus", () => {
      input.select();
      openList();
    });
    input.addEventListener("input", () => openList());
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeList();
      }
      if (event.key === "Enter") {
        event.preventDefault();
        if (!list.hidden) chooseItem(filteredItems[0]);
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (list.hidden) openList();
        list.querySelector("[data-scope-value]")?.focus();
      }
    });
    toggle.addEventListener("click", () => {
      if (list.hidden) {
        input.focus();
        openList();
      } else {
        closeList();
        input.focus();
      }
    });
    list.addEventListener("keydown", (event) => {
      const options = [...list.querySelectorAll("[data-scope-value]")];
      const index = options.indexOf(document.activeElement);
      if (event.key === "Escape") {
        event.preventDefault();
        closeList();
        input.focus();
      }
      if (event.key === "Enter") {
        event.preventDefault();
        document.activeElement?.click?.();
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        options[Math.min(options.length - 1, index + 1)]?.focus();
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        if (index <= 0) input.focus();
        else options[index - 1]?.focus();
      }
    });
    combo.addEventListener("focusout", () => {
      window.setTimeout(() => {
        if (!combo.contains(document.activeElement)) closeList();
      }, 0);
    });
  } catch (error) {
    input.value = error.message || "Scope unavailable";
    input.disabled = true;
    toggle.disabled = true;
  }
}

export function mountAppShell(route) {
  setWorkScopeFromQuery(route.query || {});
  const active = isKnownModule(route.module) ? route.module : "dashboard";
  document.querySelectorAll("[data-route]").forEach((element) => {
    element.addEventListener("click", () => navigate(`/app/${element.dataset.route}`));
  });
  document.getElementById("top-new-project")?.addEventListener("click", () => navigate("/app/leads?action=new"));
  document.getElementById("top-ai")?.addEventListener("click", () => navigate("/app/assistant"));
  document.getElementById("mobile-top-tools")?.addEventListener("click", (event) => {
    const trigger = event.currentTarget;
    const topbar = trigger.closest(".topbar");
    const open = !topbar?.classList.contains("is-tools-open");
    topbar?.classList.toggle("is-tools-open", open);
    trigger.setAttribute("aria-expanded", String(open));
  });
  document.getElementById("work-scope-clear")?.addEventListener("click", () => {
    clearWorkScope();
    navigate(currentRouteWithoutScopeQuery());
  });
  hydrateWorkScopeSelector();
  document.getElementById("mobile-more")?.addEventListener("click", () => {
    const menu = document.getElementById("mobile-menu");
    const trigger = document.getElementById("mobile-more");
    const open = menu.hasAttribute("hidden");
    menu.toggleAttribute("hidden", !open);
    trigger.setAttribute("aria-expanded", String(open));
  });
  document.getElementById("mobile-menu-close")?.addEventListener("click", () => {
    document.getElementById("mobile-menu")?.setAttribute("hidden", "");
    document.getElementById("mobile-more")?.setAttribute("aria-expanded", "false");
  });
  document.getElementById("sidebar-logout")?.addEventListener("click", async () => {
    await signOutSession();
    toast("Signed out.");
    navigate("/");
  });
  viewMap[active]?.mount?.(route);
}
