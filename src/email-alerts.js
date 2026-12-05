// Sends operational alerts through Resend. Credentials stay in the local .env file.
export function createEmailAlerts() {
  const apiKey = process.env.RESEND_API_KEY || "";
  const from = process.env.EMAIL_FROM || "";
  const to = process.env.EMAIL_TO || "anshumanknp@gmail.com";

  async function send({ subject, text, force = false }) {
    if (!apiKey || !from) {
      return { sent: false, reason: "email_not_configured" };
    }
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ from, to: [to], subject, text })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload?.message || payload?.error || "Resend email failed (HTTP " + response.status + ").");
    }
    return { sent: true, id: payload.id || null };
  }

  return {
    configured: Boolean(apiKey && from),
    recipient: to,
    send
  };
}
