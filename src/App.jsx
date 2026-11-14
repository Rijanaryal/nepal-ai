import React, { useEffect, useRef, useState } from "react";
import nepalAiLogo from "../nepal-ai-logo.webp";

const maxImageBytes = 4 * 1024 * 1024;
const maxImagesPerTurn = 3;
const imageMimeTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
const imageMimeByExtension = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

function getImageMimeType(file) {
  if (imageMimeTypes.has(file.type.toLowerCase())) return file.type.toLowerCase();
  const extension = file.name.split(".").pop()?.toLowerCase();
  return imageMimeByExtension[extension] || "";
}

function readImageAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("The image could not be read."));
      }
    };
    reader.onerror = () => reject(reader.error || new Error("The image could not be read."));
    reader.readAsDataURL(file);
  });
}

function getBase64Data(dataUrl) {
  const separator = dataUrl.indexOf(",");
  if (separator < 0) throw new Error("The image data is invalid.");
  return dataUrl.slice(separator + 1);
}

const suggestions = [
  {
    icon: "compass",
    label: "Explore Nepal",
    prompt: "What are some unforgettable places to visit in Nepal?",
    tint: "saffron",
  },
  {
    icon: "code",
    label: "Learn something",
    prompt: "Explain how APIs work, with a simple example.",
    tint: "blue",
  },
  {
    icon: "sparkle",
    label: "Write & create",
    prompt: "Help me write a short, warm welcome message in Nepali.",
    tint: "rose",
  },
];

const initialChats = [
  "A beginner’s guide to Python",
  "Weekend in Pokhara",
  "Understanding photosynthesis",
];

function Icon({ name, size = 20, strokeWidth = 1.8 }) {
  const paths = {
    mountain: (
      <>
        <path d="m3 19 6.5-11 3.2 5.2 2-3.1L21 19H3Z" />
        <path d="m7.6 11.2 1.9 1.4 1.5-.7M14.4 12.5l1.5 1.1 1.6-.6" />
      </>
    ),
    plus: <path d="M12 5v14M5 12h14" />,
    search: (
      <>
        <circle cx="10.8" cy="10.8" r="6.8" />
        <path d="m16 16 4 4" />
      </>
    ),
    panel: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <path d="M9 4v16" />
      </>
    ),
    compass: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m15.6 8.4-2.2 5-5 2.2 2.2-5 5-2.2Z" />
      </>
    ),
    code: (
      <>
        <path d="m8 8-4 4 4 4M16 8l4 4-4 4m-2-11-4 14" />
      </>
    ),
    sparkle: (
      <>
        <path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-2-5.8L4 11l6-2.2L12 3Z" />
        <path d="m19 14 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14Z" />
      </>
    ),
    send: <path d="m21 3-7.2 18-3.9-7.9L2 9.2 21 3ZM10 13l4-4" />,
    globe: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
      </>
    ),
    paperclip: (
      <path d="m8.5 12.5 6.4-6.4a3.2 3.2 0 0 1 4.5 4.5l-8.8 8.8a5 5 0 0 1-7.1-7.1l8.4-8.4" />
    ),
    chevron: <path d="m7 10 5 5 5-5" />,
    menu: (
      <>
        <path d="M4 7h16M4 12h16M4 17h16" />
      </>
    ),
    message: (
      <>
        <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.6-3.2A7.5 7.5 0 1 1 20 11.5Z" />
        <path d="M8.5 11.5h7M8.5 14.5h4" />
      </>
    ),
    close: <path d="m6 6 12 12M18 6 6 18" />,
  };

  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}

