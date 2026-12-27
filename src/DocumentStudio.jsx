import { useEffect, useMemo, useRef, useState } from "react";
import "./DocumentStudio.css";

const DRAFT_KEY = "nepal-ai:document-studio:draft:v3";

let diagramEngine;
function loadDiagramEngine() {
  diagramEngine ??= import("mermaid").then(({ default: mermaid }) => {
    mermaid.initialize({ startOnLoad: false, theme: "default", securityLevel: "strict", flowchart: { curve: "basis", htmlLabels: true } });
    return mermaid;
  });
  return diagramEngine;
}

function DiagramPreview({ diagram, index }) {
  const hostRef = useRef(null);
  const [diagramError, setDiagramError] = useState("");
  useEffect(() => {
    let active = true;
    async function renderDiagram() {
      if (!hostRef.current || !diagram?.code) return;
      try {
        const mermaid = await loadDiagramEngine();
        if (!active) return;
        const id = `nepal-ai-diagram-${index}-${Math.random().toString(36).slice(2, 8)}`;
        const result = await mermaid.render(id, diagram.code);
        if (active && hostRef.current) { hostRef.current.innerHTML = result.svg; setDiagramError(""); }
      } catch (error) { if (active) setDiagramError("Diagram could not be rendered. Check the generated flowchart syntax."); }
    }
    renderDiagram();
    return () => { active = false; };
  }, [diagram?.code, index]);
  return <section className="ds-diagram-card">
    <div className="ds-diagram-title">{diagram?.title || `Diagram ${index + 1}`}</div>
    {diagram?.description && <p>{diagram.description}</p>}
    {diagramError ? <div className="ds-diagram-error">{diagramError}<pre>{diagram?.code}</pre></div> : <div className="ds-diagram-canvas" ref={hostRef} />}
  </section>;
}


const FORMATS = [
  { id: "pdf", label: "PDF" },
  { id: "docx", label: "Word" },
  { id: "pptx", label: "PowerPoint" },
];

const STARTERS = [
  {
    label: "Professional resume",
    prompt:
      "Create a modern, professional resume. Organize it with a strong professional summary, skills, work experience, projects, education, certifications, and contact details. Use clear, concise bullet points. Do not invent personal details, employers, dates, qualifications, or achievements; use clear placeholders wherever information is missing.",
    type: "docx",
  },
  {
    label: "Academic report",
    prompt:
      "Create a well-structured academic report with an introduction, background, main discussion, key findings, recommendations, and conclusion. Use a clear student-friendly academic tone. Include source suggestions where useful, but do not fabricate citations or statistics.",
    type: "docx",
  },
  {
    label: "Presentation",
    prompt:
      "Create a polished presentation with a title slide, a logical story, concise slide headings, readable bullet points, examples, and a final key-takeaways slide. Keep each slide focused and avoid overcrowding.",
    type: "pptx",
  },
  {
    label: "Business proposal",
    prompt:
      "Create a professional business proposal with an executive summary, problem, proposed solution, target audience, implementation plan, budget considerations, risks, and next steps. Clearly mark assumptions instead of inventing facts.",
    type: "pdf",
  },
];

const EMPTY_DOCUMENT = {
  title: "Untitled document",
  subtitle: "",
  sections: [],
  conclusion: "",
  diagrams: [],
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
    sections: sections.slice(0, 30).map((section, index) => ({
      id: section.id || `section-${index}-${Math.random().toString(36).slice(2, 7)}`,
      heading: String(section.heading || `Section ${index + 1}`).slice(0, 180),
      body: String(section.body || "").slice(0, 16000),
      bullets: Array.isArray(section.bullets)
        ? section.bullets.slice(0, 20).map((item) => String(item).slice(0, 700))
        : [],
    })),
    conclusion: String(value?.conclusion || "").slice(0, 7000),
    diagrams: Array.isArray(value?.diagrams) ? value.diagrams.slice(0, 12).map((diagram, index) => ({
      id: diagram.id || `diagram-${index}`,
      title: String(diagram.title || `Diagram ${index + 1}`).slice(0, 180),
      description: String(diagram.description || "").slice(0, 1000),
      code: String(diagram.code || "").slice(0, 12000),
    })).filter((diagram) => diagram.code.trim()) : [],
  };
}

