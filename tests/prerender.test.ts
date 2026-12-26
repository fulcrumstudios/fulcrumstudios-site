import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  build,
  type HmrContext,
  type IndexHtmlTransformContext,
  type Plugin,
  type ResolvedConfig,
} from 'vite';
import defaultCatalog from '../src/data/projects.json' with { type: 'json' };
import type { SiteCatalog } from '../src/render.ts';
import { prerenderHomepagePlugin } from '../vite.config.ts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function makeTempCatalog(projectId: string, projectName: string, summary = 'Summary text'): SiteCatalog {
  return {
    studio: {
      name: 'Fulcrum Test Studio',
      tagline: 'Deterministic prerender fixture.',
      domain: 'https://fulcrumstudios.dev',
      email: 'hello@fulcrumstudios.dev',
      githubOrg: 'https://github.com/fulcrumstudios',
      socials: [{ label: 'GitHub', href: 'https://github.com/fulcrumstudios' }],
    },
    projects: [
      {
        id: projectId,
        name: projectName,
        badge: 'Test · Fixture',
        accent: 'emerald',
        summary,
        highlights: ['Verified at build time'],
        liveUrl: 'https://example.com',
        liveLabel: 'Open Fixture',
        repoUrl: '',
        repoLabel: '',
      },
    ],
  };
}

function createTempProject(indexHtml: string, catalog: SiteCatalog): string {
  const dir = mkdtempSync(join(tmpdir(), 'fulcrum-prerender-'));
  mkdirSync(join(dir, 'src', 'data'), { recursive: true });
  writeFileSync(join(dir, 'index.html'), indexHtml, 'utf8');
  writeFileSync(join(dir, 'src', 'data', 'projects.json'), JSON.stringify(catalog, null, 2), 'utf8');
  return dir;
}

function configurePlugin(plugin: Plugin, root: string): void {
  const hook = plugin.configResolved;
  assert.ok(hook, 'expected configResolved hook');
  const fn = typeof hook === 'function' ? hook : hook.handler;
  fn.call({} as never, { root } as ResolvedConfig);
}

function runTransformIndexHtml(plugin: Plugin, html: string): string {
  const hook = plugin.transformIndexHtml;
  assert.ok(hook, 'expected transformIndexHtml hook');
  const fn =
    typeof hook === 'function'
      ? hook
      : 'handler' in hook
        ? hook.handler
        : hook.transform;
  const output = fn.call(
    {} as never,
    html,
    { path: '/index.html', filename: 'index.html' } as IndexHtmlTransformContext,
  );
  assert.equal(typeof output, 'string');
  return output as string;
}

function runHandleHotUpdate(
  plugin: Plugin,
  file: string,
  sentPayloads: unknown[],
): unknown {
  const hook = plugin.handleHotUpdate;
  assert.ok(hook, 'expected handleHotUpdate hook');
  const fn = typeof hook === 'function' ? hook : hook.handler;
  const ctx = {
    file,
    server: {
      ws: {
        send(payload: unknown) {
          sentPayloads.push(payload);
        },
      },
    },
  } as unknown as HmrContext;
  return fn.call({} as never, ctx);
}

function extractOutputAssets(buildResult: Awaited<ReturnType<typeof build>>) {
  const outputs = Array.isArray(buildResult)
    ? buildResult
    : 'output' in buildResult
      ? [buildResult]
      : [];
  return outputs.flatMap((entry) => entry.output);
}

