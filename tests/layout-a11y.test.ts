import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import defaultCatalog from '../src/data/projects.json' with { type: 'json' };
import { renderHomePage } from '../src/render.ts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

interface HeadingEntry {
  level: number;
  text: string;
}

function extractHeadings(html: string): HeadingEntry[] {
  const headings: HeadingEntry[] = [];
  for (const match of html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    headings.push({
      level: Number(match[1]),
      text: match[2].replace(/<[^>]+>/g, '').trim(),
    });
  }
  return headings;
}

function assertValidHeadingHierarchy(headings: HeadingEntry[]): void {
  assert.ok(headings.length > 0, 'expected at least one heading');
  assert.equal(headings[0].level, 1, 'document outline must start with an h1');
  assert.equal(
    headings.filter((h) => h.level === 1).length,
    1,
    'document outline must contain exactly one h1',
  );

  for (let i = 1; i < headings.length; i += 1) {
    const prev = headings[i - 1];
    const curr = headings[i];
    assert.ok(
      curr.level <= prev.level + 1,
      `skipped heading level: h${prev.level} ("${prev.text}") followed by h${curr.level} ("${curr.text}")`,
    );
  }
}

function extractCssBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(^|\\r?\\n)${escaped}\\s*\\{([^}]*)\\}`));
  assert.ok(match, `expected CSS rule block for "${selector}"`);
  return match[2];
}

describe('homepage heading outline & studio principles semantics (W2-SITE-05)', () => {
  it('renders a sequential heading outline (h1 -> h2 [projects, How we build] -> h3) with zero h4s', () => {
    const html = renderHomePage(defaultCatalog, 2026);
    const headings = extractHeadings(html);

    assertValidHeadingHierarchy(headings);
    assert.equal(/<h[4-6]\b/i.test(html), false, 'homepage must not render h4-h6 headings');

    assert.deepEqual(headings, [
      { level: 1, text: 'Small tools and living-room worlds with high leverage.' },
      { level: 2, text: `Shipped Projects (${defaultCatalog.projects.length})` },
      ...defaultCatalog.projects.map((project) => ({ level: 3, text: project.name })),
      { level: 2, text: 'How we build' },
      { level: 3, text: 'Privacy by Default' },
      { level: 3, text: 'Zero-Friction Entry' },
      { level: 3, text: 'Built to Last' },
    ]);
  });

  it('maintains a valid sequential heading outline even when projects catalog is empty', () => {
    const html = renderHomePage({ ...defaultCatalog, projects: [] }, 2026);
    const headings = extractHeadings(html);

    assertValidHeadingHierarchy(headings);
    assert.deepEqual(
      headings.map((h) => h.level),
      [1, 2, 2, 3, 3, 3],
    );
  });

  it('associates the principles section with an sr-only h2 via aria-labelledby without redundant aria-label', () => {
    const html = renderHomePage(defaultCatalog, 2026);

    const sectionMatch = html.match(/<section class="principles"([^>]*)>([\s\S]*?)<\/section>/);
    assert.ok(sectionMatch, 'expected <section class="principles"> in homepage HTML');

    const [, attrs, body] = sectionMatch;
    assert.match(attrs, /\baria-labelledby="principles-heading"/);
    assert.equal(/\baria-label=/.test(attrs), false, 'avoid redundant aria-label alongside aria-labelledby');
    assert.ok(body.includes('<h2 id="principles-heading" class="sr-only">How we build</h2>'));
    assert.equal((body.match(/<div class="principle">/g) ?? []).length, 3);
    assert.equal((body.match(/<h3>/g) ?? []).length, 3);
    assert.equal(/<h4>/i.test(body), false);
  });
});

describe('mobile grid reflow & out-of-flow sr-only CSS invariants (W2-SITE-04 & W2-SITE-05)', () => {
  const css = readFileSync(resolve(repoRoot, 'src/style.css'), 'utf8');

  it('guards .grid against narrow-viewport overflow via minmax(min(100%, 300px), 1fr)', () => {
    const gridBlock = extractCssBlock(css, '.grid');

    assert.match(
      gridBlock,
      /grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(min\(100%,\s*300px\),\s*1fr\)\)\s*;/,
    );
    assert.equal(/minmax\(\s*300px\b/.test(css), false, 'unexpected unguarded minmax(300px, ...) rule');
  });

  it('guards .principles against narrow-viewport overflow and sets position: relative for sr-only heading', () => {
    const principlesBlock = extractCssBlock(css, '.principles');

    assert.match(principlesBlock, /\bposition:\s*relative\s*;/);
    assert.match(
      principlesBlock,
      /grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(min\(100%,\s*220px\),\s*1fr\)\)\s*;/,
    );
    assert.equal(/minmax\(\s*220px\b/.test(css), false, 'unexpected unguarded minmax(220px, ...) rule');
  });

  it('defines .sr-only with position: absolute so the hidden h2 does not occupy a grid track', () => {
    const srOnlyBlock = extractCssBlock(css, '.sr-only');

    assert.match(srOnlyBlock, /\bposition:\s*absolute\s*;/);
    assert.match(srOnlyBlock, /\bwidth:\s*1px\s*;/);
    assert.match(srOnlyBlock, /\bheight:\s*1px\s*;/);
    assert.match(srOnlyBlock, /\bpadding:\s*0\s*;/);
    assert.match(srOnlyBlock, /\bmargin:\s*-1px\s*;/);
    assert.match(srOnlyBlock, /\boverflow:\s*hidden\s*;/);
    assert.match(srOnlyBlock, /\bclip:\s*rect\(0,\s*0,\s*0,\s*0\)\s*;/);
    assert.match(srOnlyBlock, /\bwhite-space:\s*nowrap\s*;/);
    assert.match(srOnlyBlock, /\bborder:\s*0\s*;/);
  });

  it('styles .principle h3 and leaves no orphaned .principle h4 selector', () => {
    const principleHeadingBlock = extractCssBlock(css, '.principle h3');

    assert.match(principleHeadingBlock, /\bfont-size:\s*15px\s*;/);
    assert.match(principleHeadingBlock, /\bfont-weight:\s*700\s*;/);
    assert.equal(/\.principle\s+h4\b/.test(css), false, 'orphaned .principle h4 selector must be removed');
  });
});
