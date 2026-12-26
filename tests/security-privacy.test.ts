import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer, type Connect, type ViteDevServer } from 'vite';
import { renderHomePage } from '../src/render.ts';
import { privacyDevRewritePlugin } from '../vite.config.ts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseCloudflareHeaders(content: string): Map<string, Map<string, string>> {
  const rules = new Map<string, Map<string, string>>();
  let currentPath: string | null = null;

  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    if (!/^\s/.test(rawLine)) {
      currentPath = trimmed;
      if (!rules.has(currentPath)) {
        rules.set(currentPath, new Map());
      }
      continue;
    }

    assert.ok(currentPath, `header line "${trimmed}" appeared before any route rule`);
    const colonIndex = trimmed.indexOf(':');
    assert.ok(colonIndex > 0, `invalid header line "${trimmed}"`);
    const name = trimmed.slice(0, colonIndex).trim();
    const value = trimmed.slice(colonIndex + 1).trim();
    rules.get(currentPath)!.set(name, value);
  }

  return rules;
}

describe('public/_headers security & caching policy', () => {
  it('defines all 5 global security headers on /* and retains immutable caching on /assets/*', () => {
    const rawHeaders = readFileSync(resolve(repoRoot, 'public/_headers'), 'utf8');
    const rules = parseCloudflareHeaders(rawHeaders);

    const globalHeaders = rules.get('/*');
    assert.ok(globalHeaders, 'expected global /* header block');
    assert.equal(
      globalHeaders.get('Content-Security-Policy'),
      "default-src 'none'; script-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
    );
    assert.equal(globalHeaders.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(globalHeaders.get('Referrer-Policy'), 'no-referrer');
    assert.equal(globalHeaders.get('Permissions-Policy'), 'camera=(), microphone=(), geolocation=()');
    assert.equal(globalHeaders.get('X-Frame-Options'), 'DENY');
    assert.equal(globalHeaders.has('Strict-Transport-Security'), false);

    const assetHeaders = rules.get('/assets/*');
    assert.ok(assetHeaders, 'expected /assets/* header block');
    assert.equal(assetHeaders.get('Cache-Control'), 'public, max-age=31536000, immutable');
  });
});

describe('public/privacy.html & public/privacy.css CSP, canonical, and mobile reflow', () => {
  it('has zero inline <style>, inline style=, or <script> tags, links /privacy.css, and sets canonical URL', () => {
    const html = readFileSync(resolve(repoRoot, 'public/privacy.html'), 'utf8');

    assert.equal(/<style\b/i.test(html), false, 'privacy.html must not contain <style> blocks');
    assert.equal(/\sstyle\s*=/i.test(html), false, 'privacy.html must not contain inline style attributes');
    assert.equal(/<script\b/i.test(html), false, 'privacy.html must not contain <script> tags');
    assert.match(html, /<link\s+rel="stylesheet"\s+href="\/privacy\.css"\s*\/?>/);
    assert.match(
      html,
      /<link\s+rel="canonical"\s+href="https:\/\/fulcrumstudios\.dev\/privacy"\s*\/?>/,
    );
  });

  it('extracts privacy stylesheet to public/privacy.css with mobile link wrapping (overflow-wrap: anywhere)', () => {
    const css = readFileSync(resolve(repoRoot, 'public/privacy.css'), 'utf8');

    assert.match(css, /main\s+a\s*\{[^}]*overflow-wrap:\s*anywhere\b/s);
    assert.equal(/url\(\s*['"]?(?:https?:|data:)/i.test(css), false);
  });

  it('keeps index.html free of inline <style>, inline style=, and <script> tags for strict CSP', () => {
    const html = readFileSync(resolve(repoRoot, 'index.html'), 'utf8');

    assert.equal(/<style\b/i.test(html), false, 'index.html must not contain <style> blocks');
    assert.equal(/\sstyle\s*=/i.test(html), false, 'index.html must not contain inline style attributes');
    assert.equal(/<script\b/i.test(html), false, 'index.html must not contain <script> tags');
  });

  it('links homepage footer to canonical /privacy path instead of /privacy.html', () => {
    const html = renderHomePage();

    assert.match(html, /<footer>[\s\S]*?<a href="\/privacy">Privacy<\/a>[\s\S]*?<\/footer>/);
    assert.equal(html.includes('href="/privacy.html"'), false);
  });
});

describe('privacyDevRewritePlugin & Vite dev /privacy rewrite', () => {
  it('rewrites only /privacy and /privacy?... to /privacy.html in configureServer middleware', () => {
    const plugin = privacyDevRewritePlugin();
    const hook = plugin.configureServer;
    assert.ok(hook, 'expected configureServer hook');
    const configure = typeof hook === 'function' ? hook : hook.handler;

    const middlewares: Connect.NextHandleFunction[] = [];
    const fakeServer = {
      middlewares: {
        use(fn: Connect.NextHandleFunction) {
          middlewares.push(fn);
        },
      },
    } as unknown as ViteDevServer;

    configure.call({} as never, fakeServer);
    assert.equal(middlewares.length, 1);
    const middleware = middlewares[0];

    const cases: Array<[string | undefined, string | undefined]> = [
      ['/privacy', '/privacy.html'],
      ['/privacy?ref=footer', '/privacy.html?ref=footer'],
      ['/privacy?a=1&b=/privacy', '/privacy.html?a=1&b=/privacy'],
      ['/privacy.html', '/privacy.html'],
      ['/privacy.css', '/privacy.css'],
      ['/privacy-policy', '/privacy-policy'],
      ['/', '/'],
      [undefined, undefined],
    ];

    for (const [input, expected] of cases) {
      const req = { url: input } as IncomingMessage;
      let nextCalled = false;
      middleware(req, {} as ServerResponse, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, true, `expected next() to be called for ${String(input)}`);
      assert.equal(req.url, expected, `unexpected rewrite result for ${String(input)}`);
    }
  });

  it('serves privacy.html (not index.html) for GET /privacy in Vite dev mode', async () => {
    const server = await createServer({
      root: repoRoot,
      configFile: resolve(repoRoot, 'vite.config.ts'),
      logLevel: 'silent',
      server: {
        host: '127.0.0.1',
        port: 0,
        hmr: false,
        ws: false,
      },
    });

    try {
      await server.listen();
      const address = server.httpServer?.address();
      assert.ok(address && typeof address !== 'string', 'expected bound dev server port');
      const baseUrl = `http://127.0.0.1:${address.port}`;

      const privacyRes = await fetch(`${baseUrl}/privacy`);
      assert.equal(privacyRes.status, 200);
      const privacyHtml = await privacyRes.text();
      assert.ok(privacyHtml.includes('<title>Privacy Policy — Fulcrum Studios</title>'));
      assert.ok(privacyHtml.includes('<link rel="canonical" href="https://fulcrumstudios.dev/privacy" />'));
      assert.ok(privacyHtml.includes('<link rel="stylesheet" href="/privacy.css" />'));
      assert.equal(privacyHtml.includes('Shipped Projects'), false);

      const queryRes = await fetch(`${baseUrl}/privacy?ref=footer`);
      assert.equal(queryRes.status, 200);
      const queryHtml = await queryRes.text();
      assert.ok(queryHtml.includes('<title>Privacy Policy — Fulcrum Studios</title>'));

      const cssRes = await fetch(`${baseUrl}/privacy.css`);
      assert.equal(cssRes.status, 200);
      const cssBody = await cssRes.text();
      assert.ok(cssBody.includes('overflow-wrap: anywhere;'));

      const homeRes = await fetch(`${baseUrl}/`);
      assert.equal(homeRes.status, 200);
      const homeHtml = await homeRes.text();
      assert.ok(homeHtml.includes('<a href="/privacy">Privacy</a>'));
    } finally {
      await server.close();
    }
  });
});
