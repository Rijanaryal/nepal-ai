import express from "express";
import rateLimit from "express-rate-limit";
import { randomUUID } from "node:crypto";

export const NEPAL_AI_PLANS = Object.freeze({
  free: { id: "free", name: "Free", price: 0, dailyMessages: null, style: "Clear, concise and friendly. Give the direct answer first, then only the essential explanation and one useful example when needed." },
  premium: { id: "premium", name: "Premium", price: 1000, dailyMessages: 100, style: "Give detailed, well-structured answers with clear reasoning, practical examples, useful steps and relevant caveats. Explain difficult ideas patiently." },
  pro: { id: "pro", name: "Pro", price: 2000, dailyMessages: 300, style: "Use advanced analysis. Break complex problems into steps, compare alternatives, explain trade-offs, validate assumptions and provide implementation-ready examples." },
  ultimate: { id: "ultimate", name: "Ultimate", price: 4000, dailyMessages: 1000, style: "Provide comprehensive, expert-level work appropriate to the task: rigorous analysis, edge cases, implementation details, alternatives, verification steps and a concise executive summary. Do not fabricate capabilities or facts." },
});

function getKhaltiConfig() {
  const configuredEnvironment = String(process.env.KHALTI_ENV || "").trim().toLowerCase();
  const environment = configuredEnvironment || (process.env.NODE_ENV === "production" ? "production" : "sandbox");
  if (!["sandbox", "production"].includes(environment)) {
    throw new Error("KHALTI_ENV must be exactly 'sandbox' or 'production'.");
  }
  const live = environment === "production";
  const secret = String(process.env.KHALTI_SECRET_KEY || "").trim();
  if (!secret) throw new Error("KHALTI_SECRET_KEY is not configured.");
  return {
    live,
    environment,
    secret,
    baseUrl: live ? "https://khalti.com/api/v2" : "https://dev.khalti.com/api/v2",
  };
}

function toPaisa(amountInRupees) {
  const amount = Number(amountInRupees);
  if (!Number.isFinite(amount) || amount <= 0) return NaN;
  return Math.round((amount + Number.EPSILON) * 100);
}

function publicPlan(plan) {
  return { id: plan.id, name: plan.name, price: plan.price, dailyMessages: plan.dailyMessages };
}

