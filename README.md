# Legacies Global website

This site uses static HTML, CSS and vanilla JavaScript for its pages, served by an Express application on Hostinger Node.js 22. Run `npm ci` followed by `npm run build` to assemble shared page elements, render Showcase cards, create WebP image variants, and prepare `dist/`. Hostinger builds the connected Git branch and starts `server.js`; the Express API uses Hostinger MySQL for applications and Resend for email.

For a complete local preview with working clean URLs and navigation, run `npm run preview` and open `http://127.0.0.1:4173/`. In VS Code, press F5 to start that preview and open it in Chrome. Direct `file://` previews remain static; API endpoints require the Express server.

## Hostinger Node.js deployment

The live site is `legacies.global`, hosted as a Node.js/Express application. Hostinger's Git auto-deployment is connected to the repository's `main` branch and runs the build before restarting `server.js`. Keep the `.hostinger/site.json` target in sync with this configuration.

The build script recreates both `dist/` and `public_html/`; do not run it in a working tree with deploy-folder edits you need to preserve. Hostinger serves `dist/` through Express. PHP files are not included in the Node deployment.

The contact and partner application endpoints use Resend. The onboarding application workflow stores submissions in Hostinger MySQL and includes a private admin dashboard and applicant progress accounts; follow [APPLICATIONS_SETUP.md](./APPLICATIONS_SETUP.md) to finish secure environment configuration. Never put API keys or database passwords in Git, chat, or a public folder.

## Publishing a partner profile in under five minutes

1. Get the maker's written approval for their name, location, craft, story, collaboration description and each image/alt-text pair.
2. Add approved gallery files to `assets/img/` and create an entry in `data/partners.json` with `status: "live"`, a unique lowercase `slug`, ISO 3166-1 alpha-2 `countryCode`, `profileType` (`Person` or `Organization`), `featuredPieceName`, `name`, `location`, `craft`, `collectionName`, `seoTitle`, `seoDescription`, `story`, `collaborationDetails`, `lastmod` and a `gallery` array (`src`, `alt`, `width`, `height`, and optional `caption`).
3. Keep the story at 150 words or more. The build rejects short stories, missing image alt text/dimensions, invalid slugs and overlong SEO metadata.
4. Run `npm run build` and review `dist/showcases/<slug>/`, the generated Showcase card and the sitemap URL.
5. Commit the approved content and assets, deploy, and confirm the canonical URL, structured data and image rights.

Legacies Showcases is a curated edit of exceptional pieces; Legacies Across Borders gives audiences context to encounter cultures and makers through work from different places. The current dataset contains three clearly marked featured-piece placeholders only. No partner identity or individual profile is published.

## Editorial photography

The Legacies Atlas uses two locally hosted Pexels photographs as illustrative editorial references, not as images of Legacies partners or collections. They are credited on the page and may be used on websites under the [Pexels License](https://www.pexels.com/license/): [traditional attire portrait](https://www.pexels.com/photo/man-in-traditional-attire-on-a-sunny-street-39634272/) and [colorful traditional clothing portrait](https://www.pexels.com/photo/smiling-woman-in-traditional-clothes-on-street-10698019/).

The Atlas globe uses simplified country polygons from [Natural Earth](https://www.naturalearthdata.com/) via [datasets/geo-countries](https://github.com/datasets/geo-countries), available under the MIT license. Country boundaries are illustrative, not authoritative; selecting a region or country centers and highlights that area on the globe.

## Configuration

Hostinger runs the Node.js application from Git. Review [MIGRATION.md](./MIGRATION.md) before changing DNS or moving hosting providers.

For the partner application database, admin review dashboard, applicant progress accounts and Resend email setup, follow [APPLICATIONS_SETUP.md](./APPLICATIONS_SETUP.md).

## Agent-readable resources

- `/llms.txt` summarizes the site and links its key pages.
- `/index.md` is returned from the homepage when the request prefers `text/markdown`; the HTML response also advertises it with a `Link` header.
- `/.well-known/mcp/server-card.json` describes the public read-only MCP service at `/api/mcp`.
- `site.js` registers a read-only WebMCP overview tool when the browser exposes `navigator.modelContext`.
- The Terms page is a draft and remains `noindex` until reviewed. No phone number or street address is published or invented.

The onboarding country selector contains all 249 country and territory entries from ISO 3166-1. After a country is selected, its searchable city suggestions load from the locally bundled GeoNames-derived dataset; applicants can still type a city that is not listed. City suggestions cover populated places over 1,000 people and administrative seats down to PPLA3, rather than every village or settlement. Dataset attribution and licensing are included in `assets/data/cities/ATTRIBUTION.txt`.

The `/stories` route and story template are scaffolding only; the journal is noindex until approved posts are ready. Editorial outlines in `drafts/` are not copied into the deployable build.
