import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { request as httpRequest } from "node:http";

process.env.GROQ_API_KEY = "test-groq-key";
process.env.GROQ_MODEL = "openai/gpt-oss-20b";
process.env.GROQ_VISION_MODEL = "qwen/qwen3.8-27b";
process.env.TAVILY_API_KEY = "";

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

async function withMockGroq(callback, answer = "Mocked NEPAL AI response.") {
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
        choices: [{ message: { content: answer } }],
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

test("account routes validate input and report missing PostgreSQL configuration", async () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const invalidResponse = await fetch(`http://127.0.0.1:${port}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "", email: "bad", password: "short" }),
    });
    const invalidBody = await invalidResponse.json();
    assert.equal(invalidResponse.status, 400);
    assert.match(invalidBody.error, /name/);

    const invalidLoginResponse = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "", password: "" }),
    });
    assert.equal(invalidLoginResponse.status, 400);

    const sessionResponse = await fetch(`http://127.0.0.1:${port}/api/auth/session`);
    assert.deepEqual(await sessionResponse.json(), { user: null });

    const validResponse = await fetch(`http://127.0.0.1:${port}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Test User",
        email: "test@example.com",
        password: "test-password-123",
      }),
    });
    const validBody = await validResponse.json();
    assert.equal(validResponse.status, 503);
    assert.match(validBody.error, /DATABASE_URL/);
  } finally {
    if (originalDatabaseUrl !== undefined) {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
  }
});

const liveDataFallback =
  "I'm sorry, but I don’t have access to live data or the ability to browse the internet, so I can’t provide today’s current news. If you’d like up-to-date information, you might check reliable news websites, news apps, or official news channels. Let me know if there’s anything else I can help with!";

test("text chats continue using the configured text model", async () => {
  const { result, groqPayload } = await withMockGroq(() =>
    postChat({ messages: [{ role: "user", content: "Namaste" }] }),
  );

  assert.equal(result.status, 200);
  assert.equal(result.body.answer, "Mocked NEPAL AI response.");
  assert.equal(groqPayload.model, "openai/gpt-oss-20b");
  assert.equal(groqPayload.messages.at(-1).content, "Namaste");
});

test("approved memory items are included as system context", async () => {
  const { result, groqPayload } = await withMockGroq(() =>
    postChat({
      messages: [{ role: "user", content: "What do I prefer?" }],
      memory: ["My preferred language is Nepali"],
    }),
  );

  assert.equal(result.status, 200);
  const systemContext = groqPayload.messages[0].content;
  assert.match(systemContext, /My preferred language is Nepali/);
  assert.match(systemContext, /user-approved persistent memory items/);
});

test("memory items reject invalid payload shapes", async () => {
  const result = await postChat({
    messages: [{ role: "user", content: "Hello" }],
    memory: ["valid", 42],
  });

  assert.equal(result.status, 400);
  assert.match(result.body.error, /Memory must contain/);
});

test("adaptive mode, personality and private response metadata are returned safely", async () => {
  const { result, groqPayload } = await withMockGroq(
    () =>
      postChat({
        messages: [{ role: "user", content: "Teach me step by step how to bake bread" }],
        personality: "friendly",
      }),
    'Bread needs flour, water, yeast, and time.\n[[NEPAL_META:{"confidence":"medium","followUps":["Give me a simple recipe","How does yeast work?","Can I make this without dairy?","What is the best way to store it?"],"concepts":["Bread","Yeast"],"connections":[{"from":"Yeast","to":"Bread","label":"leavens"}],"timeline":[{"event":"Mix ingredients","when":"First"}]}]]',
  );

  assert.equal(result.status, 200);
  assert.equal(result.body.answer, "Bread needs flour, water, yeast, and time.");
  assert.equal(result.body.answerMode, "tutorial");
  assert.equal(result.body.confidence, "medium");
  assert.deepEqual(result.body.followUps, [
    "Give me a simple recipe",
    "How does yeast work?",
    "Can I make this without dairy?",
    "What is the best way to store it?",
  ]);
  assert.deepEqual(result.body.concepts, ["Bread", "Yeast"]);
  assert.deepEqual(result.body.connections, [
    { from: "Yeast", to: "Bread", label: "leavens" },
  ]);
  assert.deepEqual(result.body.timeline, [
    { event: "Mix ingredients", when: "First" },
  ]);
  assert.match(groqPayload.messages[0].content, /warm, encouraging, conversational voice/);
  assert.match(groqPayload.messages[0].content, /do not make every emphasized phrase green or assign colors sentence by sentence/);
  assert.match(groqPayload.messages[0].content, /Use \[green:text\] for genuinely positive outcomes/);
  assert.match(groqPayload.messages[0].content, /End every answer with one concise, relevant takeaway or practical tip/);
  assert.match(groqPayload.messages[0].content, /This green takeaway must be the final content of the answer/);
  assert.match(groqPayload.messages[0].content, /Never ask whether the user found a routine answer helpful/);
  assert.match(groqPayload.messages[0].content, /provide 3-4 short, specific follow-up questions directly related to the current conversation/);
  assert.match(groqPayload.messages[0].content, /For greetings and trivial answers, use an empty followUps array/);
});

test("private response metadata is stripped when the model adds trailing text", async () => {
  const { result } = await withMockGroq(
    () => postChat({ messages: [{ role: "user", content: "Explain hydropower." }] }),
    'Hydropower can generate electricity from flowing water.\n[[NEPAL_META:{"confidence":"medium","followUps":["How does hydropower affect local ecosystems?"],"concepts":["Hydropower"],"connections":[],"timeline":[]}]] Extra trailing text',
  );

  assert.equal(result.status, 200);
  assert.equal(result.body.answer, "Hydropower can generate electricity from flowing water.");
  assert.equal(result.body.confidence, "medium");
  assert.deepEqual(result.body.followUps, ["How does hydropower affect local ecosystems?"]);
});

test("unsupported answer personalities are rejected", async () => {
  const result = await postChat({
    messages: [{ role: "user", content: "Hello" }],
    personality: "unbounded",
  });

  assert.equal(result.status, 400);
  assert.match(result.body.error, /supported answer style/);
});

test("visual requests select diagram-first instructions", async () => {
  const { result, groqPayload } = await withMockGroq(() =>
    postChat({
      messages: [{ role: "user", content: "Create a flowchart for planning a trip" }],
    }),
  );

  assert.equal(result.status, 200);
  assert.equal(result.body.answerMode, "visual");
  assert.match(groqPayload.messages[0].content, /concise Mermaid flowchart/);
});

test("current-events questions automatically search Tavily and cite usable results", async () => {
  const originalFetch = globalThis.fetch;
  const originalSearchKey = process.env.TAVILY_API_KEY;
  const sourceUrl = "https://example.com/nepal-news";
  let tavilyRequest;
  let groqPayload;

  process.env.TAVILY_API_KEY = "test-tavily-key";
  globalThis.fetch = async (url, options) => {
    if (String(url) === "https://api.tavily.com/search") {
      tavilyRequest = {
        method: options.method,
        headers: options.headers,
        body: JSON.parse(options.body),
      };
      return new Response(
        JSON.stringify({
          results: [
            {
              url: sourceUrl,
              title: "Nepal news update",
              content: "A current report about Nepal.",
            },
            {
              url: "javascript:alert(1)",
              title: "Unsafe result",
              content: "This must not reach Groq.",
            },
            {
              url: "https://example.com/no-content",
              title: "Missing content",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    assert.equal(
      String(url),
      "https://api.groq.com/openai/v1/chat/completions",
    );
    groqPayload = JSON.parse(options.body);
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: "Current answer. [1]" } }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  try {
    const result = await postChat({
      messages: [
        { role: "user", content: "What are the latest news headlines in Nepal today?" },
      ],
    });

    assert.equal(result.status, 200);
    assert.equal(result.body.answer, "Current answer. [1]");
    assert.deepEqual(result.body.sources, [
      { title: "Nepal news update", url: sourceUrl },
    ]);
    assert.deepEqual(result.body.search, {
      status: "ok",
      auto: true,
      reason: null,
    });
    assert.equal(tavilyRequest.method, "POST");
    assert.equal(tavilyRequest.headers["Content-Type"], "application/json");
    assert.equal(tavilyRequest.body.api_key, "test-tavily-key");
    assert.equal(
      tavilyRequest.body.query,
      "What are the latest news headlines in Nepal today?",
    );
    assert.equal(tavilyRequest.body.max_results, 5);
    assert.equal(tavilyRequest.body.include_domains.length, 29);
    assert.ok(tavilyRequest.body.include_domains.includes("kathmandupost.com"));
    assert.equal(tavilyRequest.body.time_range, "day");
    assert.match(
      groqPayload.messages[0].content,
      /Tavily search results[\s\S]*A current report about Nepal/,
    );
    assert.doesNotMatch(
      groqPayload.messages[0].content,
      /Unsafe result|This must not reach Groq|Missing content/,
    );
  } finally {
    globalThis.fetch = originalFetch;
    process.env.TAVILY_API_KEY = originalSearchKey;
  }
});

test("current-events questions return the fallback when search is not configured", async () => {
  const originalFetch = globalThis.fetch;
  const originalSearchKey = process.env.TAVILY_API_KEY;
  let providerCalled = false;

  process.env.TAVILY_API_KEY = "";
  globalThis.fetch = async () => {
    providerCalled = true;
    throw new Error("No provider request should be made without a search key.");
  };

  try {
    const result = await postChat({
      messages: [{ role: "user", content: "What is the latest news today?" }],
    });

    assert.equal(result.status, 200);
    assert.equal(result.body.answer, liveDataFallback);
    assert.deepEqual(result.body.search, {
      status: "unavailable",
      auto: true,
      reason: "not_configured",
    });
    assert.equal(providerCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
    process.env.TAVILY_API_KEY = originalSearchKey;
  }
});

test("current-events questions return the fallback when live search fails", async () => {
  const originalFetch = globalThis.fetch;
  const originalSearchKey = process.env.TAVILY_API_KEY;
  let groqCalled = false;

  process.env.TAVILY_API_KEY = "test-tavily-key";
  globalThis.fetch = async (url) => {
    if (String(url) === "https://api.tavily.com/search") {
      return new Response("Search unavailable.", { status: 503 });
    }

    groqCalled = true;
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: "Unexpected model answer." } }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  try {
    const result = await postChat({
      messages: [{ role: "user", content: "What happened in the news today?" }],
    });

    assert.equal(result.status, 200);
    assert.equal(result.body.answer, liveDataFallback);
    assert.deepEqual(result.body.search, {
      status: "unavailable",
      auto: true,
      reason: "provider_unavailable",
    });
    assert.equal(groqCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
    process.env.TAVILY_API_KEY = originalSearchKey;
  }
});

test("current-events questions do not call the model without usable sources", async () => {
  const originalFetch = globalThis.fetch;
  const originalSearchKey = process.env.TAVILY_API_KEY;
  let groqCalled = false;

  process.env.TAVILY_API_KEY = "test-tavily-key";
  globalThis.fetch = async (url) => {
    if (String(url) === "https://api.tavily.com/search") {
      return new Response(
        JSON.stringify({ results: [] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    groqCalled = true;
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: "Unexpected model answer." } }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  try {
    const result = await postChat({
      messages: [{ role: "user", content: "What are today's news headlines?" }],
    });

    assert.equal(result.status, 200);
    assert.equal(result.body.answer, liveDataFallback);
    assert.deepEqual(result.body.search, {
      status: "empty",
      auto: true,
      reason: "no_usable_results",
    });
    assert.equal(groqCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
    process.env.TAVILY_API_KEY = originalSearchKey;
  }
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

test("translation requests do not auto-search translated text", async () => {
  const { result, groqPayload } = await withMockGroq(() =>
    postChat({
      messages: [
        { role: "user", content: "Translate today's news into Nepali." },
      ],
      translation: true,
    }),
  );

  assert.equal(result.status, 200);
  assert.match(groqPayload.messages[0].content, /return only the translation/i);
  assert.doesNotMatch(groqPayload.messages[0].content, /Tavily search results/);
});

test("Kundali extraction requests use strict chart-reading instructions", async () => {
  const pngData =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l3sAAAAASUVORK5CYII=";
  const { result, groqPayload } = await withMockGroq(() =>
    postChat({
      messages: [{ role: "user", content: "Extract this Kundali as JSON." }],
      images: [{ mimeType: "image/png", data: pngData }],
      kundaliTask: true,
    }),
  );

  assert.equal(result.status, 200);
  assert.match(groqPayload.messages[0].content, /Return one valid JSON object only/);
  assert.match(groqPayload.messages[0].content, /Do not calculate placements/);
});

test("Kundali context is included only when explicitly selected", async () => {
  const profile = {
    ascendant: { sign: "Leo" },
    moonSign: "Taurus",
    verifiedByUser: true,
  };
  const { result, groqPayload } = await withMockGroq(() =>
    postChat({
      messages: [{ role: "user", content: "Will I get a good job in 2027?" }],
      kundaliContext: true,
      kundaliProfile: profile,
    }),
  );

  assert.equal(result.status, 200);
  assert.match(groqPayload.messages[0].content, /"moonSign":"Taurus"/);
  assert.match(groqPayload.messages[0].content, /dedicated Kundali\/horoscope conversation/);
  assert.match(groqPayload.messages[0].content, /direct them to the regular NEPAL AI chat/);
  assert.match(groqPayload.messages[0].content, /not scientifically proven/);
});

test("Kundali extraction requires chart images", async () => {
  const result = await postChat({
    messages: [{ role: "user", content: "Extract this Kundali as JSON." }],
    kundaliTask: true,
  });

  assert.equal(result.status, 400);
  assert.match(result.body.error, /attach a Kundali chart image/i);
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
