# Temple Devotee FAQ Chat Widget

A lightweight, **zero-API-cost** static HTML/CSS/JS chat widget powered by `faqs.json`. It uses client-side **fuzzy keyword matching**, **live type-ahead suggestions**, and **clickable quick-reply buttons** (by category and related questions), and runs for free on **GitHub Pages**, **Cloudflare Pages**, or **Firebase Hosting**.

## Files Included

| File | Purpose |
| --- | --- |
| `index.html` | Landing page + floating chat widget (supports `?mode=inline` for `<iframe>` embedding) |
| `styles.css` | Responsive styles for both the landing page and the chat widget |
| `chat-widget.js` | Pure vanilla JS fuzzy matcher (Levenshtein distance + prefix + synonym map) and quick-reply UI |
| `faqs.json` | 28 public FAQs converted from your Excel sheet (internal staff notes & review status excluded) |
| `convert_excel_to_json.py` | Zero-dependency Python script to regenerate `faqs.json` whenever your Excel `.xlsx` file is updated |
| `firebase.json` | Ready-to-use static hosting config for Firebase Hosting |

## Updating FAQs from Excel

Whenever you add new rows (e.g., FAQs #29–30) or update answers in your Excel workbook:

```bash
python convert_excel_to_json.py your_faqs.xlsx faqs.json
```

- Automatically preserves curated `keywords` for existing questions and generates base keywords for new ones.
- Automatically excludes `Internal Guidance / Follow-up` and `Review Status` so staff-only notes never appear in public JSON.

## Local Preview

Because browsers block `fetch('./faqs.json')` over `file://`, preview with any tiny local web server:

```bash
python -m http.server 8080
```

Then open `http://localhost:8080` in your browser (or `http://localhost:8080/?mode=inline` for embed mode).

## Free Static Hosting Options

### 1. GitHub Pages
1. Create a GitHub repository and push `index.html`, `styles.css`, `chat-widget.js`, and `faqs.json`.
2. Go to **Settings → Pages → Build and deployment**.
3. Choose **Deploy from a branch**, select `main` and `/ (root)`, and click **Save**.
4. Your site will go live at `https://<username>.github.io/<repo-name>/`.

### 2. Cloudflare Pages
1. Push the folder to GitHub (or use **Direct Upload** in the Cloudflare dashboard).
2. In Cloudflare Dashboard → **Workers & Pages → Create → Pages**.
3. Connect the repo (leave Build command empty and Build output directory as `/`) or drag-and-drop the files directly.
4. Deploys globally on Cloudflare's free tier at `https://<project>.pages.dev`.

### 3. Firebase Hosting
1. Install Firebase CLI (`npm install -g firebase-tools`) and sign in (`firebase login`).
2. Run `firebase init hosting` (or link your project with `firebase use --add`) — `firebase.json` is already configured.
3. Deploy with:
   ```bash
   firebase deploy --only hosting
   ```

## Embedding Into an Existing Temple Website

Once hosted, you can embed the chat widget cleanly inside any existing page using `?mode=inline`:

```html
<iframe
  src="https://YOUR-HOSTED-URL/?mode=inline"
  title="Temple FAQ Chat Assistant"
  style="width: 100%; max-width: 420px; height: 600px; border: 1px solid #e7dfd5; border-radius: 16px;"
  loading="lazy"
></iframe>
```
