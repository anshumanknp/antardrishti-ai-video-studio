const DEFAULT_RECIPIENT = "anshumanknp@gmail.com";

export async function sendAutoRefillEmail({ subject, text, to = DEFAULT_RECIPIENT, env = process.env } = {}) {
  const apiKey = env.RESEND_API_KEY || "";
  const from = env.EMAIL_FROM || "";
  if (!apiKey || !from) {
    return { sent: false, reason: "Email is not configured. Set RESEND_API_KEY and EMAIL_FROM in .env." };
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + apiKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ from, to: [to], subject, text }),
    signal: AbortSignal.timeout(15000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(String(payload.message || payload.error || "Email provider request failed (HTTP " + response.status + ").").slice(0, 400));
  }
  return { sent: true, id: payload.id || null };
}
