import { button, icon, linkButton } from "../ui/components.js";
import { navigate } from "../lib/router.js";

const heroImageUrl = new URL("../../assets/hero.png", import.meta.url).href;

const features = [
  ["AI tools", "Create project intake drafts, agreement drafts, project updates, and added-work notes with a review step before anything is saved or sent.", "assistant"],
  ["Customer Portals", "Customers can sign agreements, request changes, see updates, upload files, message the team, and review payment requests.", "portal"],
  ["Agreements", "Create one customer-facing agreement from project intake, review price and terms, then send it for signature.", "offers"],
  ["Projects", "Start work after agreement acceptance, then track scope, tasks, files, updates, and team ownership in one place.", "projects"],
  ["Images & Video", "Upload site media and documents into private project folders with team or customer visibility.", "files"],
  ["Payment Requests", "Create manual deposit and invoice-light requests with bank, Swish, or invoice instructions, then mark money received.", "payments"],
  ["Team Collaboration", "Invite workers by email, assign tasks, and keep internal notes separate from customer messages.", "customers"],
  ["Dated Tasks", "Add dates to tasks that need a specific day, without managing a second calendar.", "tasks"],
];

const processSteps = [
  ["1", "Project intake", "Capture the job request manually or with AI, including contact details, address, scope notes, and budget signals."],
  ["2", "Agreement", "Turn the intake into one reviewed agreement with price, VAT, terms, scope, and AI draft help."],
  ["3", "Signature", "Send the agreement to the customer so they can sign it or request changes from the portal."],
  ["4", "Project", "Start active work after signature, then manage tasks, files, messages, portal updates, and payment requests."],
];

const plans = [
  ["Free", "$0", ["2 active projects", "10 customers", "1 team seat", "10 AI actions/month"]],
  ["Pro", "$29", ["25 active projects", "250 customers", "3 team seats", "200 AI actions/month"]],
  ["Team", "$79", ["100 active projects", "1,000 customers", "10 team seats", "1,000 AI actions/month"]],
];

