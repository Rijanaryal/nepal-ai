import express from "express";
import {
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

export const NEPAL_AI_PLANS = Object.freeze({
  free: { id: "free", name: "Free", price: 0, dailyMessages: null, style: "Clear, concise and friendly. Give the direct answer first, then only the essential explanation and one useful example when needed." },
  premium: { id: "premium", name: "Premium", price: 1000, dailyMessages: 100, style: "Give detailed, well-structured answers with clear reasoning, practical examples, useful steps and relevant caveats. Explain difficult ideas patiently." },
  pro: { id: "pro", name: "Pro", price: 2000, dailyMessages: 300, style: "Use advanced analysis. Break complex problems into steps, compare alternatives, explain trade-offs, validate assumptions and provide implementation-ready examples." },
  ultimate: { id: "ultimate", name: "Ultimate", price: 4000, dailyMessages: 1000, style: "Provide comprehensive, expert-level work appropriate to the task: rigorous analysis, edge cases, implementation details, alternatives, verification steps and a concise executive summary. Do not fabricate capabilities or facts." },
});

const ESEWA_UAT_PAYMENT_URL = "https://rc-epay.esewa.com.np/api/epay/main/v2/form";
const ESEWA_LIVE_PAYMENT_URL = "https://epay.esewa.com.np/api/epay/main/v2/form";
const ESEWA_UAT_STATUS_URL = "https://rc.esewa.com.np/api/epay/transaction/status/";
const ESEWA_LIVE_STATUS_URL = "https://esewa.com.np/api/epay/transaction/status/";

function getEsewaConfig() {
  const live = process.env.ESEWA_ENV === "production";
  return {
    live,
    secret: process.env.ESEWA_SECRET_KEY?.trim() || "",
    productCode: process.env.ESEWA_PRODUCT_CODE?.trim() || (live ? "" : "EPAYTEST"),
    paymentUrl: live ? ESEWA_LIVE_PAYMENT_URL : ESEWA_UAT_PAYMENT_URL,
    statusUrl: live ? ESEWA_LIVE_STATUS_URL : ESEWA_UAT_STATUS_URL,
  };
}

function createEsewaSignature(message, secret) {
  return createHmac("sha256", secret).update(message, "utf8").digest("base64");
}

function isValidEsewaResponseSignature(data, secret) {
  if (!data || typeof data !== "object" || typeof data.signature !== "string") {
    return false;
  }

  const names = typeof data.signed_field_names === "string"
    ? data.signed_field_names.split(",").map((name) => name.trim()).filter(Boolean)
    : [];

  if (!names.length || names.length > 20 || !names.includes("transaction_uuid") || !names.includes("total_amount")) {
    return false;
  }

  const values = [];
  for (const name of names) {
    if (!/^[a-zA-Z0-9_]+$/.test(name) || !Object.prototype.hasOwnProperty.call(data, name)) {
      return false;
    }
    const value = data[name];
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
      return false;
    }
    values.push(`${name}=${String(value)}`);
  }

  const expected = createEsewaSignature(values.join(","), secret);
  return safeEqualText(expected, data.signature);
}

