import './style.css';
import catalog from './data/projects.json';

interface ProjectItem {
  id: string;
  name: string;
  badge: string;
  accent: string;
  summary: string;
  highlights: string[];
  liveUrl: string;
  liveLabel: string;
  repoUrl: string;
  repoLabel: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderProjectCard(project: ProjectItem): string {
  const badgeClass =
    project.accent === 'emerald'
      ? 'badge-emerald'
      : project.accent === 'teal'
        ? 'badge-teal'
        : 'badge-sky';

  const highlightsHtml = project.highlights
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('');

  return `
    <article class="card" id="${escapeHtml(project.id)}">
      <span class="card-badge ${badgeClass}">${escapeHtml(project.badge)}</span>
      <h3>${escapeHtml(project.name)}</h3>
      <p class="card-summary">${escapeHtml(project.summary)}</p>
      <ul class="highlights">${highlightsHtml}</ul>
      <div class="card-actions">
        <a class="btn btn-primary" href="${escapeHtml(project.liveUrl)}" target="_blank" rel="noreferrer">
          ${escapeHtml(project.liveLabel)} &rarr;
        </a>
        ${
          project.repoUrl
            ? `<a class="btn btn-secondary" href="${escapeHtml(project.repoUrl)}" target="_blank" rel="noreferrer">
          ${escapeHtml(project.repoLabel)}
        </a>`
            : ''
        }
      </div>
    </article>
  `;
}

const { studio, projects } = catalog;
const navHtml = studio.socials
  .map(
    (s) =>
      `<a href="${escapeHtml(s.href)}" ${s.href.startsWith('http') ? 'target="_blank" rel="noreferrer"' : ''}>${escapeHtml(s.label)}</a>`,
  )
  .join('');

const root = document.getElementById('app');
if (root) {
  root.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <a class="brand" href="/">
          <img src="/favicon.svg" alt="" width="30" height="30" />
          <span>${escapeHtml(studio.name)}</span>
        </a>
        <nav class="nav-links" aria-label="Studio links">
          ${navHtml}
        </nav>
      </header>

      <main>
        <section class="hero">
          <span class="eyebrow">Independent Software &amp; Game Studio</span>
          <h1>Small tools and living-room worlds with high leverage.</h1>
          <p>${escapeHtml(studio.tagline)}</p>
        </section>

        <section aria-labelledby="projects-heading">
          <div class="section-header">
            <h2 id="projects-heading">Shipped Projects (${projects.length})</h2>
          </div>
          <div class="grid">
            ${(projects as ProjectItem[]).map(renderProjectCard).join('')}
          </div>
        </section>

        <section class="principles" aria-label="Studio principles">
          <div class="principle">
            <h4>Privacy by Default</h4>
            <p>Local-first apps with zero third-party ad trackers, zero dark patterns, and clear data policies.</p>
          </div>
          <div class="principle">
            <h4>Zero-Friction Entry</h4>
            <p>Scan a QR code, open a browser tab, and go — no mandatory accounts just to try something useful.</p>
          </div>
          <div class="principle">
            <h4>Built to Last</h4>
            <p>Clean open-source foundations where appropriate, automated test suites, and straightforward documentation.</p>
          </div>
        </section>
      </main>

      <footer>
        <span>&copy; ${new Date().getFullYear()} ${escapeHtml(studio.name)}</span>
        <div class="footer-links">
          <a href="${escapeHtml(studio.githubOrg)}" target="_blank" rel="noreferrer">GitHub</a>
          <a href="/privacy.html">Privacy</a>
          <a href="mailto:${escapeHtml(studio.email)}">${escapeHtml(studio.email)}</a>
        </div>
      </footer>
    </div>
  `;
}
