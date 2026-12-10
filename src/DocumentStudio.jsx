import { useEffect, useMemo, useRef, useState } from "react";
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import pptxgen from "pptxgenjs";
import html2pdf from "html2pdf.js";
import "./DocumentStudio.css";

const DRAFT_KEY = "nepal-ai:document-studio:draft:v1";
const TYPES = [
  { id: "pdf", label: "PDF", detail: "Share-ready document" },
  { id: "docx", label: "Word", detail: "Editable DOCX file" },
  { id: "pptx", label: "PowerPoint", detail: "Editable slide deck" },
];

const emptyDocument = {
  title: "Untitled document",
  subtitle: "",
  sections: [],
  conclusion: "",
};

function readDraft() {
  try {
    const value = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

function safeFilename(value) {
  return (value || "nepal-ai-document")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70) || "nepal-ai-document";
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function normalizeDocument(value) {
  const sections = Array.isArray(value?.sections) ? value.sections : [];
  return {
    title: String(value?.title || "Untitled document").slice(0, 180),
    subtitle: String(value?.subtitle || "").slice(0, 300),
    sections: sections.slice(0, 18).map((section, index) => ({
      id: section.id || `section-${index}-${Math.random().toString(36).slice(2, 7)}`,
      heading: String(section.heading || `Section ${index + 1}`).slice(0, 180),
      body: String(section.body || "").slice(0, 12000),
      bullets: Array.isArray(section.bullets)
        ? section.bullets.slice(0, 12).map((item) => String(item).slice(0, 500))
        : [],
    })),
    conclusion: String(value?.conclusion || "").slice(0, 5000),
  };
}

export default function DocumentStudio({ onClose, theme = "light" }) {
  const savedDraft = useMemo(() => readDraft(), []);
  const [type, setType] = useState(savedDraft?.type || "pdf");
  const [prompt, setPrompt] = useState(savedDraft?.prompt || "");
  const [tone, setTone] = useState(savedDraft?.tone || "Professional and clear");
  const [length, setLength] = useState(savedDraft?.length || "Detailed");
  const [documentData, setDocumentData] = useState(
    normalizeDocument(savedDraft?.document || emptyDocument),
  );
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const previewRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ type, prompt, tone, length, document: documentData }),
      );
    } catch {
      setStatus("Draft could not be saved in this browser.");
    }
  }, [type, prompt, tone, length, documentData]);

  async function generateDocument() {
    if (!prompt.trim()) {
      setError("Describe the document or presentation you want to create.");
      return;
    }
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/documents/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: prompt.trim(), type, tone, length }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Document generation failed.");
      setDocumentData(normalizeDocument(payload.document));
      setStatus("Your draft is ready. You can edit every section before downloading.");
    } catch (requestError) {
      setError(requestError.message || "Could not generate the document. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function updateSection(id, changes) {
    setDocumentData((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.id === id ? { ...section, ...changes } : section,
      ),
    }));
  }

  function addSection() {
    setDocumentData((current) => ({
      ...current,
      sections: [
        ...current.sections,
        { id: `section-${Date.now()}`, heading: "New section", body: "", bullets: [] },
      ],
    }));
  }

  function removeSection(id) {
    setDocumentData((current) => ({
      ...current,
      sections: current.sections.filter((section) => section.id !== id),
    }));
  }

  async function exportPdf() {
    if (!previewRef.current) return;
    setExporting(true);
    setError("");
    try {
      await document.fonts?.ready;
      await html2pdf()
        .set({
          margin: [12, 12, 14, 12],
          filename: `${safeFilename(documentData.title)}.pdf`,
          image: { type: "jpeg", quality: 0.96 },
          html2canvas: { scale: 2, useCORS: true, backgroundColor: "#ffffff", scrollY: 0 },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
          pagebreak: { mode: ["css", "legacy"] },
        })
        .from(previewRef.current)
        .save();
      setStatus("PDF downloaded.");
    } catch (exportError) {
      setError(exportError.message || "PDF export failed.");
    } finally {
      setExporting(false);
    }
  }

  async function exportWord() {
    setExporting(true);
    setError("");
    try {
      const children = [
        new Paragraph({ text: documentData.title, heading: HeadingLevel.TITLE, spacing: { after: 180 } }),
      ];
      if (documentData.subtitle) {
        children.push(new Paragraph({ children: [new TextRun({ text: documentData.subtitle, italics: true })], spacing: { after: 260 } }));
      }
      documentData.sections.forEach((section) => {
        children.push(new Paragraph({ text: section.heading, heading: HeadingLevel.HEADING_1, spacing: { before: 220, after: 100 } }));
        if (section.body) children.push(new Paragraph({ text: section.body, spacing: { after: 120 } }));
        section.bullets.forEach((bullet) => children.push(new Paragraph({ text: bullet, bullet: { indent: 360 }, spacing: { after: 60 } })));
      });
      if (documentData.conclusion) {
        children.push(new Paragraph({ text: "Conclusion", heading: HeadingLevel.HEADING_1, spacing: { before: 220, after: 100 } }));
        children.push(new Paragraph({ text: documentData.conclusion }));
      }
      const file = new Document({ sections: [{ properties: {}, children }] });
      const blob = await Packer.toBlob(file);
      downloadBlob(blob, `${safeFilename(documentData.title)}.docx`);
      setStatus("Editable Word document downloaded.");
    } catch (exportError) {
      setError(exportError.message || "Word export failed.");
    } finally {
      setExporting(false);
    }
  }

  async function exportPowerPoint() {
    setExporting(true);
    setError("");
    try {
      const pptx = new pptxgen();
      pptx.layout = "LAYOUT_WIDE";
      pptx.author = "NEPAL AI";
      pptx.subject = "AI-generated presentation";
      pptx.title = documentData.title;
      pptx.company = "NEPAL AI";
      pptx.theme = {
        headFontFace: "Aptos Display",
        bodyFontFace: "Aptos",
        lang: "en-US",
      };
      const addTextSlide = (heading, body, bullets = []) => {
        const slide = pptx.addSlide();
        slide.background = { color: "F7F4EC" };
        slide.addText(heading, { x: 0.65, y: 0.55, w: 12, h: 0.8, fontFace: "Aptos Display", fontSize: 27, bold: true, color: "17243A", breakLine: false, fit: "shrink" });
        if (body) slide.addText(body, { x: 0.72, y: 1.55, w: 11.8, h: bullets.length ? 2.7 : 4.8, fontFace: "Aptos", fontSize: 17, color: "343A46", breakLine: false, valign: "top", fit: "shrink", paraSpaceAfterPt: 10 });
        if (bullets.length) slide.addText(bullets.map((text) => ({ text, options: { bullet: { indent: 18 }, hanging: 4, breakLine: true } })), { x: 0.9, y: 4.25, w: 11.2, h: 2.1, fontFace: "Aptos", fontSize: 16, color: "343A46", valign: "top", fit: "shrink" });
        slide.addText("NEPAL AI", { x: 11.2, y: 7.12, w: 1.4, h: 0.18, fontSize: 8, color: "9A6A35", align: "right" });
      };
      const cover = pptx.addSlide();
      cover.background = { color: "17243A" };
      cover.addText(documentData.title, { x: 0.9, y: 2.0, w: 11.5, h: 1.6, fontFace: "Aptos Display", fontSize: 34, bold: true, color: "FFFFFF", align: "center", valign: "mid", fit: "shrink" });
      if (documentData.subtitle) cover.addText(documentData.subtitle, { x: 1.3, y: 3.8, w: 10.7, h: 0.9, fontSize: 18, color: "E8D9BD", align: "center", fit: "shrink" });
      documentData.sections.forEach((section) => addTextSlide(section.heading, section.body, section.bullets));
      if (documentData.conclusion) addTextSlide("Conclusion", documentData.conclusion);
      await pptx.writeFile({ fileName: `${safeFilename(documentData.title)}.pptx` });
      setStatus("Editable PowerPoint presentation downloaded.");
    } catch (exportError) {
      setError(exportError.message || "PowerPoint export failed.");
    } finally {
      setExporting(false);
    }
  }

  async function download() {
    if (!documentData.title.trim()) {
      setError("Add a title before downloading.");
      return;
    }
    if (type === "pdf") return exportPdf();
    if (type === "docx") return exportWord();
    return exportPowerPoint();
  }

  return (
    <div className={`document-studio-backdrop ${theme === "dark" ? "is-dark" : ""}`} role="dialog" aria-modal="true" aria-labelledby="document-studio-title">
      <section className="document-studio">
        <header className="ds-header">
          <div className="ds-brand">
            <span className="ds-brand-mark">N</span>
            <div><strong id="document-studio-title">Document Studio</strong><small>Create documents and presentations with NEPAL AI</small></div>
          </div>
          <button type="button" className="ds-close" onClick={onClose} aria-label="Close Document Studio">×</button>
        </header>

        <div className="ds-type-tabs" role="tablist" aria-label="Document format">
          {TYPES.map((item) => (
            <button type="button" role="tab" aria-selected={type === item.id} className={type === item.id ? "is-selected" : ""} key={item.id} onClick={() => setType(item.id)}>
              <strong>{item.label}</strong><small>{item.detail}</small>
            </button>
          ))}
        </div>

        <div className="ds-body">
          <aside className="ds-brief">
            <div className="ds-section-kicker">01 / CREATE</div>
            <h2>What should we make?</h2>
            <label className="ds-field-label" htmlFor="ds-prompt">Describe your topic</label>
            <textarea id="ds-prompt" className="ds-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Example: Create an MBA-level report on the impact of social media marketing in Nepal, with an introduction, key findings, examples and conclusion." rows={7} maxLength={5000} />
            <div className="ds-options">
              <label><span>Tone</span><select value={tone} onChange={(event) => setTone(event.target.value)}><option>Professional and clear</option><option>Academic</option><option>Simple and student-friendly</option><option>Persuasive</option><option>Creative</option></select></label>
              <label><span>Detail</span><select value={length} onChange={(event) => setLength(event.target.value)}><option>Concise</option><option>Standard</option><option>Detailed</option><option>Comprehensive</option></select></label>
            </div>
            <button type="button" className="ds-generate" onClick={generateDocument} disabled={busy || !prompt.trim()}>{busy ? <><span className="ds-spinner" /> Creating your draft…</> : "✦ Generate with NEPAL AI"}</button>
            <p className="ds-hint">Your draft is editable. Review facts and sources before submitting or sharing.</p>
            {error && <p className="ds-error" role="alert">{error}</p>}
            {status && <p className="ds-status" role="status">{status}</p>}
          </aside>

          <section className="ds-preview-area">
            <div className="ds-preview-toolbar"><div><div className="ds-section-kicker">02 / EDIT & PREVIEW</div><strong>Live document preview</strong></div><button type="button" className="ds-add-section" onClick={addSection}>＋ Add section</button></div>
            <article className="ds-page" ref={previewRef}>
              <input className="ds-title-edit" aria-label="Document title" value={documentData.title} onChange={(event) => setDocumentData((current) => ({ ...current, title: event.target.value }))} />
              <textarea className="ds-subtitle-edit" aria-label="Document subtitle" value={documentData.subtitle} onChange={(event) => setDocumentData((current) => ({ ...current, subtitle: event.target.value }))} placeholder="Add a subtitle or short description" rows={2} />
              {documentData.sections.length === 0 ? <div className="ds-empty-preview"><span>✧</span><strong>Your document will appear here</strong><p>Enter a topic and select Generate. You can then edit the title, headings and content.</p></div> : documentData.sections.map((section, index) => (
                <section className="ds-edit-section" key={section.id}>
                  <div className="ds-section-heading-row"><input aria-label={`Section ${index + 1} heading`} value={section.heading} onChange={(event) => updateSection(section.id, { heading: event.target.value })} /><button type="button" onClick={() => removeSection(section.id)} aria-label="Remove section">×</button></div>
                  <textarea aria-label={`${section.heading} content`} value={section.body} onChange={(event) => updateSection(section.id, { body: event.target.value })} rows={Math.min(10, Math.max(3, Math.ceil(section.body.length / 95)))} placeholder="Write this section…" />
                  {section.bullets.length > 0 && <ul>{section.bullets.map((bullet, bulletIndex) => <li key={`${section.id}-${bulletIndex}`}>{bullet}</li>)}</ul>}
                </section>
              ))}
              {documentData.sections.length > 0 && <section className="ds-conclusion"><h2>Conclusion</h2><textarea aria-label="Conclusion" value={documentData.conclusion} onChange={(event) => setDocumentData((current) => ({ ...current, conclusion: event.target.value }))} rows={4} placeholder="Add a conclusion…" /></section>}
              <div className="ds-page-footer">Prepared with NEPAL AI · Intelligence from the Himalayas</div>
            </article>
            <footer className="ds-download-row"><div><strong>Ready to export?</strong><small>{type === "pdf" ? "PDF preview is exported as a formatted document." : type === "docx" ? "Word file remains editable in Microsoft Word and compatible editors." : "PowerPoint slides remain editable."}</small></div><button type="button" onClick={download} disabled={exporting || documentData.sections.length === 0}>{exporting ? "Preparing file…" : `Download ${type.toUpperCase()}`}</button></footer>
          </section>
        </div>
      </section>
    </div>
  );
}
