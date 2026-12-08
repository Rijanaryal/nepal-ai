# NEPAL AI

A full-page, responsive bilingual AI assistant inspired by Nepal and the Himalayas.

## Run locally

Install dependencies:

```bash
npm install
```

Copy `.env.example` to `.env` and add your Groq API key:

```env
GROQ_API_KEY=your_groq_api_key_here
GROQ_MODEL=openai/gpt-oss-20b
GROQ_VISION_MODEL=qwen/qwen3.8-27b
TAVILY_API_KEY=your_tavily_api_key_here
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require
PORT=3001
```

Keep `.env` private. API keys are used only by the backend and are never sent to the browser. The Tavily key is needed when **Search the web** is enabled or a time-sensitive question triggers automatic search. Search sends the latest question to Tavily.

Set `DATABASE_URL` to a PostgreSQL connection string to enable accounts. On first signup, the API creates its `app_users` and `app_sessions` tables. Visitors can ask one question before being asked to sign up or log in; signup then takes them to login. PostgreSQL stores account and session data; chat history remains stored in the browser on that device.

Text and vision use separate Groq models. `GROQ_VISION_MODEL` must name a supported vision model; the backend currently allows `qwen/qwen3.8-27b` and `meta-models/muse-spark-open`. Groq lists Qwen 3.8 as a preview model, so confirm that it is available for your account and re-check Groq's model documentation before production use.

If you previously exposed an API key in `.env.example` or committed it to GitHub, revoke it and generate a new one.

Get your API key from:
https://console.groq.com/keys

Create a Tavily Search API key from:
https://app.tavily.com/

## Start the application

Start the frontend and API together:

```bash
npm run dev
```

Vite runs the frontend at:

http://localhost:5173

The Express API runs at:

http://localhost:3001

Vite proxies `/api` requests to the Express API.

Without a Groq API key, the UI and API health check still work, but chat requests return a setup error. If live search is unavailable or returns no usable sources for a current-events question, NEPAL AI returns a fixed notice instead of guessing.

## Image intelligence

Use the **Image** button to select or drag up to three PNG, JPG/JPEG, or WEBP images into the chat. Each image is limited to 4 MB. Preview and remove images before sending; you can also send an image without typing a question. NEPAL AI uses the vision model to describe diagrams, answer questions, explain educational material, and read clearly visible text. Turn on **Study** for patient, step-by-step tutoring. It responds in Nepali, Romanized Nepali, English, or mixed language based on the conversation.

The browser checks the selected type and size; the API validates the declared MIME type against the file signature and enforces the same size and image-count limits. Images are held in memory, sent to Groq as base64 image input, and are not written to disk or stored in a database by this app. The latest image attachment is reused for follow-up questions in the current browser conversation; starting a new chat clears it. Do not upload sensitive images unless you are comfortable sending them to Groq.

Visible-text extraction currently uses the vision model's image understanding; there is no separate Tesseract/OCR service. Model responses may misread small or blurry text, so check important results.

Groq vision documentation: https://console.groq.com/docs/vision

## Translation

The sidebar includes an English ↔ Nepali converter. Translation requests use the configured Groq model and are kept separate from chat history.

## Kundali AI

Open **Horoscope · Kundali AI** in the sidebar and consent to chart processing before uploading a PDF or PNG/JPEG/WEBP image. PDFs are rendered in the browser and up to the first three pages are sent to the configured Groq vision model for structured extraction. Review or edit the extracted JSON before marking it verified, then choose **Open Horoscope chat** to start a separate astrology conversation.

The saved chart profile and Horoscope conversation are stored separately from regular chat history in this browser's local storage; this project has no account system or cloud database. Chart context is sent to Groq only from Horoscope chat. Horoscope conversations are restricted to astrology topics; use the regular chat for general questions. Uploaded chart files are not retained by this app. The model extracts visible chart information but does not calculate planetary positions or guarantee astrological predictions. Astrology is interpretive, not scientifically proven.

## Production build

Create a production frontend build:

```bash
npm run build
```

Start the production Express server (including the built frontend):

```bash
npm start
```

For Render, use `npm install` and `npm run build` as the build command, and
`npm start` as the start command. The server serves the generated `dist`
directory and listens on Render's `PORT`.

Run the API image-payload tests:

```bash
npm test
```

## Current scope

- AI chat powered by Groq.
- Separate text and vision models through `GROQ_MODEL` and `GROQ_VISION_MODEL`.
- Nepali, Romanized Nepali, English, and mixed-language responses.
- English-first interface with an English/Nepali language switch.
- Sidebar English ↔ Nepali translation.
- Conversation context within requests.
- API request validation and rate limiting.
- PostgreSQL-backed email/password signup, login, and sessions.
- One-question guest access followed by an account prompt.
- Backend API health check.
- Optional Tavily Search grounding with source links.
- Automatic Tavily Search for detected current-events questions, with a no-data fallback.
- Image selection, drag and drop, previews, removal, and image-aware answers.
- Kundali PDF/image reading, editable structured profile, local-device storage, and opt-in chart context.

### Not implemented yet

- Account-linked or cloud-synced chart profiles and conversation history.
- A Vedic astrology calculation engine for independently calculating placements, houses, or Dashas.
- Standalone OCR engine; visible text is read by the vision model.
- Custom-trained image models.
- Production deployment configuration.

**Note:** Search requires `TAVILY_API_KEY`. Without it, normal chat still works; current-events questions receive the fixed live-data-unavailable response.

## Roadmap for a custom visual model

Connecting Groq gives NEPAL AI access to an existing model; it does **not** train or create a NEPAL AI model. A practical path toward owned visual capabilities is:

1. **Collect permitted data:** start with images you own or datasets whose licenses explicitly allow your intended training and deployment. Record source, license, consent, and any restrictions; remove personal or sensitive information.
2. **Label consistently:** define a small task and annotation guide (for example, Nepali textbook diagram classes or common objects). Review ambiguous labels and keep train, validation, and test sets separate by source.
3. **Learn computer-vision basics:** images and tensors, preprocessing, CNNs and vision transformers, loss functions, optimizers, overfitting, and reproducible experiments.
4. **Train a small baseline:** begin with image classification before attempting OCR or a vision-language model. Use a held-out test set and compare against a simple baseline.
5. **Evaluate by use case:** track accuracy and per-class precision/recall, inspect a confusion matrix, test Nepali/English and low-quality images separately, and check errors before deployment.
6. **Try transfer learning:** fine-tune a suitably licensed pretrained classifier with your labeled data. This creates a specialized model, not a general-purpose multimodal assistant.
7. **Integrate behind a provider interface:** keep a stable backend contract for image analysis, then add a self-hosted model as one provider while retaining Groq as a fallback. Validate outputs and monitor latency, cost, and accuracy.
8. **Reduce API dependence gradually:** first handle narrow tasks locally (classification or OCR), then route only supported tasks to the local model and send other visual questions to Groq.

JavaScript options include [TensorFlow.js](https://www.tensorflow.org/js), which can train or run models in browsers and Node.js and supports transfer learning, and [Transformers.js](https://huggingface.co/docs/transformers.js), which runs compatible pretrained vision models using ONNX Runtime in the browser. For larger training jobs, Python/PyTorch is usually more practical; export a compatible model to TensorFlow.js or ONNX for JavaScript inference. Browser WebGPU support and model size can limit performance.
