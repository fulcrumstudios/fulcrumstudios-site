import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { renderHomePage, type SiteCatalog } from './src/render.ts';

export function prerenderHomepagePlugin(): Plugin {
  let projectsJsonPath = '';
  let renderTsPath = '';

  return {
    name: 'fulcrum-prerender-homepage',
    configResolved(config) {
      projectsJsonPath = resolve(config.root, 'src/data/projects.json');
      renderTsPath = resolve(config.root, 'src/render.ts');
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const placeholder = '<div id="app"></div>';
        const placeholderCount = html.split(placeholder).length - 1;
        if (placeholderCount !== 1) {
          throw new Error(
            `fulcrum-prerender-homepage: expected exactly 1 "${placeholder}" placeholder in index.html, found ${placeholderCount}`,
          );
        }
        const catalog = JSON.parse(readFileSync(projectsJsonPath, 'utf8')) as SiteCatalog;
        const rendered = renderHomePage(catalog);
        return html.replace(placeholder, () => `<div id="app">${rendered}</div>`);
      },
    },
    handleHotUpdate({ file, server }) {
      const normalized = resolve(file);
      if (normalized === projectsJsonPath || normalized === renderTsPath) {
        server.ws.send({ type: 'full-reload', path: '*' });
        return [];
      }
    },
  };
}

export function privacyDevRewritePlugin(): Plugin {
  return {
    name: 'fulcrum-privacy-dev-rewrite',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/privacy' || req.url?.startsWith('/privacy?')) {
          req.url = req.url.replace('/privacy', '/privacy.html');
        }
        next();
      });
    },
  };
}

export default defineConfig({
  base: '/',
  plugins: [prerenderHomepagePlugin(), privacyDevRewritePlugin()],
  build: {
    target: 'es2022',
  },
});
