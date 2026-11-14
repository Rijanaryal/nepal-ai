import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { request as httpRequest } from "node:http";

process.env.GROQ_API_KEY = "test-groq-key";
process.env.GROQ_MODEL = "openai/gpt-oss-20b";
process.env.GROQ_VISION_MODEL = "qwen/qwen3.8-27b";
process.env.BRAVE_SEARCH_API_KEY = "";

const { app } = await import("./index.js");
let server;
let port;

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  port = server.address().port;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

function postChat(body) {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        hostname: "127.0.0.1",
        port,
        path: "/api/chat",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Connection: "close",
        },
      },
      (response) => {
        let responseBody = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          responseBody += chunk;
        });
        response.on("end", () => {
          resolve({
            status: response.statusCode,
            body: JSON.parse(responseBody),
          });
        });
      },
    );

    request.on("error", reject);
    request.end(JSON.stringify(body));
  });
}

async function withMockGroq(callback) {
  const originalFetch = globalThis.fetch;
  let groqPayload;

  globalThis.fetch = async (url, options) => {
    assert.equal(
      String(url),
      "https://api.groq.com/openai/v1/chat/completions",
    );
    groqPayload = JSON.parse(options.body);
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: "Mocked NEPAL AI response." } }],
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  };

  try {
    const result = await callback();
    return { result, groqPayload };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("text chats continue using the configured text model", async () => {
  const { result, groqPayload } = await withMockGroq(() =>
    postChat({ messages: [{ role: "user", content: "Namaste" }] }),
  );

  assert.equal(result.status, 200);
  assert.equal(result.body.answer, "Mocked NEPAL AI response.");
  assert.equal(groqPayload.model, "openai/gpt-oss-20b");
  assert.equal(groqPayload.messages.at(-1).content, "Namaste");
});

test("Study mode sends Nepal-focused teaching instructions", async () => {
  const { result, groqPayload } = await withMockGroq(() =>
    postChat({
      messages: [{ role: "user", content: "Explain fractions." }],
      study: true,
    }),
  );

  assert.equal(result.status, 200);
  assert.match(groqPayload.messages[0].content, /patient tutor for a student in Nepal/i);
});

test("valid PNG input is sent to the vision model as an image URL", async () => {
  const pngData =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l3sAAAAASUVORK5CYII=";
  const { result, groqPayload } = await withMockGroq(() =>
    postChat({
      messages: [{ role: "user", content: "Explain this image." }],
      images: [{ mimeType: "image/png", data: pngData }],
    }),
  );

  assert.equal(result.status, 200);
  assert.equal(groqPayload.model, "qwen/qwen3.8-27b");
  assert.deepEqual(groqPayload.messages.at(-1).content, [
    { type: "text", text: "Explain this image." },
    {
      type: "image_url",
      image_url: { url: `data:image/png;base64,${pngData}` },
    },
  ]);
});

test("image bytes that do not match the declared format are rejected", async () => {
  const originalFetch = globalThis.fetch;
  let providerCalled = false;
  globalThis.fetch = async () => {
    providerCalled = true;
    throw new Error("Provider must not be called for invalid images.");
  };

  try {
    const result = await postChat({
      messages: [{ role: "user", content: "What is this?" }],
      images: [{ mimeType: "image/png", data: Buffer.from("not an image").toString("base64") }],
    });

    assert.equal(result.status, 400);
    assert.match(result.body.error, /does not match its format/i);
    assert.equal(providerCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