async function khaltiPost(config, path, payload) {
  const response = await fetch(`${config.baseUrl}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Key ${config.secret}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; }
  catch { data = { detail: "Khalti returned a non-JSON response." }; }
  return { response, data };
}

function isValidKhaltiPaymentUrl(value, live) {
  try {
    const url = new URL(value);
    const allowedHosts = live ? new Set(["pay.khalti.com"]) : new Set(["test-pay.khalti.com"]);
    return url.protocol === "https:" && allowedHosts.has(url.hostname) && !url.username && !url.password
      ? url
      : null;
  } catch { return null; }
}

function getAppUrl(live) {
  const raw = String(process.env.APP_URL || "").trim().replace(/\/+$/, "");
  const url = new URL(raw);
  const isLocal = ["localhost", "127.0.0.1"].includes(url.hostname);
  const localSandbox = !live && url.protocol === "http:" && isLocal;
  if ((url.protocol !== "https:" && !localSandbox) || url.username || url.password || url.search || url.hash) {
    throw new Error("APP_URL must be a public HTTPS URL (or localhost HTTP for sandbox development).");
  }
  return url.origin;
}

export function installBillingAddon(app, dependencies) {
  const { getDatabasePool, ensureAuthTables, readSessionCookie, hashSessionToken } = dependencies;
  let setupPromise;

  async function ensureBillingTables(pool) {
    if (!pool) throw new Error("PostgreSQL is not configured.");
    if (!setupPromise) {
      setupPromise = (async () => {
        await ensureAuthTables(pool);
        await pool.query(`
          CREATE TABLE IF NOT EXISTS app_subscriptions (
            user_id UUID PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
            plan_id TEXT NOT NULL DEFAULT 'free' CHECK (plan_id IN ('free','premium','pro','ultimate')),
            status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','cancelled')),
            started_at TIMESTAMPTZ,
            expires_at TIMESTAMPTZ,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE TABLE IF NOT EXISTS app_payments (
            id UUID PRIMARY KEY,
            user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
            transaction_uuid TEXT NOT NULL UNIQUE,
            plan_id TEXT NOT NULL CHECK (plan_id IN ('premium','pro','ultimate')),
            amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
            status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','complete','failed','expired')),
            provider_ref TEXT,
            provider_pidx TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            paid_at TIMESTAMPTZ
          );
          ALTER TABLE app_payments ADD COLUMN IF NOT EXISTS provider_pidx TEXT;
          CREATE UNIQUE INDEX IF NOT EXISTS app_payments_provider_pidx_unique
            ON app_payments(provider_pidx) WHERE provider_pidx IS NOT NULL;
          CREATE INDEX IF NOT EXISTS app_payments_user_created_idx ON app_payments(user_id, created_at DESC);
          CREATE INDEX IF NOT EXISTS app_payments_pending_created_idx ON app_payments(created_at) WHERE status = 'pending';
          CREATE TABLE IF NOT EXISTS app_daily_usage (
            subject_key TEXT NOT NULL,
            usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
            message_count INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
            PRIMARY KEY(subject_key, usage_date)
          );
        `);
      })().catch((error) => { setupPromise = null; throw error; });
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
      `SELECT u.id, u.email, u.name FROM app_sessions s
       JOIN app_users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
      [hashSessionToken(token)],
    );
    return result.rows[0] ?? null;
  }

  async function getPlanForUser(pool, userId) {
    const result = await pool.query(
      `SELECT plan_id, status, expires_at FROM app_subscriptions WHERE user_id = $1`, [userId],
    );
    const row = result.rows[0];
    if (!row || row.status !== "active" || !NEPAL_AI_PLANS[row.plan_id] ||
        (row.expires_at && new Date(row.expires_at) <= new Date())) return NEPAL_AI_PLANS.free;
    return NEPAL_AI_PLANS[row.plan_id];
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
    if (!user) return { ok: true, tracked: false, plan: NEPAL_AI_PLANS.free, remaining: null };
    const plan = await getPlanForUser(pool, user.id);
    if (plan.dailyMessages === null) return { ok: true, tracked: false, plan, remaining: null, unlimited: true };
    const result = await pool.query(
      `INSERT INTO app_daily_usage (subject_key, usage_date, message_count)
       VALUES ($1, CURRENT_DATE, 1)
       ON CONFLICT (subject_key, usage_date)
       DO UPDATE SET message_count = app_daily_usage.message_count + 1
       WHERE app_daily_usage.message_count < $2
       RETURNING message_count`,
      [`user:${user.id}`, plan.dailyMessages],
    );
    if (!result.rows[0]) return { ok: false, tracked: true, plan, remaining: 0, limit: plan.dailyMessages };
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
    response.set("Cache-Control", "public, max-age=300");
    response.json({ plans: Object.values(NEPAL_AI_PLANS).map(publicPlan) });
  });

  app.get("/api/billing/me", async (request, response) => {
    try {
      const user = await requireUser(request, response);
      if (!user) return;
      const pool = getDatabasePool();
      await ensureBillingTables(pool);
      const plan = await getPlanForUser(pool, user.id);
      const [usage, paymentRows, subscription] = await Promise.all([
        pool.query(`SELECT message_count FROM app_daily_usage WHERE subject_key = $1 AND usage_date = CURRENT_DATE`, [`user:${user.id}`]),
        pool.query(`SELECT transaction_uuid, plan_id, amount, status, created_at, paid_at FROM app_payments WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10`, [user.id]),
        pool.query(`SELECT status, started_at, expires_at FROM app_subscriptions WHERE user_id = $1`, [user.id]),
      ]);
      const used = Number(usage.rows[0]?.message_count || 0);
      response.set("Cache-Control", "no-store");
      return response.json({
        user, plan: publicPlan(plan), usedToday: used,
        remainingToday: plan.dailyMessages === null ? null : Math.max(0, plan.dailyMessages - used),
        subscription: subscription.rows[0] || { status: "active", started_at: null, expires_at: null },
        payments: paymentRows.rows,
      });
    } catch (error) {
      console.error("BILLING PROFILE FAILED:", error?.message || error);
      return response.status(503).json({ error: "Billing is temporarily unavailable. Check the PostgreSQL connection." });
    }
  });

  const initiateLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 5, standardHeaders: "draft-8", legacyHeaders: false,
    message: { error: "Too many payment attempts. Please wait a few minutes and try again." } });
  const callbackLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });

  app.post("/api/billing/khalti/initiate", initiateLimiter, express.json({ limit: "10kb" }), async (request, response) => {
    let pool;
    let paymentId;
    try {
      const user = await requireUser(request, response);
      if (!user) return;
      const plan = NEPAL_AI_PLANS[request.body?.planId];
      if (!plan || plan.id === "free") return response.status(400).json({ error: "Choose a valid paid plan." });

      let gateway;
      let appUrl;
      try {
        gateway = getKhaltiConfig();
        appUrl = getAppUrl(gateway.live);
      } catch (configError) {
        console.error("KHALTI CONFIGURATION INVALID:", configError.message);
        return response.status(503).json({ error: "Khalti is not configured correctly. Check KHALTI_ENV, KHALTI_SECRET_KEY and APP_URL." });
      }

      pool = getDatabasePool();
      await ensureBillingTables(pool);
      // Expire abandoned local orders; never treat them as paid.
      await pool.query(`UPDATE app_payments SET status = 'expired' WHERE status = 'pending' AND created_at < NOW() - INTERVAL '2 hours'`);

      const purchaseOrderId = `NA-${randomUUID()}`;
      const amountPaisa = toPaisa(plan.price);
      if (!Number.isSafeInteger(amountPaisa) || amountPaisa < 1000) {
        return response.status(400).json({ error: "The selected plan amount is invalid." });
      }
      paymentId = randomUUID();
      await pool.query(
        `INSERT INTO app_payments (id, user_id, transaction_uuid, plan_id, amount, status)
         VALUES ($1, $2, $3, $4, $5, 'pending')`,
        [paymentId, user.id, purchaseOrderId, plan.id, plan.price.toFixed(2)],
      );

      let gatewayResult;
      try {
        gatewayResult = await khaltiPost(gateway, "/epayment/initiate/", {
          return_url: `${appUrl}/api/billing/khalti/return`,
          website_url: `${appUrl}/`,
          amount: amountPaisa,
          purchase_order_id: purchaseOrderId,
          purchase_order_name: `NEPAL AI ${plan.name} subscription`,
          customer_info: { name: String(user.name || "NEPAL AI member").slice(0, 100), email: String(user.email || "").slice(0, 254) },
        });
      } catch (networkError) {
        await pool.query(`UPDATE app_payments SET status = 'failed' WHERE id = $1 AND status = 'pending'`, [paymentId]);
        console.error("KHALTI INITIATE NETWORK FAILURE:", networkError?.name || "network_error");
        return response.status(502).json({ error: "Could not reach Khalti. Please try again." });
      }

      const { response: gatewayResponse, data } = gatewayResult;
      const paymentUrl = isValidKhaltiPaymentUrl(data.payment_url, gateway.live);
      if (!gatewayResponse.ok || typeof data.pidx !== "string" || !data.pidx.trim() || !paymentUrl) {
        await pool.query(`UPDATE app_payments SET status = 'failed' WHERE id = $1 AND status = 'pending'`, [paymentId]);
        console.error("KHALTI INITIATE REJECTED:", {
          environment: gateway.environment,
          status: gatewayResponse.status,
          detail: String(data.detail || data.error_key || "Invalid gateway response").slice(0, 180),
        });
        const message = gatewayResponse.status === 401
          ? "Khalti rejected the secret key. Confirm that the Live Secret Key belongs to this same sandbox/production environment."
          : "Khalti could not create the payment. Please try again.";
        return response.status(502).json({ error: message });
      }

      const saved = await pool.query(
        `UPDATE app_payments SET provider_pidx = $1 WHERE id = $2 AND status = 'pending' RETURNING id`,
        [data.pidx, paymentId],
      );
      if (!saved.rowCount) throw new Error("Could not persist Khalti payment reference.");
      return response.json({ paymentUrl: paymentUrl.href, pidx: data.pidx, expiresAt: data.expires_at || null });
    } catch (error) {
      if (pool && paymentId) {
        try { await pool.query(`UPDATE app_payments SET status = 'failed' WHERE id = $1 AND status = 'pending'`, [paymentId]); } catch {}
      }
      console.error("KHALTI INITIATE FAILED:", error?.message || error);
      return response.status(503).json({ error: "Could not start Khalti payment. Please try again." });
    }
  });

  app.get("/api/billing/khalti/return", callbackLimiter, async (request, response) => {
    const billingRedirect = (result) => response.redirect(303, `/?billing=${encodeURIComponent(result)}`);
    let client;
    try {
      const pidx = typeof request.query.pidx === "string" ? request.query.pidx.trim() : "";
      if (!pidx || pidx.length > 200) return billingRedirect("invalid");
      const gateway = getKhaltiConfig();
      const pool = getDatabasePool();
      if (!pool) return billingRedirect("pending");
      await ensureBillingTables(pool);

      const paymentResult = await pool.query(
        `SELECT id, user_id, plan_id, amount, status, provider_pidx
         FROM app_payments WHERE provider_pidx = $1 LIMIT 1`, [pidx],
      );
      const payment = paymentResult.rows[0];
      if (!payment) return billingRedirect("invalid");
      if (payment.status === "complete") return billingRedirect("success");
      if (payment.status !== "pending" || payment.provider_pidx !== pidx) return billingRedirect("failed");
      if (!NEPAL_AI_PLANS[payment.plan_id] || payment.plan_id === "free") return billingRedirect("invalid");

      const { response: lookupResponse, data: verified } = await khaltiPost(gateway, "/epayment/lookup/", { pidx });
      if (!lookupResponse.ok) {
        console.error("KHALTI LOOKUP REJECTED:", { status: lookupResponse.status, detail: String(verified.detail || "Lookup failed").slice(0, 180) });
        return billingRedirect("pending");
      }

      const expectedAmountPaisa = toPaisa(payment.amount);
      const verifiedAmountPaisa = Number(verified.total_amount);
      const validCompletedPayment = verified.pidx === pidx && verified.status === "Completed" &&
        Number.isSafeInteger(verifiedAmountPaisa) && verifiedAmountPaisa === expectedAmountPaisa &&
        verified.refunded === false && typeof verified.transaction_id === "string" && verified.transaction_id.length > 0;
      if (!validCompletedPayment) {
        if (["User canceled", "Expired", "Refunded", "Partially Refunded", "Partially refunded", "Failed"].includes(verified.status)) {
          await pool.query(`UPDATE app_payments SET status = CASE WHEN status = 'pending' THEN 'failed' ELSE status END WHERE id = $1`, [payment.id]);
          return billingRedirect("cancelled");
        }
        return billingRedirect("pending");
      }

      client = await pool.connect();
      await client.query("BEGIN");
      const lockedResult = await client.query(
        `SELECT id, user_id, plan_id, amount, status, provider_pidx
         FROM app_payments WHERE id = $1 FOR UPDATE`, [payment.id],
      );
      const locked = lockedResult.rows[0];
      if (!locked) { await client.query("ROLLBACK"); return billingRedirect("invalid"); }
      if (locked.status === "complete") { await client.query("COMMIT"); return billingRedirect("success"); }
      if (locked.status !== "pending" || locked.provider_pidx !== pidx ||
          toPaisa(locked.amount) !== expectedAmountPaisa || locked.plan_id !== payment.plan_id) {
        await client.query("ROLLBACK");
        return billingRedirect("invalid");
      }

      const completed = await client.query(
        `UPDATE app_payments SET status = 'complete', provider_ref = $1, paid_at = NOW()
         WHERE id = $2 AND status = 'pending' RETURNING id`,
        [verified.transaction_id, locked.id],
      );
      if (completed.rowCount !== 1) throw new Error("Payment could not be marked complete.");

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
      return billingRedirect("success");
    } catch (error) {
      if (client) { try { await client.query("ROLLBACK"); } catch {} }
      console.error("KHALTI RETURN/VERIFICATION FAILED:", error?.message || error);
      return billingRedirect("pending");
    } finally {
      client?.release();
    }
  });

  return { getChatProfile, consumeChatMessage, ensureBillingTables };
}
