import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import defaultCatalog from '../src/data/projects.json' with { type: 'json' };
import {
  escapeHtml,
  renderHomePage,
  renderProjectCard,
  type ProjectItem,
  type SiteCatalog,
} from '../src/render.ts';

function makeProject(overrides: Partial<ProjectItem> = {}): ProjectItem {
  return {
    id: 'demo-app',
    name: 'Demo App',
    badge: 'Open Source',
    accent: 'emerald',
    summary: 'A fast, local-first tool.',
    highlights: ['Zero telemetry', 'Runs offline'],
    liveUrl: 'https://demo.fulcrumstudios.dev',
    liveLabel: 'Open Demo',
    repoUrl: 'https://github.com/fulcrumstudios/demo',
    repoLabel: 'GitHub Source',
    ...overrides,
  };
}

function makeCatalog(overrides: Partial<SiteCatalog> = {}): SiteCatalog {
  return {
    studio: {
      name: 'Fulcrum Studios',
      tagline: 'Small, high-leverage software.',
      domain: 'https://fulcrumstudios.dev',
      email: 'hello@fulcrumstudios.dev',
      githubOrg: 'https://github.com/fulcrumstudios',
      socials: [
        { label: 'GitHub', href: 'https://github.com/fulcrumstudios' },
        { label: 'Email', href: 'mailto:hello@fulcrumstudios.dev' },
      ],
    },
    projects: [makeProject()],
    ...overrides,
  };
}

describe('escapeHtml', () => {
  it('encodes &, <, >, and " entities', () => {
    assert.equal(
      escapeHtml(`<script>alert("a & b > c")</script>`),
      '&lt;script&gt;alert(&quot;a &amp; b &gt; c&quot;)&lt;/script&gt;',
    );
  });

  it('encodes repeated special characters consistently', () => {
    assert.equal(escapeHtml('&&<<>>""'), '&amp;&amp;&lt;&lt;&gt;&gt;&quot;&quot;');
  });

  it('preserves plain text and single quotes verbatim for double-quoted attributes', () => {
    assert.equal(escapeHtml("Fulcrum's Studio — 2026"), "Fulcrum's Studio — 2026");
  });
});