function MountainArt() {
  return (
    <svg
      className="mountain-art"
      viewBox="0 0 760 190"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M0 164 112 78l53 41 80-88 91 103 66-57 71 59 83-97 105 99 50-36 49 34"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <path
        d="m210 68 35-37 37 42-19-9-13 12-12-9-15 12-13-11ZM531 65l30-26 34 31-17-7-11 10-13-8-12 9-11-9Z"
        stroke="currentColor"
        strokeWidth="1"
      />
      <path
        d="M0 178c76-14 145-10 216-1s151 10 227-1 178-12 317 0"
        stroke="currentColor"
        strokeWidth="1"
      />
      <path
        d="M0 188c108-10 193-4 286 2s177 1 262-5 142-5 212 1"
        stroke="currentColor"
        strokeWidth="1"
        opacity=".55"
      />
      <circle cx="380" cy="33" r="13" stroke="currentColor" strokeWidth="1" />
      <path d="M380 12v-5m0 52v-5m21-21h5m-52 0h5" stroke="currentColor" />
    </svg>
  );
}

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchEnabled, setSearchEnabled] = useState(false);
  const [studyMode, setStudyMode] = useState(false);
  const [input, setInput] = useState("");
  const [chatQuery, setChatQuery] = useState("");
  const [activeChat, setActiveChat] = useState(null);
  const [messages, setMessages] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isAnalyzingImage, setIsAnalyzingImage] = useState(false);
  const [pendingImages, setPendingImages] = useState([]);
  const [activeImages, setActiveImages] = useState([]);
  const [isPreparingImages, setIsPreparingImages] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [notice, setNotice] = useState("");
  const requestId = useRef(0);
  const imageInput = useRef(null);
  const imageUrls = useRef(new Set());
  const imagePreparationId = useRef(0);
  const preparingImages = useRef(false);
  const visibleChats = initialChats.filter((chat) =>
    chat.toLowerCase().includes(chatQuery.trim().toLowerCase()),
  );

  useEffect(
    () => () => {
      imagePreparationId.current += 1;
      imageUrls.current.forEach((url) => URL.revokeObjectURL(url));
      imageUrls.current.clear();
    },
    [],
  );

  async function addImageFiles(fileList) {
    if (preparingImages.current || isLoading) return;

    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const availableSlots = maxImagesPerTurn - pendingImages.length;
    if (availableSlots <= 0) {
      setNotice(`Attach up to ${maxImagesPerTurn} images per message.`);
      return;
    }

    preparingImages.current = true;
    const currentPreparationId = ++imagePreparationId.current;
    setIsPreparingImages(true);
    const acceptedImages = [];
    const errors = [];

    try {
      for (const file of files) {
        if (acceptedImages.length >= availableSlots) {
          errors.push(`Attach up to ${maxImagesPerTurn} images per message.`);
          break;
        }

        const mimeType = getImageMimeType(file);
        if (!mimeType) {
          errors.push(`${file.name} is not a supported image format.`);
          continue;
        }
        if (file.size === 0) {
          errors.push(`${file.name} is empty.`);
          continue;
        }
        if (file.size > maxImageBytes) {
          errors.push(`${file.name} is larger than 4 MB.`);
          continue;
        }

        let previewUrl = "";
        try {
          previewUrl = URL.createObjectURL(file);
          const dataUrl = await readImageAsDataUrl(file);
          if (currentPreparationId !== imagePreparationId.current) {
            URL.revokeObjectURL(previewUrl);
            break;
          }
          imageUrls.current.add(previewUrl);
          acceptedImages.push({
            id: previewUrl,
            name: file.name,
            mimeType,
            size: file.size,
            dataUrl,
            previewUrl,
          });
        } catch (error) {
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          console.error("IMAGE PREPARATION FAILED:", error);
          errors.push(`Could not read ${file.name}.`);
        }
      }
    } finally {
      if (currentPreparationId === imagePreparationId.current) {
        preparingImages.current = false;
        setIsPreparingImages(false);
      }
    }

    if (currentPreparationId !== imagePreparationId.current) return;
    setPendingImages((current) => [...current, ...acceptedImages]);
    setNotice(errors.join(" "));
  }

  function removePendingImage(imageId) {
    const image = pendingImages.find((item) => item.id === imageId);
    if (image) {
      URL.revokeObjectURL(image.previewUrl);
      imageUrls.current.delete(image.previewUrl);
    }
    setPendingImages((current) => current.filter((item) => item.id !== imageId));
  }

  function handleDragEnter(event) {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    setIsDragging(true);
  }

  function handleDragOver(event) {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }

  function handleDragLeave(event) {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setIsDragging(false);
    }
  }

  function handleDrop(event) {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    setIsDragging(false);
    void addImageFiles(event.dataTransfer.files);
  }

  function startNewChat() {
    requestId.current += 1;
    imagePreparationId.current += 1;
    preparingImages.current = false;
    imageUrls.current.forEach((url) => URL.revokeObjectURL(url));
    imageUrls.current.clear();
    setActiveChat(null);
    setMessages([]);
    setInput("");
    setNotice("");
    setIsLoading(false);
    setIsSearching(false);
    setIsAnalyzingImage(false);
    setPendingImages([]);
    setActiveImages([]);
    setIsPreparingImages(false);
    setSidebarOpen(false);
  }

  async function submitMessage(event) {
    event.preventDefault();
    const text =
      input.trim() ||
      (pendingImages.length > 0
        ? "Please explain this image and read any visible text."
        : "");
    if (!text || isLoading || isPreparingImages) return;

    const searchForRequest = searchEnabled;
    const studyForRequest = studyMode;
    const imagesForRequest =
      pendingImages.length > 0 ? pendingImages : activeImages;
    const imageAttachments = pendingImages.map(
      ({ id, name, mimeType, previewUrl }) => ({
        id,
        name,
        mimeType,
        previewUrl,
      }),
    );
    setActiveChat(text.length > 34 ? `${text.slice(0, 34)}…` : text);
    const conversation = [
      ...messages,
      { role: "user", content: text, images: imageAttachments },
    ];
    const requestMessages = conversation.slice(-20);
    if (requestMessages[0]?.role === "assistant") requestMessages.shift();
    const currentRequestId = ++requestId.current;
    setMessages(conversation);
    setInput("");
    setNotice("");
    setIsLoading(true);
    setIsSearching(searchForRequest);
    setIsAnalyzingImage(imagesForRequest.length > 0);
    if (pendingImages.length > 0) setActiveImages(pendingImages);
    setPendingImages([]);

    try {
      const imagePayload = imagesForRequest.map(({ mimeType, dataUrl }) => ({
        mimeType,
        data: getBase64Data(dataUrl),
      }));
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: requestMessages.map(({ role, content }) => ({
            role,
            content,
          })),
          search: searchForRequest,
          study: studyForRequest,
          images: imagePayload,
        }),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "The request could not be completed.");
      }

      if (currentRequestId !== requestId.current) return;
      setMessages([
        ...conversation,
        {
          role: "assistant",
          content: result.answer,
          sources: result.sources || [],
        },
      ]);
    } catch (error) {
      if (currentRequestId !== requestId.current) return;
      setMessages([
        ...conversation,
        {
          role: "assistant",
          content: error.message || "The request could not be completed. Please try again.",
          isError: true,
        },
      ]);
    } finally {
      if (currentRequestId === requestId.current) {
        setIsLoading(false);
        setIsSearching(false);
        setIsAnalyzingImage(false);
      }
    }
  }

  function chooseSuggestion(prompt) {
    setInput(prompt);
    document.querySelector(".composer-input")?.focus();
  }

  return (
    <div className="app-shell">
      {sidebarOpen && (
        <button
          className="sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside className={`sidebar${sidebarOpen ? " sidebar-open" : ""}`}>
        <a
          href="#home"
          className="brand"
          aria-label="NEPAL AI home"
          onClick={startNewChat}
        >
          <span className="brand-mark">
            <img src={nepalAiLogo} alt="" />
          </span>
          <span className="brand-copy">
            <span className="brand-name">NEPAL AI</span>
            <span className="brand-tagline">INTELLIGENCE FROM THE HIMALAYAS</span>
          </span>
        </a>

        <div className="sidebar-actions">
          <button className="side-action primary-action" onClick={startNewChat}>
            <Icon name="plus" size={18} />
            <span>New chat</span>
            <span className="shortcut">⌘ K</span>
          </button>
          <button
            className="side-action"
            onClick={() => document.querySelector(".chat-search")?.focus()}
          >
            <Icon name="search" size={18} />
            <input
              className="chat-search"
              placeholder="Search conversations"
              aria-label="Search conversations"
              value={chatQuery}
              onChange={(event) => setChatQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") event.currentTarget.blur();
              }}
            />
            <span className="search-shortcut">⌕</span>
          </button>
        </div>

        <div className="history">
          <div className="section-label">YOUR SPACE</div>
          <div className="history-heading">Recent conversations</div>
          <div className="history-list">
            {activeChat && (
              <button className="history-item active-history">
                <Icon name="message" size={16} />
                <span>{activeChat}</span>
              </button>
            )}
            {visibleChats.map((chat) => (
              <button
                className="history-item"
                key={chat}
                onClick={() => {
                  setActiveChat(chat);
                  setMessages([]);
                  setNotice("This conversation is a preview. Chat history will be saved once a backend is connected.");
                  setSidebarOpen(false);
                }}
              >
                <Icon name="message" size={16} />
                <span>{chat}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="sidebar-bottom">
          <div className="online-card">
            <span className="online-icon"><Icon name="sparkle" size={17} /></span>
            <span>
              <strong>Made for curious minds</strong>
              <small>From Nepal, for everyone.</small>
            </span>
            <span className="online-dot" />
          </div>
          <button className="profile-button">
            <span className="avatar">न</span>
            <span className="profile-copy">
              <strong>Guest explorer</strong>
              <small>Personal workspace</small>
            </span>
            <span className="profile-more">···</span>
          </button>
        </div>
      </aside>

      <main
        className={`main-panel${isDragging ? " main-panel-dragging" : ""}`}
        id="home"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDragging && (
          <div className="drop-overlay" role="status" aria-live="polite">
            Drop images to attach them to your message
          </div>
        )}
        <header className="topbar">
          <button
            className="icon-button mobile-menu"
            aria-label="Open navigation"
            onClick={() => setSidebarOpen(true)}
          >
            <Icon name="menu" />
          </button>
          <div className="topbar-heading">
            <img className="topbar-logo" src={nepalAiLogo} alt="" />
            <div className="breadcrumb">
              <span className="breadcrumb-muted">NEPAL AI</span>
              <span className="breadcrumb-divider">/</span>
              <span>{activeChat || "New conversation"}</span>
            </div>
          </div>
          <div className={`topbar-right${isLoading ? " topbar-busy" : ""}`}>
            <span
              className={`status-label${isLoading ? " status-loading" : ""}`}
              role="status"
              aria-live="polite"
            >
              <span className={`online-dot${isSearching ? " searching-dot" : ""}`} />
              {isLoading
                ? isSearching
                  ? "Searching the web…"
                  : isAnalyzingImage
                    ? "Analyzing image…"
                    : "Thinking…"
                : "Preview"}
            </span>
            <button className="share-button" onClick={() => setNotice("Sharing will be available when accounts are enabled.")}>
              <span className="share-icon">↗</span> Share
            </button>
          </div>
        </header>

        <section className={`conversation${messages.length ? " has-messages" : ""}`}>
          {messages.length === 0 ? (
            <div className="welcome">
              <div className="welcome-eyebrow">
                <span className="eyebrow-line" />
                <span>YOUR THOUGHTFUL AI COMPANION</span>
                <span className="eyebrow-line" />
              </div>
              <div className="hero-mark">
                <Icon name="mountain" size={33} strokeWidth={1.45} />
                <span className="hero-mark-spark">✳</span>
              </div>
              <h1>
                A little closer to
                <span> everything.</span>
              </h1>
              <p className="welcome-subtitle">
                Namaste <span className="namaste">🙏</span> What would you like to discover today?
              </p>
              <p className="welcome-description">
                Ask big questions, learn something new, or explore Nepal and beyond.
                <br className="desktop-break" /> Here for you in English and नेपाली.
              </p>
              <div className="language-pills">
                <span><span className="language-dot" /> ENGLISH</span>
                <span><span className="language-dot nepali-dot" /> नेपाली</span>
              </div>
              <MountainArt />
            </div>
          ) : (
            <div className="message-list" aria-live="polite">
              <div className="conversation-date"><span /> TODAY <span /></div>
              {messages.map((message, index) => (
                <div
                  className={`message-row ${message.role === "user" ? "user-message" : "assistant-message"}`}
                  key={`${index}-${message.role}`}
                >
                  <span className={`message-avatar ${message.role === "assistant" ? "assistant-avatar" : ""}`}>
                    {message.role === "user" ? "न" : <Icon name="mountain" size={17} />}
                  </span>
                  <div className="message-content">
                    <div className="message-author">
                      {message.role === "user" ? "You" : "NEPAL AI"}
                      <span>{message.role === "user" ? "just now" : message.isError ? "could not reply" : "just now"}</span>
                    </div>
                    {message.images?.length > 0 && (
                      <div className="message-images">
                        {message.images.map((image) => (
                          <figure className="message-image" key={image.id}>
                            <img src={image.previewUrl} alt={image.name} />
                            <figcaption>{image.name}</figcaption>
                          </figure>
                        ))}
                      </div>
                    )}
                    <p className={message.isError ? "message-error" : ""}>{message.content}</p>
                    {message.sources?.length > 0 && (
                      <div className="message-sources">
                        <strong>Sources</strong>
                        {message.sources.map((source) => (
                          <a
                            href={source.url}
                            key={source.url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {source.title}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {isLoading && (
                <div className="message-row assistant-message" role="status" aria-live="polite">
                  <span className="message-avatar assistant-avatar"><Icon name="mountain" size={17} /></span>
                  <div className="message-content">
                    <div className="message-author">NEPAL AI</div>
                    <p className="thinking-indicator">
                      {isSearching
                        ? "Searching the web…"
                        : isAnalyzingImage
                          ? "Analyzing image…"
                          : "Thinking…"}
                    </p>
                  </div>
                </div>
              )}
              {notice && (
                <div className="preview-notice">
                  <span className="notice-sparkle"><Icon name="sparkle" size={17} /></span>
                  <p>{notice}</p>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="composer-area">
          {messages.length === 0 && (
            <div className="suggestions">
              <div className="suggestions-heading">
                <span>NOT SURE WHERE TO START?</span>
                <span className="suggestions-rule" />
              </div>
              <div className="suggestion-grid">
                {suggestions.map((item) => (
                  <button
                    className="suggestion-card"
                    key={item.label}
                    onClick={() => chooseSuggestion(item.prompt)}
                  >
                    <span className={`suggestion-icon ${item.tint}`}><Icon name={item.icon} size={19} /></span>
                    <span className="suggestion-copy">
                      <strong>{item.label}</strong>
                      <small>{item.prompt}</small>
                    </span>
                    <span className="suggestion-arrow">↗</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {notice && messages.length === 0 && (
            <div className="composer-notice" role="status">
              <span>{notice}</span>
              <button
                type="button"
                aria-label="Dismiss message"
                onClick={() => setNotice("")}
              >
                <Icon name="close" size={14} />
              </button>
            </div>
          )}
          <form className="composer" onSubmit={submitMessage}>
            {pendingImages.length > 0 && (
              <div className="attachment-preview-list" aria-label="Image previews">
                {pendingImages.map((image) => (
                  <div className="attachment-preview" key={image.id}>
                    <img src={image.previewUrl} alt={image.name} />
                    <span className="attachment-preview-caption" title={image.name}>
                      {image.name}
                    </span>
                    <button
                      type="button"
                      className="remove-attachment"
                      aria-label={`Remove ${image.name}`}
                      disabled={isLoading || isPreparingImages}
                      onClick={() => removePendingImage(image.id)}
                    >
                      <Icon name="close" size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <textarea
              className="composer-input"
              value={input}
              maxLength={8000}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form.requestSubmit();
                }
              }}
              placeholder="Ask NEPAL AI anything..."
              aria-label="Ask NEPAL AI anything"
              rows={1}
            />
            <div className="composer-toolbar">
              <div className="composer-tools">
                <button
                  type="button"
                  className={`tool-button study-toggle${studyMode ? " study-active" : ""}`}
                  aria-pressed={studyMode}
                  onClick={() => setStudyMode((enabled) => !enabled)}
                >
                  <Icon name="sparkle" size={15} />
                  <span>Study</span>
                </button>
                <button
                  type="button"
                  className={`tool-button search-toggle${searchEnabled ? " search-active" : ""}`}
                  aria-pressed={searchEnabled}
                  onClick={() => setSearchEnabled((enabled) => !enabled)}
                >
                  <Icon name="globe" size={16} />
                  <span>Search the web</span>
                  <span className="toggle-indicator" />
                </button>
                <button
                  type="button"
                  className="tool-button attach-button"
                  title="Attach up to 3 PNG, JPEG, or WEBP images (4 MB each)"
                  aria-label="Attach images"
                  disabled={isLoading || isPreparingImages}
                  onClick={() => imageInput.current?.click()}
                >
                  <Icon name="paperclip" size={17} />
                  <span>Image</span>
                </button>
                <input
                  ref={imageInput}
                  className="image-file-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                  multiple
                  onChange={(event) => {
                    const files = Array.from(event.currentTarget.files || []);
                    event.currentTarget.value = "";
                    void addImageFiles(files);
                  }}
                />
              </div>
              <div className="composer-right-tools">
                <button
                  type="button"
                  className="language-selector"
                  onClick={() => setNotice("NEPAL AI is designed for English and Nepali. More languages are coming.")}
                >
                  <span className="language-selector-icon">文</span>
                  <span>Auto</span>
                  <Icon name="chevron" size={13} />
                </button>
                <button
                  className="send-button"
                  type="submit"
                  aria-label="Send message"
                  disabled={
                    (!input.trim() && pendingImages.length === 0) ||
                    isLoading ||
                    isPreparingImages
                  }
                >
                  <Icon name="send" size={17} strokeWidth={2} />
                </button>
              </div>
            </div>
          </form>
          <p className="disclaimer">
            NEPAL AI can make mistakes. <span>Check important information.</span>
          </p>
          <footer className="footer-note">
            <span>Thoughtfully made in Nepal</span>
            <span className="footer-separator">·</span>
            <span className="footer-mountain">▲</span>
            <span>For the curious, everywhere</span>
          </footer>
        </section>
      </main>
    </div>
  );
}