function safeEqualText(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function amountNumber(value) {
  const parsed = Number(String(value ?? "").replaceAll(",", "").trim());
  return Number.isFinite(parsed) ? parsed : NaN;
}

function publicPlan(plan) {
  return {
    id: plan.id,
    name: plan.name,
    price: plan.price,
    dailyMessages: plan.dailyMessages,
  };
}

export function installBillingAddon(app, dependencies) {
  const {
    getDatabasePool,
    ensureAuthTables,
    readSessionCookie,
    hashSessionToken,
  } = dependencies;

  let setupPromise;
  async function ensureBillingTables(pool) {
    if (!setupPromise) {
      setupPromise = (async () => {
        await ensureAuthTables(pool);
        await pool.query(`
          CREATE TABLE IF NOT EXISTS app_subscriptions (
            user_id UUID PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
            plan_id TEXT NOT NULL DEFAULT 'free',
            status TEXT NOT NULL DEFAULT 'active',
            started_at TIMESTAMPTZ,
            expires_at TIMESTAMPTZ,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT app_subscriptions_plan_check CHECK (plan_id IN ('free','premium','pro','ultimate'))
          );
          CREATE TABLE IF NOT EXISTS app_payments (
            id UUID PRIMARY KEY,
            user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
            transaction_uuid TEXT NOT NULL UNIQUE,
            plan_id TEXT NOT NULL,
            amount NUMERIC(12,2) NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            provider_ref TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            paid_at TIMESTAMPTZ
          );
          CREATE INDEX IF NOT EXISTS app_payments_user_created_idx ON app_payments(user_id, created_at DESC);
          CREATE TABLE IF NOT EXISTS app_daily_usage (
            subject_key TEXT NOT NULL,
            usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
            message_count INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY(subject_key, usage_date)
          );
        `);
      })().catch((error) => {
        setupPromise = null;
        throw error;
      });
    }
    await setupPromise;
  }

  async function getUser(request) {
    const token = readSessionCookie(request);
    if (!token) return null;
    const pool = getDatabasePool();
    if (!pool) return null;
    await ensureBillingTables(pool);
    const result = await pool.query(
      `SELECT u.id, u.email, u.name
       FROM app_sessions s JOIN app_users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
      [hashSessionToken(token)],
    );
    return result.rows[0] ?? null;
  }

  async function getPlanForUser(pool, userId) {
    const result = await pool.query(
      `SELECT plan_id, status, expires_at FROM app_subscriptions WHERE user_id = $1`,
      [userId],
    );
    const row = result.rows[0];
    if (!row || row.status !== "active" || (row.expires_at && new Date(row.expires_at) <= new Date())) {
      return NEPAL_AI_PLANS.free;
    }
    return NEPAL_AI_PLANS[row.plan_id] || NEPAL_AI_PLANS.free;
  }

  async function getChatProfile(request) {
    const pool = getDatabasePool();
    if (!pool) return { user: null, plan: NEPAL_AI_PLANS.free, used: 0, remaining: null, databaseReady: false };
    const user = await getUser(request);
    if (!user) return { user: null, plan: NEPAL_AI_PLANS.free, used: 0, remaining: null, databaseReady: true };
    const plan = await getPlanForUser(pool, user.id);
    const usage = await pool.query(
      `SELECT message_count FROM app_daily_usage WHERE subject_key = $1 AND usage_date = CURRENT_DATE`,
      [`user:${user.id}`],
    );
    const used = Number(usage.rows[0]?.message_count || 0);
    return { user, plan, used, remaining: plan.dailyMessages === null ? null : Math.max(0, plan.dailyMessages - used), databaseReady: true };
  }

  async function consumeChatMessage(request) {
    const pool = getDatabasePool();
    if (!pool) return { ok: true, tracked: false, plan: NEPAL_AI_PLANS.free, remaining: null };
    const user = await getUser(request);
    // Guest access remains compatible with the existing application. The existing
    // Express rate limiter still protects unauthenticated traffic.
    if (!user) return { ok: true, tracked: false, plan: NEPAL_AI_PLANS.free, remaining: null };
    const plan = await getPlanForUser(pool, user.id);

    // Free plan: ordinary conversations are unlimited. Advanced-task access
    // is checked by the chat endpoint before this usage function is called.
    if (plan.dailyMessages === null) {
      return { ok: true, tracked: false, plan, remaining: null, unlimited: true };
    }

    const result = await pool.query(
      `INSERT INTO app_daily_usage (subject_key, usage_date, message_count)
       VALUES ($1, CURRENT_DATE, 1)
       ON CONFLICT (subject_key, usage_date)
       DO UPDATE SET message_count = app_daily_usage.message_count + 1
       WHERE app_daily_usage.message_count < $2
       RETURNING message_count`,
      [`user:${user.id}`, plan.dailyMessages],
    );
    if (!result.rows[0]) {
      return { ok: false, tracked: true, plan, remaining: 0, limit: plan.dailyMessages };
    }
    const used = Number(result.rows[0].message_count);
    return { ok: true, tracked: true, plan, remaining: Math.max(0, plan.dailyMessages - used), limit: plan.dailyMessages };
  }

  async function requireUser(request, response) {
    const user = await getUser(request);
    if (!user) {
      response.status(401).json({ error: "Please sign in before managing a subscription." });
      return null;
    }
    return user;
  }

  app.get("/api/billing/plans", (_request, response) => {
    response.json({ plans: Object.values(NEPAL_AI_PLANS).map(publicPlan) });
  });

  app.get("/api/billing/me", async (request, response) => {
    try {
      const user = await requireUser(request, response);
      if (!user) return;
      const pool = getDatabasePool();
      await ensureBillingTables(pool);
      const plan = await getPlanForUser(pool, user.id);
      const usage = await pool.query(
        `SELECT message_count FROM app_daily_usage WHERE subject_key = $1 AND usage_date = CURRENT_DATE`,
        [`user:${user.id}`],
      );
      const payments = await pool.query(
        `SELECT transaction_uuid, plan_id, amount, status, created_at, paid_at
         FROM app_payments WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10`,
        [user.id],
      );
      const used = Number(usage.rows[0]?.message_count || 0);
      const subscription = await pool.query(
        `SELECT status, started_at, expires_at FROM app_subscriptions WHERE user_id = $1`,
        [user.id],
      );
      response.json({
        user,
        plan: publicPlan(plan),
        usedToday: used,
        remainingToday: plan.dailyMessages === null ? null : Math.max(0, plan.dailyMessages - used),
        subscription: subscription.rows[0] || { status: "active", started_at: null, expires_at: null },
        payments: payments.rows,
      });
    } catch (error) {
      console.error("BILLING PROFILE FAILED:", error);
      response.status(503).json({ error: "Billing is temporarily unavailable. Check the PostgreSQL connection." });
    }
  });

  app.post("/api/billing/esewa/initiate", express.json({ limit: "10kb" }), async (request, response) => {
    try {
      const user = await requireUser(request, response);
      if (!user) return;

      const plan = NEPAL_AI_PLANS[request.body?.planId];
      if (!plan || plan.id === "free") {
        return response.status(400).json({ error: "Choose a paid plan." });
      }

      const gateway = getEsewaConfig();
      if (!gateway.secret || !gateway.productCode) {
        return response.status(503).json({
          error: "eSewa credentials are not configured. Add ESEWA_PRODUCT_CODE and ESEWA_SECRET_KEY to the server environment.",
        });
      }

      // Local UAT can use the Vite origin because the user's browser returns
      // to localhost after checkout. Production always requires HTTPS.
      const configuredAppUrl = process.env.APP_URL?.trim()?.replace(/\/+$/, "") || "";
      let appUrl = "";
      try {
        const parsedAppUrl = new URL(configuredAppUrl);
        const isLocalHost = ["localhost", "127.0.0.1"].includes(parsedAppUrl.hostname);
        const isLocalUat = !gateway.live && parsedAppUrl.protocol === "http:" && isLocalHost;
        const isHttps = parsedAppUrl.protocol === "https:";
        if (
          (!isHttps && !isLocalUat) ||
          parsedAppUrl.username ||
          parsedAppUrl.password ||
          parsedAppUrl.search ||
          parsedAppUrl.hash
        ) {
          throw new Error("Invalid application URL");
        }
        appUrl = parsedAppUrl.origin;
      } catch {
        return response.status(503).json({
          error: gateway.live
            ? "Set APP_URL to your public HTTPS application URL."
            : "For local UAT set APP_URL=http://localhost:5173, or use your public HTTPS URL.",
        });
      }

      const pool = getDatabasePool();
      await ensureBillingTables(pool);

      // eSewa accepts only letters, numbers and hyphens in transaction_uuid.
      const transactionUuid = `NA-${randomUUID()}`;
      const totalAmount = Number(plan.price).toFixed(2);
      const amountInMinorUnits = Math.round(Number(totalAmount) * 100);
      if (!Number.isSafeInteger(amountInMinorUnits) || amountInMinorUnits < 1000) {
        return response.status(400).json({ error: "The selected plan amount is not valid for eSewa checkout." });
      }

      await pool.query(
        `INSERT INTO app_payments (id, user_id, transaction_uuid, plan_id, amount, status)
         VALUES ($1, $2, $3, $4, $5, 'pending')`,
        [randomUUID(), user.id, transactionUuid, plan.id, totalAmount],
      );

      const signedFieldNames = "total_amount,transaction_uuid,product_code";
      const signatureMessage =
        `total_amount=${totalAmount},transaction_uuid=${transactionUuid},product_code=${gateway.productCode}`;
      const signature = createEsewaSignature(signatureMessage, gateway.secret);

      const formFields = {
        amount: totalAmount,
        tax_amount: "0",
        total_amount: totalAmount,
        transaction_uuid: transactionUuid,
        product_code: gateway.productCode,
        product_service_charge: "0",
        product_delivery_charge: "0",
        success_url: `${appUrl}/api/billing/esewa/success`,
        failure_url: `${appUrl}/api/billing/esewa/failure?transaction_uuid=${encodeURIComponent(transactionUuid)}`,
        signed_field_names: signedFieldNames,
        signature,
        "properties[customer_name]": String(user.name || "NEPAL AI member").slice(0, 100),
      };

      response.json({ paymentUrl: gateway.paymentUrl, formFields });
    } catch (error) {
      console.error("ESEWA INITIATE FAILED:", error);
      response.status(503).json({ error: "Could not start eSewa payment. Please try again." });
    }
  });

  app.get("/api/billing/esewa/success", async (request, response) => {
    const billingRedirect = (result) => response.redirect(`/?billing=${encodeURIComponent(result)}`);

    try {
      const encodedData = typeof request.query.data === "string"
        ? request.query.data.trim().replaceAll(" ", "+")
        : "";
      if (!encodedData || encodedData.length > 10000) {
        return billingRedirect("invalid");
      }

      let callbackData;
      try {
        callbackData = JSON.parse(Buffer.from(encodedData, "base64").toString("utf8"));
      } catch {
        return billingRedirect("invalid");
      }

      const gateway = getEsewaConfig();
      if (!gateway.secret || !gateway.productCode) return billingRedirect("pending");
      if (!isValidEsewaResponseSignature(callbackData, gateway.secret)) {
        console.warn("ESEWA CALLBACK SIGNATURE INVALID");
        return billingRedirect("invalid");
      }

      const transactionUuid = typeof callbackData.transaction_uuid === "string"
        ? callbackData.transaction_uuid.trim()
        : "";
      if (
        !transactionUuid ||
        transactionUuid.length > 100 ||
        callbackData.product_code !== gateway.productCode ||
        callbackData.status !== "COMPLETE"
      ) {
        return billingRedirect("invalid");
      }

      const pool = getDatabasePool();
      await ensureBillingTables(pool);
      const paymentResult = await pool.query(
        `SELECT id, user_id, plan_id, amount, status, transaction_uuid
         FROM app_payments WHERE transaction_uuid = $1`,
        [transactionUuid],
      );
      const payment = paymentResult.rows[0];
      if (!payment) return billingRedirect("invalid");
      if (payment.status === "complete") return billingRedirect("success");
      if (payment.status !== "pending") return billingRedirect("failed");

      const expectedAmountMinor = Math.round(amountNumber(payment.amount) * 100);
      const callbackAmountMinor = Math.round(amountNumber(callbackData.total_amount) * 100);
      if (!Number.isSafeInteger(expectedAmountMinor) || callbackAmountMinor !== expectedAmountMinor) {
        return billingRedirect("invalid");
      }

      // Always cross-check the browser callback with eSewa's server-to-server status API.
      const statusUrl = new URL(gateway.statusUrl);
      statusUrl.searchParams.set("product_code", gateway.productCode);
      statusUrl.searchParams.set("total_amount", Number(payment.amount).toFixed(2));
      statusUrl.searchParams.set("transaction_uuid", transactionUuid);

      const statusResponse = await fetch(statusUrl, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });
      const verified = await statusResponse.json().catch(() => ({}));
      if (!statusResponse.ok) {
        console.error("ESEWA STATUS CHECK REJECTED:", verified);
        return billingRedirect("pending");
      }

      const verifiedAmountMinor = Math.round(amountNumber(verified.total_amount) * 100);
      if (
        verified.product_code !== gateway.productCode ||
        verified.transaction_uuid !== transactionUuid ||
        verified.status !== "COMPLETE" ||
        verifiedAmountMinor !== expectedAmountMinor
      ) {
        if (["NOT_FOUND", "CANCELED", "FULL_REFUND", "PARTIAL_REFUND"].includes(verified.status)) {
          await pool.query(
            `UPDATE app_payments SET status = 'failed' WHERE id = $1 AND status = 'pending'`,
            [payment.id],
          );
          return billingRedirect("cancelled");
        }
        return billingRedirect("pending");
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const lockedPaymentResult = await client.query(
          `SELECT status, transaction_uuid, plan_id, user_id, amount
           FROM app_payments WHERE id = $1 FOR UPDATE`,
          [payment.id],
        );
        const locked = lockedPaymentResult.rows[0];
        if (!locked) {
          await client.query("ROLLBACK");
          return billingRedirect("invalid");
        }
        if (locked.status === "complete") {
          await client.query("COMMIT");
          return billingRedirect("success");
        }
        if (
          locked.status !== "pending" ||
          locked.transaction_uuid !== transactionUuid ||
          Math.round(amountNumber(locked.amount) * 100) !== expectedAmountMinor
        ) {
          await client.query("ROLLBACK");
          return billingRedirect("invalid");
        }

        await client.query(
          `UPDATE app_payments SET status = 'complete', provider_ref = $1, paid_at = NOW()
           WHERE id = $2 AND status = 'pending'`,
          [String(verified.ref_id || callbackData.transaction_code || transactionUuid), payment.id],
        );
        await client.query(
          `INSERT INTO app_subscriptions (user_id, plan_id, status, started_at, expires_at, updated_at)
           VALUES ($1, $2, 'active', NOW(), NOW() + INTERVAL '30 days', NOW())
           ON CONFLICT (user_id) DO UPDATE SET
             plan_id = EXCLUDED.plan_id,
             status = 'active',
             started_at = NOW(),
             expires_at = GREATEST(COALESCE(app_subscriptions.expires_at, NOW()), NOW()) + INTERVAL '30 days',
             updated_at = NOW()`,
          [locked.user_id, locked.plan_id],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }

      return billingRedirect("success");
    } catch (error) {
      console.error("ESEWA CALLBACK FAILED:", error);
      return billingRedirect("pending");
    }
  });

  app.get("/api/billing/esewa/failure", async (request, response) => {
    try {
      const transactionUuid = typeof request.query.transaction_uuid === "string"
        ? request.query.transaction_uuid.trim()
        : "";
      if (transactionUuid && transactionUuid.length <= 100) {
        const pool = getDatabasePool();
        if (pool) {
          await ensureBillingTables(pool);
          await pool.query(
            `UPDATE app_payments SET status = 'failed'
             WHERE transaction_uuid = $1 AND status = 'pending'`,
            [transactionUuid],
          );
        }
      }
    } catch (error) {
      console.error("ESEWA FAILURE CALLBACK FAILED:", error);
    }
    return response.redirect("/?billing=cancelled");
  });

  return { getChatProfile, consumeChatMessage, ensureBillingTables };
}