describe('prerenderHomepagePlugin & Vite build guard', () => {
  it('builds a non-empty prerendered homepage with 0 script tags via real vite.config.ts (write: false)', async () => {
    const result = await build({
      root: repoRoot,
      configFile: resolve(repoRoot, 'vite.config.ts'),
      logLevel: 'silent',
      build: { write: false, copyPublicDir: false },
    });

    const outputs = extractOutputAssets(result);
    const indexAsset = outputs.find(
      (item): item is Extract<(typeof outputs)[number], { type: 'asset' }> =>
        item.type === 'asset' && item.fileName === 'index.html',
    );
    assert.ok(indexAsset, 'expected Vite build to emit index.html');
    const html = typeof indexAsset.source === 'string'
      ? indexAsset.source
      : Buffer.from(indexAsset.source).toString('utf8');

    // Guard against empty homepage regression and surviving empty placeholder.
    assert.equal(html.includes('<div id="app"></div>'), false);
    assert.equal((html.match(/<div id="app">/g) ?? []).length, 1);

    // Core landmarks and project catalog coverage.
    assert.equal((html.match(/<main>/g) ?? []).length, 1);
    assert.equal((html.match(/<h1>/g) ?? []).length, 1);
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

    // Zero runtime JS guarantee.
    assert.equal(/<script\b/i.test(html), false);

    // Self-hosted stylesheet & font assets are emitted and linked.
    const cssMatch = html.match(/href="\/(assets\/index-[^"]+\.css)"/);
    assert.ok(cssMatch, 'expected fingerprinted stylesheet link in index.html');
    const emittedFileNames = new Set(outputs.map((item) => item.fileName));
    assert.ok(emittedFileNames.has(cssMatch[1]), `expected emitted CSS asset ${cssMatch[1]}`);
    const fontAssets = outputs.filter(
      (item) => item.type === 'asset' && item.fileName.endsWith('.woff2'),
    );
    assert.ok(fontAssets.length >= 2, 'expected self-hosted .woff2 font assets');
  });

  it('fails the Vite build when <div id="app"></div> placeholder is missing', async () => {
    const tempDir = createTempProject(
      '<!doctype html><html><body><div id="wrong"></div></body></html>',
      makeTempCatalog('alpha', 'Alpha'),
    );
    try {
      await assert.rejects(
        () =>
          build({
            root: tempDir,
            configFile: false,
            logLevel: 'silent',
            plugins: [prerenderHomepagePlugin()],
            build: { write: false, copyPublicDir: false },
          }),
        /fulcrum-prerender-homepage: expected exactly 1 "<div id="app"><\/div>" placeholder in index\.html, found 0/,
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('fails the Vite build when <div id="app"></div> placeholder is duplicated', async () => {
    const tempDir = createTempProject(
      '<!doctype html><html><body><div id="app"></div>\n<div id="app"></div></body></html>',
      makeTempCatalog('alpha', 'Alpha'),
    );
    try {
      await assert.rejects(
        () =>
          build({
            root: tempDir,
            configFile: false,
            logLevel: 'silent',
            plugins: [prerenderHomepagePlugin()],
            build: { write: false, copyPublicDir: false },
          }),
        /fulcrum-prerender-homepage: expected exactly 1 "<div id="app"><\/div>" placeholder in index\.html, found 2/,
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('reads updated catalog data freshly across transforms and builds without mutating repo files', async () => {
    const baseHtml = '<!doctype html><html><body><div id="app"></div></body></html>';
    const tempDir = createTempProject(baseHtml, makeTempCatalog('alpha-v1', 'Alpha V1'));
    try {
      const plugin = prerenderHomepagePlugin();
      configurePlugin(plugin, tempDir);

      const firstRender = runTransformIndexHtml(plugin, baseHtml);
      assert.ok(firstRender.includes('id="alpha-v1"'));
      assert.ok(firstRender.includes('<h3>Alpha V1</h3>'));
      assert.equal(firstRender.includes('id="beta-v2"'), false);

      writeFileSync(
        join(tempDir, 'src', 'data', 'projects.json'),
        JSON.stringify(makeTempCatalog('beta-v2', 'Beta V2'), null, 2),
        'utf8',
      );

      const secondRender = runTransformIndexHtml(plugin, baseHtml);
      assert.ok(secondRender.includes('id="beta-v2"'));
      assert.ok(secondRender.includes('<h3>Beta V2</h3>'));
      assert.equal(secondRender.includes('id="alpha-v1"'), false);

      const buildResult = await build({
        root: tempDir,
        configFile: false,
        logLevel: 'silent',
        plugins: [prerenderHomepagePlugin()],
        build: { write: false, copyPublicDir: false },
      });
      const indexAsset = extractOutputAssets(buildResult).find(
        (item): item is Extract<ReturnType<typeof extractOutputAssets>[number], { type: 'asset' }> =>
          item.type === 'asset' && item.fileName === 'index.html',
      );
      assert.ok(indexAsset);
      const builtHtml = typeof indexAsset.source === 'string'
        ? indexAsset.source
        : Buffer.from(indexAsset.source).toString('utf8');
      assert.ok(builtHtml.includes('id="beta-v2"'));
      assert.equal(builtHtml.includes('<div id="app"></div>'), false);
      assert.equal(/<script\b/i.test(builtHtml), false);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('preserves literal dollar-sign replacement sequences in rendered HTML', () => {
    const baseHtml = '<!doctype html><html><body><div id="app"></div></body></html>';
    const specialSummary = "API $ Value with $&, $$, $`, $', and $1 tokens";
    const tempDir = createTempProject(baseHtml, makeTempCatalog('dollar-test', 'Dollar Test', specialSummary));
    try {
      const plugin = prerenderHomepagePlugin();
      configurePlugin(plugin, tempDir);

      const output = runTransformIndexHtml(plugin, baseHtml);
      assert.ok(output.includes("API $ Value with $&amp;, $$, $`, $', and $1 tokens"));
      assert.equal(output.includes('<div id="app"></div>'), false);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('triggers full reload only for projects.json and render.ts in handleHotUpdate', () => {
    const tempDir = createTempProject(
      '<!doctype html><html><body><div id="app"></div></body></html>',
      makeTempCatalog('hmr-test', 'HMR Test'),
    );
    try {
      const plugin = prerenderHomepagePlugin();
      configurePlugin(plugin, tempDir);

      const projectsPayloads: unknown[] = [];
      const projectsResult = runHandleHotUpdate(
        plugin,
        join(tempDir, 'src', 'data', 'projects.json'),
        projectsPayloads,
      );
      assert.deepEqual(projectsPayloads, [{ type: 'full-reload', path: '*' }]);
      assert.deepEqual(projectsResult, []);

      const renderPayloads: unknown[] = [];
      const renderResult = runHandleHotUpdate(
        plugin,
        join(tempDir, 'src', 'render.ts'),
        renderPayloads,
      );
      assert.deepEqual(renderPayloads, [{ type: 'full-reload', path: '*' }]);
      assert.deepEqual(renderResult, []);

      const unrelatedPayloads: unknown[] = [];
      const unrelatedResult = runHandleHotUpdate(
        plugin,
        join(tempDir, 'src', 'style.css'),
        unrelatedPayloads,
      );
      assert.deepEqual(unrelatedPayloads, []);
      assert.equal(unrelatedResult, undefined);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
