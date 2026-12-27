
import { useEffect, useState } from "react";
import "./addons.css";

const fallbackPlans = [
  { id: "free", name: "Free", price: 0, dailyMessages: null },
  { id: "premium", name: "Premium", price: 1000, dailyMessages: 100 },
  { id: "pro", name: "Pro", price: 2000, dailyMessages: 300 },
  { id: "ultimate", name: "Ultimate", price: 4000, dailyMessages: 1000 },
];

export default function SubscriptionCenter({
  open,
  onClose,
  onRequireLogin,
  language = "en",
}) {
  const [plans, setPlans] = useState(fallbackPlans);
  const [billing, setBilling] = useState(null);
  const [busyPlan, setBusyPlan] = useState("");
  const [error, setError] = useState("");

  const isNepali = language === "ne";

  async function loadBilling() {
    const [planResponse, meResponse] = await Promise.all([
      fetch("/api/billing/plans", { cache: "no-store" }),
      fetch("/api/billing/me", { credentials: "include", cache: "no-store" }),
    ]);

    if (planResponse.ok) {
      const result = await planResponse.json();

      if (Array.isArray(result.plans)) {
        setPlans(
          result.plans.map((plan) =>
            plan.id === "free"
              ? { ...plan, dailyMessages: null }
              : plan
          )
        );
      }
    }

    if (meResponse.ok) {
      setBilling(await meResponse.json());
      setError("");
    } else if (meResponse.status === 401) {
      setBilling(null);
      setError(
        isNepali
          ? "सदस्यता व्यवस्थापन गर्न पहिले लगइन गर्नुहोस्।"
          : "Sign in to manage your subscription."
      );
    }
  }

  useEffect(() => {
    if (open) {
      loadBilling().catch((err) => setError(err.message));
    }
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;

    const params = new URLSearchParams(window.location.search);
    const result = params.get("billing");

    if (result) {
      const messages = {
        success: isNepali
          ? "भुक्तानी सफल भयो। सदस्यता सक्रिय गरिएको छ।"
          : "Payment verified. Your subscription is active.",

        pending: isNepali
          ? "भुक्तानी पुष्टि हुन बाँकी छ।"
          : "Payment is still being verified. Refresh in a moment.",

        failed: isNepali
          ? "भुक्तानी सफल भएन।"
          : "Payment was not completed.",

        cancelled: isNepali
          ? "भुक्तानी रद्द गरियो।"
          : "Payment was cancelled.",

        invalid: isNepali
          ? "भुक्तानी विवरण प्रमाणित भएन।"
          : "Payment details could not be verified.",
      };

      setError(messages[result] || "");

      params.delete("billing");

      const query = params.toString();

      window.history.replaceState(
        {},
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`
      );

      loadBilling().catch(() => {});
    }
  }, [open, isNepali]);

  const currentPlan = billing?.plan?.id || "free";
  const used = billing?.usedToday || 0;
  const isFreePlan = currentPlan === "free";

  const limit = isFreePlan
    ? null
    : billing?.plan?.dailyMessages ?? 100;

  const usagePercent = limit
    ? Math.min(100, Math.round((used / limit) * 100))
    : 0;

  async function startPayment(planId) {
    setError("");
    setBusyPlan(planId);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 20000);

    try {
      let response;
      try {
        response = await fetch("/api/billing/khalti/initiate", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({ planId }),
          signal: controller.signal,
        });
      } catch (networkError) {
        if (networkError?.name === "AbortError") {
          throw new Error("The payment server did not respond within 20 seconds. Check that the NEPAL AI backend is running.");
        }
        throw new Error("Cannot reach the NEPAL AI payment server. Check the backend and Vite /api proxy.");
      }

      const responseText = await response.text();
      let result;
      try {
        result = responseText ? JSON.parse(responseText) : {};
      } catch {
        throw new Error(`The payment API returned a non-JSON response (HTTP ${response.status}). Restart the backend after replacing billing-addon.js.`);
      }

      if (!response.ok) {
        if (response.status === 429) {
          throw new Error(result.error || "Too many payment attempts. Please wait and try again.");
        }
        if (response.status === 404) {
          throw new Error("Khalti payment route not found. Replace server/addons/billing-addon.js and restart the backend.");
        }
        if (response.status === 401) {
          throw new Error("Your NEPAL AI session has expired. Sign in again before purchasing a plan.");
        }
        throw new Error(result.error || `Could not start Khalti payment (HTTP ${response.status}).`);
      }

      let paymentUrl;
      try { paymentUrl = new URL(result.paymentUrl); } catch { paymentUrl = null; }
      const allowedHosts = new Set(["test-pay.khalti.com", "pay.khalti.com"]);
      if (
        !paymentUrl || paymentUrl.protocol !== "https:" ||
        !allowedHosts.has(paymentUrl.hostname) || paymentUrl.username || paymentUrl.password ||
        !result.pidx || typeof result.pidx !== "string"
      ) {
        throw new Error("The server did not return a valid Khalti checkout URL.");
      }

      window.location.assign(paymentUrl.href);
    } catch (err) {
      console.error("KHALTI CHECKOUT START FAILED:", err);
      setError(err?.message || "Could not start Khalti payment. Please try again.");
      setBusyPlan("");
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  if (!open) return null;

  return (
    <div
      className="nai-modal-backdrop"
      role="presentation"
      onMouseDown={(event) =>
        event.target === event.currentTarget && onClose?.()
      }
    >
      <section
        className="nai-billing-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nai-billing-title"
      >
        <header className="nai-billing-header">
          <div>
            <span className="nai-eyebrow">NEPAL AI MEMBERSHIP</span>

            <h2 id="nai-billing-title">
              {isNepali ? "आफ्नो योजना छान्नुहोस्" : "Choose your plan"}
            </h2>

            <p>
              {isNepali
                ? "आफ्नो आवश्यकता अनुसार AI अनुभव बढाउनुहोस्।"
                : "Start free and upgrade when you need more advanced AI."}
            </p>
          </div>

          <button
            type="button"
            className="nai-close"
            onClick={onClose}
            aria-label="Close"
          >
            ×
          </button>
        </header>

        {billing && (
          <div className="nai-current-plan">
            <div>
              <span className="nai-muted">
                {isNepali ? "हालको योजना" : "CURRENT PLAN"}
              </span>

              <strong>{billing.plan.name}</strong>

              {isFreePlan ? (
                <span>
                  {isNepali
                    ? "आधारभूत कुराकानी असीमित"
                    : "Unlimited basic conversations"}
                </span>
              ) : (
                <span>
                  {used} / {limit}{" "}
                  {isNepali
                    ? "आजका सन्देश"
                    : "messages used today"}
                </span>
              )}
            </div>

            {!isFreePlan && (
              <div className="nai-usage-track">
                <span
                  style={{
                    width: `${usagePercent}%`,
                  }}
                />
              </div>
            )}

            <small>
              {billing.subscription?.expires_at
                ? `${isNepali ? "समाप्ति" : "Expires"}: ${new Date(
                    billing.subscription.expires_at
                  ).toLocaleDateString()}`
                : isNepali
                  ? "निःशुल्क योजना"
                  : "Free plan"}
            </small>
          </div>
        )}

        {error && (
          <div className="nai-billing-alert" role="status">
            {error}

            {/sign in|लगइन/i.test(error) && (
              <button
                type="button"
                className="nai-plan-button"
                onClick={onRequireLogin}
              >
                {isNepali ? "लगइन" : "Sign in"}
              </button>
            )}
          </div>
        )}

        <div className="nai-plan-grid">
          {plans.map((plan) => {
            const active = currentPlan === plan.id;
            const isFree = plan.id === "free";

            const features = isFree
              ? [
                  "Unlimited everyday AI conversations",
                  "Simple questions and explanations",
                  "Summaries and everyday assistance",
                  "Standard AI response style",
                  "Upgrade for advanced tasks",
                ]
              : [
                  "Advanced AI reasoning",
                  "Complex coding and problem solving",
                  "Detailed research and explanations",
                  "Long documents and professional tasks",
                  plan.id === "ultimate"
                    ? "Highest available usage tier"
                    : "Higher daily usage allowance",
                ];

            return (
              <article
                className={`nai-plan-card ${
                  plan.id === "premium" ? "is-featured" : ""
                } ${active ? "is-current" : ""}`}
                key={plan.id}
              >
                <div className="nai-plan-top">
                  <h3>{plan.name}</h3>

                  {active && (
                    <span className="nai-plan-tag">
                      {isNepali ? "हालको" : "CURRENT"}
                    </span>
                  )}
                </div>

                <div className="nai-plan-price">
                  Rs. {Number(plan.price).toLocaleString("en-IN")}
                  <small>
                    / {isNepali ? "महिना" : "month"}
                  </small>
                </div>

                <p className="nai-plan-limit">
                  {isFree
                    ? isNepali
                      ? "आधारभूत कुराकानी असीमित"
                      : "Unlimited basic chat"
                    : `${Number(plan.dailyMessages).toLocaleString()} ${
                        isNepali ? "सन्देश / दिन" : "messages per day"
                      }`}
                </p>

                <ul>
                  {features.map((feature, index) => (
                    <li key={index}>{feature}</li>
                  ))}
                </ul>

                {isFree ? (
                  <button
                    className="nai-plan-button secondary"
                    type="button"
                    disabled
                  >
                    {active
                      ? isNepali
                        ? "तपाईंको योजना"
                        : "Your plan"
                      : isNepali
                        ? "निःशुल्क"
                        : "Free"}
                  </button>
                ) : (
                  <button
                    className="nai-plan-button"
                    type="button"
                    disabled={active || Boolean(busyPlan)}
                    onClick={() => startPayment(plan.id)}
                  >
                    {busyPlan === plan.id
                      ? isNepali
                        ? "जडान हुँदैछ..."
                        : "Connecting..."
                      : active
                        ? isNepali
                          ? "सक्रिय"
                          : "Active"
                        : isNepali
                          ? "Khalti बाट अपग्रेड"
                          : "Continue with Khalti"}
                  </button>
                )}
              </article>
            );
          })}
        </div>

        <footer className="nai-billing-footer">
          <div className="nai-khalti-brand" aria-label="Khalti secure payment gateway">
            <span className="nai-khalti-wordmark" aria-label="Khalti">Khalti</span>
            <span className="nai-khalti-secure">SECURE PAYMENT</span>
          </div>
          <span>
            {isNepali
              ? "Khalti बाट भुक्तानी प्रमाणित भएपछि मात्र योजना सक्रिय हुन्छ।"
              : "Your plan activates only after Khalti verifies the payment. Monthly renewal is manual."}
          </span>
        </footer>
      </section>
    </div>
  );
}