export function renderLanding() {
  return `<main class="landing">
    <header class="landing-nav">
      <div class="landing-nav__inner">
        <a class="brand-wordmark" href="#/" aria-label="Craftvoya Works home">
          <span class="brand-wordmark__craft">Craftvoya</span>
          <span class="brand-wordmark__works">Works</span>
        </a>
        <nav class="landing-nav__links" aria-label="Landing sections">
          <a href="#process">Process</a>
          <a href="#features">Features</a>
          <a href="#ai">AI</a>
          <a href="#pricing">Pricing</a>
          <a href="#/auth?mode=login">Sign in</a>
        </nav>
      </div>
    </header>

    <section class="landing-hero">
      <img class="landing-hero__image" src="${heroImageUrl}" alt="Modern contractor team reviewing a project plan on site">
      <div class="landing-hero__content">
        <div class="landing-hero__copy">
          <span class="eyebrow">Project intake to signed work</span>
          <h1>Move every job from request to signed project</h1>
          <p>Capture requests, draft agreements, start project work after signature, and keep customers updated with files, messages, approvals, and payment requests.</p>
          <div class="landing-hero__actions">
            ${button("Start Free", { id: "landing-start", icon: "plus" })}
          </div>
        </div>
        <div class="landing-hero__metrics" aria-label="Product highlights">
          <div class="landing-metric"><strong>Intake</strong><span>capture the request</span></div>
          <div class="landing-metric"><strong>Agreement</strong><span>price and sign scope</span></div>
          <div class="landing-metric"><strong>Project</strong><span>start work after signature</span></div>
        </div>
      </div>
    </section>

    <section id="process" class="landing-section process-section">
      <div class="landing-section__header">
        <h2>The project starts as intake.</h2>
        <p>Craftvoya keeps intake and agreements separate from active project work, so contractors do not start work before the agreement is signed.</p>
      </div>
      <div class="process-grid">
        ${processSteps.map(([number, title, copy]) => `
          <article class="process-card">
            <span>${number}</span>
            <h3>${title}</h3>
            <p>${copy}</p>
          </article>`).join("")}
      </div>
    </section>

    <section id="features" class="landing-section">
      <div class="landing-section__header">
        <h2>Practical tools for small contractor teams.</h2>
        <p>Craftvoya connects the records and actions used every day: project intake, customers, documents, active projects, messages, files, tasks, and payment requests.</p>
      </div>
      <div class="feature-grid">
        ${features.map(([title, copy, iconName]) => `
          <article class="feature-card">
            <div class="feature-card__icon">${icon(iconName)}</div>
            <h3>${title}</h3>
            <p>${copy}</p>
          </article>`).join("")}
      </div>
    </section>

    <section id="ai" class="ai-band">
      <div class="landing-section">
        <div class="landing-section__header">
          <h2>AI help where drafts slow work down.</h2>
          <p>AI drafts intake notes, agreement text, project descriptions, and added-work notes. The contractor reviews the output before saving records or sending anything to a customer.</p>
        </div>
        <div class="ai-grid">
          <article class="ai-card"><h3>Project intake</h3><p>Extract customer, contact, address, scope, missing information, and next action from a message or call note.</p></article>
          <article class="ai-card"><h3>Project draft</h3><p>Turn reviewed customer context into a project name, description, risks, assumptions, and internal budget signal.</p></article>
          <article class="ai-card"><h3>Agreement draft</h3><p>Use intake details and estimate inputs to draft scope, total price, VAT, assumptions, and customer-facing terms.</p></article>
        </div>
      </div>
    </section>

    <section class="portal-section">
      <div class="landing-section">
        <div class="landing-section__header">
          <h2>A portal before and after work starts.</h2>
          <p>Customers can sign agreements, request changes, see visible updates, upload files, send messages, and review payment requests.</p>
        </div>
        <div class="portal-preview">
          <article class="portal-card">
            <h3>Kitchen renovation</h3>
            <p>Active project, 68% complete</p>
            <div class="progress-bar"><span style="--progress: 68%"></span></div>
            <div class="portal-card__timeline">
              <div class="portal-step"><span>Demolition completed</span><span>Done</span></div>
              <div class="portal-step"><span>Electrical rough-in</span><span>Today</span></div>
              <div class="portal-step"><span>Cabinet delivery</span><span>May 24</span></div>
            </div>
          </article>
          <article class="portal-card"><h3>Latest files</h3><p>Customer-visible photos, documents, and project media stay tied to the active project.</p></article>
          <article class="portal-card"><h3>Approvals and requests</h3><p>Agreements, added-work approvals, deposits, and invoice-light payment requests stay visible in one place.</p></article>
        </div>
      </div>
    </section>

    <section id="pricing" class="landing-section">
      <div class="landing-section__header">
        <h2>Start small, keep the structure.</h2>
        <p>Free keeps a small contractor workspace organized. Upgrade when projects, customers, team seats, or AI actions outgrow the starter limits.</p>
      </div>
      <div class="pricing-grid">
        ${plans.map(([plan, price, limits], index) => `
          <article class="pricing-card">
            <h3>${plan}</h3>
            <strong>${price}</strong>
            <ul>
              ${limits.map((limit) => `<li>${limit}</li>`).join("")}
              <li>Portals, files, agreements, and payment requests included</li>
            </ul>
            ${linkButton(index === 0 ? "Start Free" : "Choose Plan", "#/auth?mode=signup", { variant: index === 0 ? "" : "secondary" })}
          </article>`).join("")}
      </div>
    </section>

    <footer class="landing-footer">
      <div class="landing-footer__inner">
        <span>Craftvoya Works</span>
        <nav aria-label="Footer links">
          <a href="#/portal">Portal preview</a>
          <a href="#/auth?mode=login">Terms</a>
          <a href="#/auth?mode=login">Privacy</a>
          <a href="mailto:hello@craftvoya.example">Contact</a>
        </nav>
      </div>
    </footer>
  </main>`;
}

export function mountLanding() {
  document.getElementById("landing-start")?.addEventListener("click", () => navigate("/auth?mode=signup"));
}
