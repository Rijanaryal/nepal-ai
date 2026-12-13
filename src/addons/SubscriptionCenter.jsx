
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
      fetch("/api/billing/plans"),
      fetch("/api/billing/me", { credentials: "include" }),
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
        response = await fetch("/api/billing/esewa/initiate", {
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
          throw new Error(
            "The payment server did not respond within 20 seconds. Check that both NEPAL AI servers are running and that vite.config.js proxies /api to http://127.0.0.1:3001."
          );
        }
        throw new Error(
          "Cannot reach the NEPAL AI payment server. Start it with npm run dev and check the Vite /api proxy."
        );
      }

      const responseText = await response.text();
      let result;
      try {
        result = responseText ? JSON.parse(responseText) : {};
      } catch {
        throw new Error(
          `The payment API returned a non-JSON response (HTTP ${response.status}). Check the Vite /api proxy and confirm that server/addons/billing-addon.js was replaced with the eSewa version.`
        );
      }

      if (!response.ok) {
        if (response.status === 404) {
          throw new Error(
            "eSewa payment route not found (404). Replace server/addons/billing-addon.js with the eSewa version and restart the backend."
          );
        }
        if (response.status === 401) {
          throw new Error("Please sign in to NEPAL AI before purchasing a plan.");
        }
        throw new Error(result.error || `Could not start eSewa payment (HTTP ${response.status}).`);
      }

      const paymentUrl = new URL(result.paymentUrl);
      const allowedEsewaHosts = new Set([
        "rc-epay.esewa.com.np",
        "epay.esewa.com.np",
      ]);

      if (
        paymentUrl.protocol !== "https:" ||
        !allowedEsewaHosts.has(paymentUrl.hostname) ||
        paymentUrl.pathname !== "/api/epay/main/v2/form" ||
        !result.formFields || typeof result.formFields !== "object"
      ) {
        throw new Error("The server response did not contain a valid eSewa checkout form. Check the eSewa backend configuration.");
      }

      // eSewa ePay v2 expects a POST form, not a normal redirect or JSON request.
      const form = document.createElement("form");
      form.method = "POST";
      form.action = paymentUrl.href;
      form.style.display = "none";

      for (const [name, value] of Object.entries(result.formFields)) {
        if (typeof value !== "string" && typeof value !== "number") continue;
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = String(value);
        form.appendChild(input);
      }

      document.body.appendChild(form);
      form.submit();
    } catch (err) {
      console.error("ESEWA CHECKOUT START FAILED:", err);
      setError(err?.message || "Could not start eSewa payment. Please try again.");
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
                          ? "eSewa बाट अपग्रेड"
                          : "Continue with eSewa"}
                  </button>
                )}
              </article>
            );
          })}
        </div>

        <footer className="nai-billing-footer">
          <div className="nai-esewa-brand" aria-label="eSewa secure payment gateway">
            <svg
              className="nai-esewa-logo"
              viewBox="0 0 148 42"
              role="img"
              aria-label="eSewa"
              xmlns="http://www.w3.org/2000/svg"
            >
              <title>eSewa</title>
              <rect x="0.5" y="0.5" width="147" height="41" rx="7" fill="#ffffff" />
              <circle cx="21" cy="21" r="15.5" fill="#3cc850" />
              <text
                x="12.3"
                y="29.2"
                fill="#ffffff"
                fontFamily="Arial, Helvetica, sans-serif"
                fontSize="25"
                fontStyle="italic"
                fontWeight="700"
              >
                e
              </text>
              <text
                x="43"
                y="29.5"
                fill="#111111"
                fontFamily="Georgia, 'Times New Roman', serif"
                fontSize="25"
                fontWeight="600"
              >
                Sewa
              </text>
              <text
                x="112"
                y="13"
                fill="#111111"
                fontFamily="Arial, Helvetica, sans-serif"
                fontSize="6"
              >
                TM
              </text>
            </svg>
            <span className="nai-esewa-secure">SECURE PAYMENT</span>
          </div>
          <span>
            {isNepali
              ? "eSewa बाट भुक्तानी प्रमाणित भएपछि मात्र योजना सक्रिय हुन्छ।"
              : "Your plan activates only after eSewa payment is verified by our server. Monthly renewal is manual."}
          </span>
        </footer>
      </section>
    </div>
  );
}
