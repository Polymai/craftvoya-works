import { getPendingInvite, getSessionState, hasWorkspaceAccess, subscribe } from "../state/session.js";
import { setWorkScopeFromQuery } from "../state/workScope.js";
import { renderLanding, mountLanding } from "../views/landing.js";
import { renderAuth, mountAuth, renderCompleteSignup, mountCompleteSignup } from "../views/auth.js";
import { renderAppShell, mountAppShell, isKnownModule } from "../views/appShell.js";
import { renderPortal, mountPortal } from "../views/portal.js";
import { renderInvite, mountInvite } from "../views/invite.js";

let routeRenderScheduled = false;

export function navigate(path) {
  const normalized = path.startsWith("#") ? path : `#${path}`;
  if (window.location.hash === normalized) {
    renderRoute();
  } else {
    window.location.hash = normalized;
  }
}

export function parseRoute() {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  const [pathPart, queryPart = ""] = raw.split("?");
  const parts = pathPart.split("/").filter(Boolean);
  const query = Object.fromEntries(new URLSearchParams(queryPart).entries());
  if (!parts.length) return { section: "landing", module: "", params: {}, query };
  if (parts[0] === "auth") return { section: "auth", module: query.mode || "login", params: {}, query };
  if (parts[0] === "invite") return { section: "invite", module: "invite", params: { token: parts[1] || "" }, query };
  if (parts[0] === "portal") return { section: "portal", module: "portal", params: { code: parts[1] || "" }, query };
  if (parts[0] === "app") return { section: "app", module: isKnownModule(parts[1]) ? parts[1] : "dashboard", params: { id: parts[2] || "" }, query };
  return { section: "landing", module: "", params: {}, query };
}

function renderLoading() {
  document.getElementById("app").innerHTML = `<main class="boot-screen"><div class="brand-wordmark"><span class="brand-wordmark__craft">Craftvoya</span><span class="brand-wordmark__works">Works</span></div><p>Opening the workspace...</p></main>`;
}

export function renderRoute() {
  if (routeRenderScheduled) return;
  routeRenderScheduled = true;
  window.requestAnimationFrame(() => {
    routeRenderScheduled = false;
    const state = getSessionState();
    const route = parseRoute();
    const root = document.getElementById("app");
    const pendingInvite = getPendingInvite();

    if (state.loading && !state.ready) {
      renderLoading();
      return;
    }

    if (state.user && pendingInvite?.token && route.section !== "invite") {
      navigate(`/invite/${pendingInvite.token}`);
      return;
    }

    if (route.section === "app") {
      if (!state.user) {
        root.innerHTML = renderAuth("login");
        mountAuth("login");
        return;
      }
      if (!hasWorkspaceAccess()) {
        root.innerHTML = renderCompleteSignup();
        mountCompleteSignup();
        return;
      }
      setWorkScopeFromQuery(route.query || {});
      root.innerHTML = renderAppShell(route);
      mountAppShell(route);
      return;
    }

    if (route.section === "auth") {
      if (state.user && hasWorkspaceAccess()) {
        navigate("/app/dashboard");
        return;
      }
      if (state.user && !hasWorkspaceAccess()) {
        root.innerHTML = renderCompleteSignup();
        mountCompleteSignup();
        return;
      }
      root.innerHTML = renderAuth(route.module);
      mountAuth(route.module);
      return;
    }

    if (route.section === "invite") {
      root.innerHTML = renderInvite(route);
      mountInvite(route);
      return;
    }

    if (route.section === "portal") {
      root.innerHTML = renderPortal(route);
      mountPortal(route);
      return;
    }

    root.innerHTML = renderLanding();
    mountLanding();
  });
}

export function initRouter() {
  window.addEventListener("hashchange", renderRoute);
  subscribe(renderRoute);
  renderRoute();
}