export default function DocumentStudio({ onClose, theme = "light" }) {
  const savedDraft = useMemo(() => readDraft(), []);
  const [format, setFormat] = useState(savedDraft?.format || "pdf");
  const [prompt, setPrompt] = useState(savedDraft?.prompt || "");
  const [documentData, setDocumentData] = useState(
    normalizeDocument(savedDraft?.document || EMPTY_DOCUMENT)
  );
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [hasGenerated, setHasGenerated] = useState(
    Boolean(savedDraft?.document?.sections?.length)
  );
  const previewRef = useRef(null);
  const promptRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ format, prompt, document: documentData })
      );
    } catch {
      // Private browsing or full storage should not prevent document creation.
    }
  }, [format, prompt, documentData]);

  async function generateDocument(nextPrompt = prompt) {
    if (!nextPrompt.trim()) {
      setError("Tell NEPAL AI what you want to create.");
      promptRef.current?.focus();
      return;
    }

    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/documents/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: `${nextPrompt.trim()}\n\nDOCUMENT QUALITY REQUIREMENTS: Create a complete, detailed and clearly explained result. Do not artificially shorten it. Use a logical title, introduction, meaningful headings, definitions, step-by-step explanations, examples, practical applications, key takeaways and conclusion where appropriate. For processes, systems, workflows, algorithms, comparisons or cause-and-effect topics, include useful Mermaid flowchart diagrams. Return diagrams as an array of objects with title, description and code (Mermaid syntax only). Never invent personal details, facts, statistics or citations.`,
          type: format,
          tone: "Professional and clear",
          length: "Comprehensive",
          includeDiagrams: true,
          outputInstructions: "Create a complete, detailed, clearly explained document. Use meaningful headings, definitions, step-by-step explanations, examples, key takeaways, and practical applications where relevant. Do not artificially shorten the answer. For processes, systems, workflows, comparisons, algorithms, or cause-and-effect topics, include one or more valid Mermaid flowchart diagrams in document.diagrams. Each diagram must have title, description, and code containing Mermaid syntax only. Keep diagram labels short and readable. Never invent facts, references, statistics, or personal details.",
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || "Could not create your document. Please try again.");
      }
      if (!payload.document || !Array.isArray(payload.document.sections)) {
        throw new Error("The AI response was incomplete. Please try again.");
      }
      setDocumentData(normalizeDocument(payload.document));
      setHasGenerated(true);
      setStatus(`Draft created${payload.document.diagrams?.length ? ` with ${payload.document.diagrams.length} diagram(s)` : ""}. You can edit the content before downloading.`);
    } catch (requestError) {
      setError(requestError.message || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function chooseStarter(starter) {
    setPrompt(starter.prompt);
    setFormat(starter.type);
    setError("");
    setStatus("");
    promptRef.current?.focus();
  }

  function updateSection(id, changes) {
    setDocumentData((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.id === id ? { ...section, ...changes } : section
      ),
    }));
  }

  function updateBullet(sectionId, bulletIndex, value) {
    setDocumentData((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.id === sectionId
          ? {
              ...section,
              bullets: section.bullets.map((bullet, index) =>
                index === bulletIndex ? value : bullet
              ),
            }
          : section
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
    setHasGenerated(true);
  }

  function removeSection(id) {
    setDocumentData((current) => ({
      ...current,
      sections: current.sections.filter((section) => section.id !== id),
    }));
  }

  function addBullet(sectionId) {
    setDocumentData((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.id === sectionId
          ? { ...section, bullets: [...section.bullets, ""] }
          : section
      ),
    }));
  }

  async function exportPdf() {
    if (!previewRef.current) return;
    setExporting(true);
    setError("");
    try {
      const { default: html2pdf } = await import("html2pdf.js");
      await document.fonts?.ready;
      await html2pdf()
        .set({
          margin: [12, 13, 14, 13],
          filename: `${safeFilename(documentData.title)}.pdf`,
          image: { type: "jpeg", quality: 0.98 },
          html2canvas: {
            scale: 2,
            useCORS: true,
            backgroundColor: "#ffffff",
            scrollY: 0,
            windowWidth: 1000,
          },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
          pagebreak: { mode: ["css", "legacy"], avoid: [".ds-export-section"] },
        })
        .from(previewRef.current)
        .save();
      setStatus("Your PDF has been downloaded.");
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
      const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await import("docx");
      const children = [
        new Paragraph({
          text: documentData.title,
          heading: HeadingLevel.TITLE,
          spacing: { after: 180 },
        }),
      ];

      if (documentData.subtitle) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: documentData.subtitle, italics: true })],
            spacing: { after: 260 },
          })
        );
      }

      documentData.sections.forEach((section) => {
        children.push(
          new Paragraph({
            text: section.heading,
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 220, after: 100 },
          })
        );
        if (section.body) {
          section.body.split(/\n+/).filter(Boolean).forEach((line) => {
            children.push(new Paragraph({ text: line, spacing: { after: 120 } }));
          });
        }
        section.bullets.filter((item) => item.trim()).forEach((bullet) => {
          children.push(
            new Paragraph({
              text: bullet,
              bullet: { indent: 360 },
              spacing: { after: 70 },
            })
          );
        });
      });

      if (documentData.diagrams?.length) {
        documentData.diagrams.forEach((diagram) => {
          children.push(new Paragraph({ text: diagram.title, heading: HeadingLevel.HEADING_1 }));
          if (diagram.description) children.push(new Paragraph({ text: diagram.description }));
          children.push(new Paragraph({ text: diagram.code, spacing: { after: 160 } }));
        });
      }

      if (documentData.conclusion) {
        children.push(
          new Paragraph({
            text: "Conclusion",
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 220, after: 100 },
          }),
          new Paragraph({ text: documentData.conclusion })
        );
      }

      const file = new Document({
        creator: "NEPAL AI",
        title: documentData.title,
        sections: [{ properties: {}, children }],
      });
      const blob = await Packer.toBlob(file);
      downloadBlob(blob, `${safeFilename(documentData.title)}.docx`);
      setStatus("Your editable Word document has been downloaded.");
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
      const { default: pptxgen } = await import("pptxgenjs");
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

      const addContentSlide = (heading, body, bullets = []) => {
        const slide = pptx.addSlide();
        slide.background = { color: "FFFFFF" };
        slide.addText(heading, {
          x: 0.7, y: 0.55, w: 11.9, h: 0.8,
          fontFace: "Aptos Display", fontSize: 27, bold: true,
          color: "17243A", breakLine: false, fit: "shrink",
        });
        slide.addShape(pptx.ShapeType.line, {
          x: 0.72, y: 1.45, w: 1.1, h: 0,
          line: { color: "6D7CF5", width: 3 },
        });
        if (body) {
          slide.addText(body, {
            x: 0.75, y: 1.75, w: 11.6, h: bullets.length ? 2.5 : 4.9,
            fontFace: "Aptos", fontSize: 17, color: "343A46",
            valign: "top", breakLine: false, fit: "shrink",
            paraSpaceAfterPt: 10,
          });
        }
        if (bullets.length) {
          slide.addText(
            bullets.filter((item) => item.trim()).map((text) => ({
              text,
              options: { bullet: { indent: 18 }, hanging: 4, breakLine: true },
            })),
            {
              x: 0.9, y: body ? 4.35 : 2.0, w: 11.2, h: body ? 2.0 : 4.3,
              fontFace: "Aptos", fontSize: 16, color: "343A46",
              valign: "top", fit: "shrink",
            }
          );
        }
        slide.addText("NEPAL AI", {
          x: 10.9, y: 7.12, w: 1.7, h: 0.18,
          fontSize: 8, color: "7B8495", align: "right",
        });
      };

      const cover = pptx.addSlide();
      cover.background = { color: "17243A" };
      cover.addText(documentData.title, {
        x: 0.9, y: 2.0, w: 11.5, h: 1.6,
        fontFace: "Aptos Display", fontSize: 34, bold: true,
        color: "FFFFFF", align: "center", valign: "mid", fit: "shrink",
      });
      if (documentData.subtitle) {
        cover.addText(documentData.subtitle, {
          x: 1.3, y: 3.8, w: 10.7, h: 0.9,
          fontSize: 18, color: "D8DDF5", align: "center", fit: "shrink",
        });
      }

      documentData.sections.forEach((section) =>
        addContentSlide(section.heading, section.body, section.bullets)
      );
      (documentData.diagrams || []).forEach((diagram) => {
        addContentSlide(diagram.title || "Process diagram", diagram.description || "Flowchart source is included in the document notes.", [diagram.code]);
      });
      if (documentData.conclusion) {
        addContentSlide("Conclusion", documentData.conclusion);
      }
      await pptx.writeFile({ fileName: `${safeFilename(documentData.title)}.pptx` });
      setStatus("Your editable PowerPoint has been downloaded.");
    } catch (exportError) {
      setError(exportError.message || "PowerPoint export failed.");
    } finally {
      setExporting(false);
    }
  }

  async function download() {
    if (!documentData.title.trim() || documentData.sections.length === 0) {
      setError("Create a document with at least one section before downloading.");
      return;
    }
    if (format === "pdf") return exportPdf();
    if (format === "docx") return exportWord();
    return exportPowerPoint();
  }

  const canDownload = hasGenerated && documentData.sections.length > 0;

  return (
    <div className={`document-studio-backdrop ${theme === "dark" ? "is-dark" : ""}`}>
      <section
        className="document-studio"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ds-title"
      >
        <header className="ds-topbar">
          <div className="ds-brand">
            <span className="ds-brand-icon">N</span>
            <div>
              <strong id="ds-title">NEPAL AI Studio</strong>
              <span>Documents, resumes & presentations</span>
            </div>
          </div>
          <div className="ds-topbar-actions">
            <span className="ds-saved-indicator"><i /> Draft saved locally</span>
            <button type="button" className="ds-close" onClick={onClose} aria-label="Close studio">×</button>
          </div>
        </header>

        <main className="ds-workspace">
          <section className="ds-create-panel">
            <div className="ds-welcome">
              <span className="ds-eyebrow">YOUR AI WORKSPACE</span>
              <h1>What are we<br /><em>creating today?</em></h1>
              <p>Describe what you need. NEPAL AI will create a draft you can edit and download.</p>
            </div>

            <div className="ds-starters">
              <span className="ds-label">START WITH</span>
              <div className="ds-starter-grid">
                {STARTERS.map((starter) => (
                  <button
                    type="button"
                    className="ds-starter"
                    key={starter.label}
                    onClick={() => chooseStarter(starter)}
                  >
                    <span>{starter.label}</span>
                    <b>↗</b>
                  </button>
                ))}
              </div>
            </div>

            <div className="ds-composer-wrap">
              <label className="ds-label" htmlFor="ds-prompt">YOUR INSTRUCTIONS</label>
              <div className="ds-composer">
                <textarea
                  ref={promptRef}
                  id="ds-prompt"
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                      event.preventDefault();
                      generateDocument();
                    }
                  }}
                  placeholder="Tell me what to create… e.g. Explain cloud computing in detail with real examples, a step-by-step workflow and a clear flowchart. Or create my professional resume…"
                  rows={5}
                  maxLength={7000}
                />
                <div className="ds-composer-bottom">
                  <span>Long, clear answers · diagrams when useful · Ctrl + Enter</span>
                  <button
                    type="button"
                    className="ds-generate"
                    onClick={() => generateDocument()}
                    disabled={busy || !prompt.trim()}
                  >
                    {busy ? <><i className="ds-spinner" /> Creating</> : <>✦ Create draft <span>→</span></>}
                  </button>
                </div>
              </div>
              <div className="ds-format-row">
                <label htmlFor="ds-format">DOWNLOAD FORMAT</label>
                <select id="ds-format" value={format} onChange={(event) => setFormat(event.target.value)}>
                  {FORMATS.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
                </select>
                <span className="ds-format-help">You can change this anytime.</span>
              </div>
              {error && <p className="ds-message ds-error" role="alert">{error}</p>}
              {status && <p className="ds-message ds-status" role="status">{status}</p>}
            </div>
            <p className="ds-privacy-note">Ask naturally. Request long explanations, examples, step-by-step guides, tables, diagrams and flowcharts. Drafts save in this browser.</p>
          </section>

          <section className="ds-editor-panel">
            <div className="ds-editor-header">
              <div>
                <span className="ds-eyebrow">DOCUMENT CANVAS</span>
                <h2>{hasGenerated ? "Your document" : "Your workspace"}</h2>
              </div>
              <div className="ds-editor-actions">
                {canDownload && (
                  <button type="button" className="ds-add-section" onClick={addSection}>＋ Section</button>
                )}
                <button
                  type="button"
                  className="ds-download"
                  onClick={download}
                  disabled={!canDownload || exporting}
                >
                  {exporting ? "Preparing…" : `↓ Download ${format.toUpperCase()}`}
                </button>
              </div>
            </div>

            {!hasGenerated ? (
              <div className="ds-empty-state">
                <div className="ds-empty-icon">✧</div>
                <h3>Your document will appear here</h3>
                <p>Choose a starting point or describe your idea. Your editable document will show up in this space.</p>
                <div className="ds-empty-points">
                  <span>01 <b>Generate</b></span>
                  <span>02 <b>Edit</b></span>
                  <span>03 <b>Download</b></span>
                </div>
              </div>
            ) : (
              <div className="ds-paper-scroll">
                <article className="ds-paper" ref={previewRef}>
                  <div className="ds-paper-topline">NEPAL AI <span>DOCUMENT</span></div>
                  <input
                    className="ds-title-edit"
                    aria-label="Document title"
                    value={documentData.title}
                    onChange={(event) => setDocumentData((current) => ({ ...current, title: event.target.value }))}
                  />
                  <textarea
                    className="ds-subtitle-edit"
                    aria-label="Document subtitle"
                    value={documentData.subtitle}
                    onChange={(event) => setDocumentData((current) => ({ ...current, subtitle: event.target.value }))}
                    placeholder="Add a subtitle or description"
                    rows={2}
                  />

                  {documentData.sections.map((section, index) => (
                    <section className="ds-export-section ds-edit-section" key={section.id}>
                      <div className="ds-section-heading-row">
                        <input
                          aria-label={`Section ${index + 1} heading`}
                          value={section.heading}
                          onChange={(event) => updateSection(section.id, { heading: event.target.value })}
                        />
                        <button type="button" onClick={() => removeSection(section.id)} aria-label="Remove section">×</button>
                      </div>
                      <textarea
                        aria-label={`${section.heading} content`}
                        value={section.body}
                        onChange={(event) => updateSection(section.id, { body: event.target.value })}
                        rows={Math.min(14, Math.max(3, Math.ceil(section.body.length / 90)))}
                        placeholder="Write or edit this section..."
                      />
                      {section.bullets.length > 0 && (
                        <ul className="ds-bullet-list">
                          {section.bullets.map((bullet, bulletIndex) => (
                            <li key={`${section.id}-${bulletIndex}`}>
                              <input
                                aria-label={`Bullet ${bulletIndex + 1}`}
                                value={bullet}
                                onChange={(event) => updateBullet(section.id, bulletIndex, event.target.value)}
                              />
                            </li>
                          ))}
                        </ul>
                      )}
                      <button type="button" className="ds-add-bullet" onClick={() => addBullet(section.id)}>＋ Add bullet</button>
                    </section>
                  ))}

                  {documentData.diagrams?.length > 0 && (
                    <section className="ds-export-section ds-diagrams-section">
                      <h2 className="ds-diagrams-heading">Diagrams & process flows</h2>
                      {documentData.diagrams.map((diagram, index) => (
                        <DiagramPreview key={diagram.id || index} diagram={diagram} index={index} />
                      ))}
                    </section>
                  )}
                  <section className="ds-export-section ds-conclusion">
                    <h2>Conclusion</h2>
                    <textarea
                      aria-label="Conclusion"
                      value={documentData.conclusion}
                      onChange={(event) => setDocumentData((current) => ({ ...current, conclusion: event.target.value }))}
                      rows={4}
                      placeholder="Add a conclusion..."
                    />
                  </section>
                  <footer className="ds-paper-footer">Prepared with NEPAL AI</footer>
                </article>
              </div>
            )}
            {busy && (
              <div className="ds-generating-overlay" role="status">
                <i className="ds-spinner" />
                <strong>Creating your draft…</strong>
                <span>Organizing your content and preparing the document.</span>
              </div>
            )}
          </section>
        </main>
      </section>
    </div>
  );
}
