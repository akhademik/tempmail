import PostalMime from "postal-mime";

const cutoff = (env) => Date.now() - Number(env.TTL_MINUTES || 60) * 60000;

async function sign(text, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export default {
  // Nhận thư
  async email(message, env) {
    const m = await PostalMime.parse(message.raw);
    const html = (m.html || "").slice(0, 200000);
    const text = (m.text || html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).slice(0, 100000);
    await env.DB.prepare(
      "INSERT INTO mails (rcpt,sender,subject,body,html,created) VALUES (?,?,?,?,?,?)"
    ).bind(message.to.toLowerCase(), message.from, m.subject || "", text, html, Date.now()).run();
  },

  // API cho web
  async fetch(req, env) {
    if (!env.SECRET) return new Response("Chưa đặt SECRET", { status: 500 });
    const url = new URL(req.url);
    if (url.pathname === "/api/new" && req.method === "POST") {
      const id = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
      const email = `${id}@${env.DOMAIN.toLowerCase()}`;
      return Response.json({ email, token: await sign(email, env.SECRET) });
    }
    if (url.pathname === "/api/inbox") {
      const email = url.searchParams.get("email") || "";
      if (req.headers.get("x-token") !== await sign(email, env.SECRET))
        return new Response("Forbidden", { status: 403 });
      const { results } = await env.DB.prepare(
        "SELECT * FROM mails WHERE rcpt=? AND created>? ORDER BY created DESC LIMIT 20"
      ).bind(email, cutoff(env)).all();
      return Response.json(results);
    }
    return new Response("Not found", { status: 404 });
  },

  // Tự xoá thư hết hạn
  async scheduled(event, env) {
    await env.DB.prepare("DELETE FROM mails WHERE created<?").bind(cutoff(env)).run();
  },
};
