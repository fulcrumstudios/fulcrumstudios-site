# Fulcrum Studios Hub (`fulcrumstudios.dev`)

Static portfolio and launchpad hub for **Fulcrum Studios**, deployed on Cloudflare Pages.

## Adding a New Project

Edit [`src/data/projects.json`](src/data/projects.json) and append a new entry under `"projects"`, then run:

```bash
npm install
npm run typecheck
npm run build
```

Deploy `dist/` to Cloudflare Pages (`fulcrumstudios.dev`).

## License

MIT — see [`LICENSE`](LICENSE).
