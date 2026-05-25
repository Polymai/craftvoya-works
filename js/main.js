import { initRouter } from "./lib/router.js";
import { initSession } from "./state/session.js";
import { escapeHtml } from "./ui/components.js";

window.addEventListener("error", (event) => {
  const root = document.getElementById("app");
  root.innerHTML = `<main class="page-error"><section class="page-error__panel"><h1>Craftvoya could not start</h1><p>${escapeHtml(event.message || "A browser error stopped the app.")}</p></section></main>`;
});

async function boot() {
  try {
    await initSession();
    initRouter();
  } catch (error) {
    const root = document.getElementById("app");
    root.innerHTML = `<main class="page-error"><section class="page-error__panel"><h1>Workspace setup needed</h1><p>${escapeHtml(error.message || "The app could not connect to runtime services.")}</p></section></main>`;
  }
}

boot();
