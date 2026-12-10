# NEPAL AI — Document Studio integration

This patch adds a Document Studio entry to the existing NEPAL AI top bar. It uses the existing Express/Groq server for AI content generation and generates downloadable files in the browser.

## Files to replace / add

Replace these existing files with the patched versions:
- `src/App.jsx`
- `src/styles.css`
- `server/index.js`

Add these new files:
- `src/DocumentStudio.jsx`
- `src/DocumentStudio.css`

Keep your existing `index.html`, `vite.config.js`, `src/main.jsx`, logo, `.env`, and other app files unchanged.

## Install the export libraries

Run this in the project root:

```bash
npm install docx pptxgenjs html2pdf.js
```

This adds the dependencies to your existing `package.json` and updates `package-lock.json` without replacing your other dependencies or scripts.

## Environment

The new endpoint reuses the existing `GROQ_API_KEY` and `GROQ_MODEL` values. No API key is exposed to the browser. Restart the Express/Vite development servers after installing dependencies.

## What is included

- New **Create files** control in the existing top bar.
- PDF, editable DOCX, and editable PPTX output modes.
- AI-generated structured content using the existing Groq model.
- Editable title, subtitle, section headings, section text, and conclusion.
- Add/remove sections and browser-local draft autosave.
- Responsive layout and light/dark appearance.
- Server-side validation, rate limiting, timeout handling, and structured JSON validation.

PDF export uses a rendered page snapshot so non-Latin scripts can be displayed using the browser's loaded fonts; the PDF content is therefore primarily visual rather than selectable text. DOCX and PPTX retain editable text.

## Run

```bash
npm run dev
```

Then open the app and choose **Create files** in the top bar. AI generation requires the existing server-side `GROQ_API_KEY`.