describe('renderProjectCard', () => {
  it('escapes HTML special characters in attributes and text content', () => {
    const html = renderProjectCard(
      makeProject({
        id: `proj" onclick="x'1`,
        name: `<img src=x onerror="alert(1)"> & 'Friends'`,
        badge: `<b>Live & "Ready"</b>`,
        summary: `Fast < 10ms & "safe" for 'everyone'`,
        highlights: [`<svg onload="bad()">`, `A & B > C`],
        liveUrl: `https://example.com/?a=1&b="2"&c='3'`,
        liveLabel: `Launch <Now> & "Go"`,
        repoUrl: `https://github.com/org/repo?q="x"&p='y'`,
        repoLabel: `View <Source> & 'Docs'`,
      }),
    );

    assert.match(html, /id="proj&quot; onclick=&quot;x'1"/);
    assert.match(html, /href="https:\/\/example\.com\/\?a=1&amp;b=&quot;2&quot;&amp;c='3'"/);
    assert.match(html, /href="https:\/\/github\.com\/org\/repo\?q=&quot;x&quot;&amp;p='y'"/);
    assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; \'Friends\''));
    assert.ok(html.includes('&lt;b&gt;Live &amp; &quot;Ready&quot;&lt;/b&gt;'));
    assert.ok(html.includes('Fast &lt; 10ms &amp; &quot;safe&quot; for \'everyone\''));
    assert.ok(html.includes('<li>&lt;svg onload=&quot;bad()&quot;&gt;</li>'));
    assert.ok(html.includes('<li>A &amp; B &gt; C</li>'));
    assert.ok(html.includes('Launch &lt;Now&gt; &amp; &quot;Go&quot; &rarr;'));
    assert.ok(html.includes("View &lt;Source&gt; &amp; 'Docs'"));

    assert.ok(!html.includes('<img '));
    assert.ok(!html.includes('<svg '));
    assert.ok(!html.includes('<b>'));

    // Every emitted id= and href= attribute must remain double-quoted so unescaped `'` cannot break out.
    assert.equal(/\b(?:id|href)='/.test(html), false);
    assert.equal(/\b(?:id|href)=[^"']/.test(html), false);
  });

  it('omits secondary repository button when repoUrl is empty', () => {
    const html = renderProjectCard(makeProject({ repoUrl: '', repoLabel: '' }));

    assert.equal(html.includes('btn-secondary'), false);
    assert.equal((html.match(/<a\b/g) ?? []).length, 1);
  });

  it('renders exactly one secondary repository button when repoUrl is present', () => {
    const html = renderProjectCard(
      makeProject({
        repoUrl: 'https://github.com/fulcrumstudios/pooldeck',
        repoLabel: 'GitHub Source',
      }),
    );

    assert.equal((html.match(/btn-secondary/g) ?? []).length, 1);
    assert.equal((html.match(/<a\b/g) ?? []).length, 2);
    assert.match(
      html,
      /<a class="btn btn-secondary" href="https:\/\/github\.com\/fulcrumstudios\/pooldeck" target="_blank" rel="noreferrer">\s*GitHub Source\s*<\/a>/,
    );
  });

  it('handles empty and populated highlights lists', () => {
    const emptyHtml = renderProjectCard(makeProject({ highlights: [] }));
    assert.ok(emptyHtml.includes('<ul class="highlights"></ul>'));
    assert.equal((emptyHtml.match(/<li>/g) ?? []).length, 0);

    const populatedHtml = renderProjectCard(
      makeProject({ highlights: ['First feature', 'Second feature', 'Third feature'] }),
    );
    assert.equal((populatedHtml.match(/<li>/g) ?? []).length, 3);
    assert.ok(
      populatedHtml.includes(
        '<ul class="highlights"><li>First feature</li><li>Second feature</li><li>Third feature</li></ul>',
      ),
    );
  });

  it('maps emerald, teal, sky, and unknown accents to expected badge classes', () => {
    assert.ok(renderProjectCard(makeProject({ accent: 'emerald' })).includes('card-badge badge-emerald'));
    assert.ok(renderProjectCard(makeProject({ accent: 'teal' })).includes('card-badge badge-teal'));
    assert.ok(renderProjectCard(makeProject({ accent: 'sky' })).includes('card-badge badge-sky'));
    assert.ok(renderProjectCard(makeProject({ accent: 'amber' })).includes('card-badge badge-sky'));
    assert.ok(renderProjectCard(makeProject({ accent: '' })).includes('card-badge badge-sky'));
  });
});

describe('renderHomePage', () => {
  it('matches heading project count and rendered article count to the supplied catalog', () => {
    const zeroHtml = renderHomePage(makeCatalog({ projects: [] }), 2026);
    assert.ok(zeroHtml.includes('<h2 id="projects-heading">Shipped Projects (0)</h2>'));
    assert.equal((zeroHtml.match(/<article class="card"/g) ?? []).length, 0);

    const twoCatalog = makeCatalog({
      projects: [
        makeProject({ id: 'first', name: 'First' }),
        makeProject({ id: 'second', name: 'Second' }),
      ],
    });
    const twoHtml = renderHomePage(twoCatalog, 2026);
    assert.ok(twoHtml.includes('<h2 id="projects-heading">Shipped Projects (2)</h2>'));
    assert.equal((twoHtml.match(/<article class="card"/g) ?? []).length, 2);
  });

  it('adds target="_blank" rel="noreferrer" only to http/https social links', () => {
    const catalog = makeCatalog();
    catalog.studio.socials = [
      { label: 'GitHub', href: 'https://github.com/fulcrumstudios' },
      { label: 'HTTP Mirror', href: 'http://example.com/mirror' },
      { label: 'Email', href: 'mailto:hello@fulcrumstudios.dev' },
      { label: 'Privacy', href: '/privacy' },
    ];

    const html = renderHomePage(catalog, 2026);

    assert.ok(
      html.includes(
        '<a href="https://github.com/fulcrumstudios" target="_blank" rel="noreferrer">GitHub</a>',
      ),
    );
    assert.ok(
      html.includes(
        '<a href="http://example.com/mirror" target="_blank" rel="noreferrer">HTTP Mirror</a>',
      ),
    );
    assert.ok(html.includes('<a href="mailto:hello@fulcrumstudios.dev">Email</a>'));
    assert.match(html, /<nav class="nav-links"[\s\S]*?<a href="\/privacy">Privacy<\/a>[\s\S]*?<\/nav>/);
  });

  it('escapes studio info in header, hero, nav, and footer with double-quoted attributes', () => {
    const catalog = makeCatalog();
    catalog.studio = {
      name: `Fulcrum & <"Studio"> 'HQ'`,
      tagline: `Build <fast> & "clean" tools`,
      domain: 'https://fulcrumstudios.dev',
      email: `hello"x'@fulcrumstudios.dev`,
      githubOrg: `https://github.com/fulcrum?q="a"&p='b'`,
      socials: [{ label: `<X> & "Social"`, href: `https://x.com/f?a="1"&b='2'` }],
    };

    const html = renderHomePage(catalog, 2030);

    assert.ok(html.includes(`<span>Fulcrum &amp; &lt;&quot;Studio&quot;&gt; 'HQ'</span>`));
    assert.ok(html.includes(`<p>Build &lt;fast&gt; &amp; &quot;clean&quot; tools</p>`));
    assert.ok(
      html.includes(
        `<a href="https://x.com/f?a=&quot;1&quot;&amp;b='2'" target="_blank" rel="noreferrer">&lt;X&gt; &amp; &quot;Social&quot;</a>`,
      ),
    );
    assert.ok(
      html.includes(
        `<a href="https://github.com/fulcrum?q=&quot;a&quot;&amp;p='b'" target="_blank" rel="noreferrer">GitHub</a>`,
      ),
    );
    assert.ok(
      html.includes(
        `<a href="mailto:hello&quot;x'@fulcrumstudios.dev">hello&quot;x'@fulcrumstudios.dev</a>`,
      ),
    );
    assert.equal(/\b(?:id|href)='/.test(html), false);
    assert.equal(/\b(?:id|href)=[^"']/.test(html), false);
  });

  it('renders an explicitly supplied copyright year deterministically', () => {
    const html = renderHomePage(makeCatalog(), 2035);
    assert.ok(html.includes('<span>&copy; 2035 Fulcrum Studios</span>'));
  });

  it('preserves full default catalog snapshot invariants', () => {
    const html = renderHomePage(defaultCatalog, 2026);

    assert.ok(html.includes(`<span>${escapeHtml(defaultCatalog.studio.name)}</span>`));
    assert.ok(html.includes(`<p>${escapeHtml(defaultCatalog.studio.tagline)}</p>`));
    assert.ok(
      html.includes(
        `<h2 id="projects-heading">Shipped Projects (${defaultCatalog.projects.length})</h2>`,
      ),
    );

    const renderedIds = [...html.matchAll(/<article class="card" id="([^"]+)">/g)].map((m) => m[1]);
    assert.deepEqual(
      renderedIds,
      defaultCatalog.projects.map((p) => p.id),
    );

    const expectedRepoButtons = defaultCatalog.projects.filter((p) => Boolean(p.repoUrl)).length;
    assert.equal((html.match(/btn-secondary/g) ?? []).length, expectedRepoButtons);

    assert.equal((html.match(/<main>/g) ?? []).length, 1);
    assert.equal((html.match(/<h1>/g) ?? []).length, 1);
    assert.equal((html.match(/<footer>/g) ?? []).length, 1);
    assert.ok(html.includes('<span>&copy; 2026 Fulcrum Studios</span>'));
    assert.match(html, /<footer>[\s\S]*?<a href="\/privacy">Privacy<\/a>[\s\S]*?<\/footer>/);
    assert.equal(html.includes('/privacy.html'), false);
    assert.ok(html.includes(`mailto:${defaultCatalog.studio.email}`));
    assert.equal(/<script\b/i.test(html), false);
    assert.equal(/<style\b/i.test(html), false);
  });
});
