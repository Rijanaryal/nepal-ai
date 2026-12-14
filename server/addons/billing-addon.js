import express from "express";
import { randomUUID } from "node:crypto";

export const NEPAL_AI_PLANS = Object.freeze({
  free: { id: "free", name: "Free", price: 0, dailyMessages: null, style: "Clear, concise and friendly. Give the direct answer first, then only the essential explanation and one useful example when needed." },
  premium: { id: "premium", name: "Premium", price: 1000, dailyMessages: 100, style: "Give detailed, well-structured answers with clear reasoning, practical examples, useful steps and relevant caveats. Explain difficult ideas patiently." },
  pro: { id: "pro", name: "Pro", price: 2000, dailyMessages: 300, style: "Use advanced analysis. Break complex problems into steps, compare alternatives, explain trade-offs, validate assumptions and provide implementation-ready examples." },
  ultimate: { id: "ultimate", name: "Ultimate", price: 4000, dailyMessages: 1000, style: "Provide comprehensive, expert-level work appropriate to the task: rigorous analysis, edge cases, implementation details, alternatives, verification steps and a concise executive summary. Do not fabricate capabilities or facts." },
});

function getKhaltiConfig() {
  const live = process.env.KHALTI_ENV === "production";
  const secret = process.env.KHALTI_SECRET_KEY?.trim() || "";
  const baseUrl = live
    ? "https://khalti.com/api/v2"
    : "https://dev.khalti.com/api/v2";
  return { live, secret, baseUrl };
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

async function khaltiPost(path, secret, payload) {
  const response = await fetch(`${getKhaltiConfig().baseUrl}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Key ${secret}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => ({}));
  return { response, data };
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
            provider_pidx TEXT UNIQUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            paid_at TIMESTAMPTZ
          );
          ALTER TABLE app_payments ADD COLUMN IF NOT EXISTS provider_pidx TEXT;
          CREATE UNIQUE INDEX IF NOT EXISTS app_payments_provider_pidx_unique
            ON app_payments(provider_pidx) WHERE provider_pidx IS NOT NULL;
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

  app.post("/api/billing/khalti/initiate", express.json({ limit: "10kb" }), async (request, response) => {
    try {
      const user = await requireUser(request, response);
      if (!user) return;

      const plan = NEPAL_AI_PLANS[request.body?.planId];
      if (!plan || plan.id === "free") {
        return response.status(400).json({ error: "Choose a paid plan." });
      }

      const gateway = getKhaltiConfig();
      if (!gateway.secret) {
        return response.status(503).json({
          error: "Khalti is not configured. Add KHALTI_SECRET_KEY to the server environment.",
        });
      }

      const configuredAppUrl = process.env.APP_URL?.trim()?.replace(/\/+$/, "") || "";
      let appUrl = "";
      try {
        const parsed = new URL(configuredAppUrl);
        const isLocalHost = ["localhost", "127.0.0.1"].includes(parsed.hostname);
        const isLocalUat = !gateway.live && parsed.protocol === "http:" && isLocalHost;
        if (
          (parsed.protocol !== "https:" && !isLocalUat) ||
          parsed.username || parsed.password || parsed.search || parsed.hash
        ) throw new Error("Invalid APP_URL");
        appUrl = parsed.origin;
      } catch {
        return response.status(503).json({
          error: gateway.live
            ? "Set APP_URL to your public HTTPS NEPAL AI URL."
            : "Set APP_URL to http://localhost:5173 for local testing, or your public HTTPS URL.",
        });
      }

      const pool = getDatabasePool();
      await ensureBillingTables(pool);

      // Khalti requires a unique merchant order ID and amount in paisa.
      const purchaseOrderId = `NA-${randomUUID()}`;
      const amountPaisa = Math.round(Number(plan.price) * 100);
      if (!Number.isSafeInteger(amountPaisa) || amountPaisa < 1000) {
        return response.status(400).json({ error: "The selected plan amount is invalid for Khalti." });
      }

      const paymentId = randomUUID();
      await pool.query(
        `INSERT INTO app_payments
          (id, user_id, transaction_uuid, plan_id, amount, status)
         VALUES ($1, $2, $3, $4, $5, 'pending')`,
        [paymentId, user.id, purchaseOrderId, plan.id, Number(plan.price).toFixed(2)],
      );

      const khaltiResult = await khaltiPost("/epayment/initiate/", gateway.secret, {
        return_url: `${appUrl}/api/billing/khalti/return`,
        website_url: `${appUrl}/`,
        amount: amountPaisa,
        purchase_order_id: purchaseOrderId,
        purchase_order_name: `NEPAL AI ${plan.name} subscription`,
        customer_info: {
          name: String(user.name || "NEPAL AI member").slice(0, 100),
          email: String(user.email || "").slice(0, 254),
        },
      });

      const { response: gatewayResponse, data } = khaltiResult;
      const paymentUrl = typeof data.payment_url === "string" ? new URL(data.payment_url) : null;
      const allowedHosts = gateway.live
        ? new Set(["pay.khalti.com"])
        : new Set(["test-pay.khalti.com", "pay.khalti.com"]);

      if (
        !gatewayResponse.ok ||
        typeof data.pidx !== "string" ||
        !data.pidx ||
        !paymentUrl ||
        paymentUrl.protocol !== "https:" ||
        !allowedHosts.has(paymentUrl.hostname)
      ) {
        console.error("KHALTI INITIATE REJECTED:", {
          status: gatewayResponse.status,
          detail: data.detail || data.error_key || "Invalid gateway response",
        });
        await pool.query(
          `UPDATE app_payments SET status = 'failed'
           WHERE id = $1 AND status = 'pending'`,
          [paymentId],
        );
        return response.status(502).json({
          error: data.detail || "Khalti could not create the payment. Check your Khalti merchant key and environment.",
        });
      }

      await pool.query(
        `UPDATE app_payments SET provider_pidx = $1
         WHERE id = $2 AND status = 'pending'`,
        [data.pidx, paymentId],
      );

      return response.json({
        paymentUrl: paymentUrl.href,
        pidx: data.pidx,
        expiresAt: data.expires_at || null,
      });
    } catch (error) {
      console.error("KHALTI INITIATE FAILED:", error);
      return response.status(503).json({ error: "Could not start Khalti payment. Please try again." });
    }
  });

  app.get("/api/billing/khalti/return", async (request, response) => {
    const billingRedirect = (result) =>
      response.redirect(`/?billing=${encodeURIComponent(result)}`);

    try {
      const pidx = typeof request.query.pidx === "string" ? request.query.pidx.trim() : "";
      if (!pidx || pidx.length > 200) return billingRedirect("invalid");

      const gateway = getKhaltiConfig();
      if (!gateway.secret) return billingRedirect("pending");

      const pool = getDatabasePool();
      if (!pool) return billingRedirect("pending");
      await ensureBillingTables(pool);

      // Never trust callback status/amount. Match pidx to our own pending order first.
      const paymentResult = await pool.query(
        `SELECT id, user_id, plan_id, amount, status, transaction_uuid, provider_pidx
         FROM app_payments WHERE provider_pidx = $1`,
        [pidx],
      );
      const payment = paymentResult.rows[0];
      if (!payment) return billingRedirect("invalid");
      if (payment.status === "complete") return billingRedirect("success");
      if (payment.status !== "pending" || payment.provider_pidx !== pidx) {
        return billingRedirect("failed");
      }

      const { response: lookupResponse, data: verified } = await khaltiPost(
        "/epayment/lookup/",
        gateway.secret,
        { pidx },
      );

      if (!lookupResponse.ok) {
        console.error("KHALTI LOOKUP REJECTED:", {
          status: lookupResponse.status,
          detail: verified.detail || verified.error_key || "Lookup failed",
        });
        return billingRedirect("pending");
      }

      const expectedAmountPaisa = Math.round(amountNumber(payment.amount) * 100);
      const verifiedAmountPaisa = Math.round(amountNumber(verified.total_amount));
      if (
        verified.pidx !== pidx ||
        verified.status !== "Completed" ||
        verifiedAmountPaisa !== expectedAmountPaisa ||
        verified.refunded === true
      ) {
        if (["User canceled", "Expired", "Refunded", "Partially Refunded", "Initiated"].includes(verified.status)) {
          await pool.query(
            `UPDATE app_payments SET status = 'failed'
             WHERE id = $1 AND status = 'pending'`,
            [payment.id],
          );
          return billingRedirect("cancelled");
        }
        return billingRedirect("pending");
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const lockedResult = await client.query(
          `SELECT id, user_id, plan_id, amount, status, transaction_uuid, provider_pidx
           FROM app_payments WHERE id = $1 FOR UPDATE`,
          [payment.id],
        );
        const locked = lockedResult.rows[0];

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
          locked.provider_pidx !== pidx ||
          Math.round(amountNumber(locked.amount) * 100) !== expectedAmountPaisa
        ) {
          await client.query("ROLLBACK");
          return billingRedirect("invalid");
        }

        await client.query(
          `UPDATE app_payments
           SET status = 'complete', provider_ref = $1, paid_at = NOW()
           WHERE id = $2 AND status = 'pending'`,
          [String(verified.transaction_id || pidx), locked.id],
        );

        await client.query(
          `INSERT INTO app_subscriptions
            (user_id, plan_id, status, started_at, expires_at, updated_at)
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
      console.error("KHALTI RETURN/VERIFICATION FAILED:", error);
      return billingRedirect("pending");
    }
  });

  return { getChatProfile, consumeChatMessage, ensureBillingTables };
}
