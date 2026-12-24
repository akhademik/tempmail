import PostalMime from "postal-mime";

const cutoff = (env) => Date.now() - Number(env.TTL_MINUTES || 60) * 60000;

const SEC_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "cache-control": "no-store",
};

function json(data, status = 200, extra = {}) {
  return Response.json(data, {
    status,
    headers: { ...SEC_HEADERS, ...extra },
  });
}

function textResp(body, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: { ...SEC_HEADERS, ...extra },
  });
}

async function sign(text, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(text));
  return [...new Uint8Array(sig)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function checkLimit(limiter, key) {
  if (!limiter) return true;
  const { success } = await limiter.limit({ key });
  return success;
}

export default {
  // Nhận thư
  async email(message, env) {
    if (message.rawSize && message.rawSize > 2_000_000) return;

    const m = await PostalMime.parse(message.raw);
    const html = (m.html || "").slice(0, 200000);
    const text = (
      m.text ||
      html
        .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    ).slice(0, 100000);

    const rcpt = message.to.toLowerCase();
    await env.DB.prepare(
      "INSERT INTO mails (rcpt,sender,subject,body,html,created) VALUES (?,?,?,?,?,?)"
    )
      .bind(rcpt, message.from, m.subject || "", text, html, Date.now())
      .run();

    // Giới hạn tối đa 30 thư mới nhất mỗi hộp thư để chống spam làm đầy D1
    await env.DB.prepare(
      "DELETE FROM mails WHERE rcpt=? AND id NOT IN (SELECT id FROM mails WHERE rcpt=? ORDER BY created DESC LIMIT 30)"
    )
      .bind(rcpt, rcpt)
      .run();
  },

  // API cho web
  async fetch(req, env) {
    if (!env.SECRET) return textResp("Chưa đặt SECRET", 500);
    const url = new URL(req.url);
    const domain = env.DOMAIN.toLowerCase();
    const ip = req.headers.get("cf-connecting-ip") || "local";

    if (url.pathname === "/api/config" && req.method === "GET") {
      return json({
        domain,
        ttlMinutes: Number(env.TTL_MINUTES || 60),
      });
    }

    if (url.pathname === "/api/new" && req.method === "POST") {
      if (!(await checkLimit(env.NEW_LIMITER, `new:${ip}`))) {
        return json(
          { error: "Quá nhiều yêu cầu, vui lòng chờ vài giây rồi thử lại." },
          429,
          { "retry-after": "60" }
        );
      }

      let body = {};
      try {
        body = await req.json();
      } catch {}

      let local =
        typeof body?.local === "string" ? body.local.trim().toLowerCase() : "";
      if (local.includes("@")) {
        const [userPart, hostPart, ...rest] = local.split("@");
        if (rest.length > 0 || (hostPart && hostPart !== domain)) {
          return json({ error: `Chỉ hỗ trợ tên miền @${domain}` }, 400);
        }
        local = userPart;
      }

      if (local) {
        const valid =
          /^[a-z0-9._+-]{1,64}$/.test(local) &&
          !local.startsWith(".") &&
          !local.endsWith(".") &&
          !local.includes("..");
        if (!valid) {
          return json(
            {
              error:
                "Tên email chỉ gồm a-z, 0-9 và . _ + - (không bắt đầu/kết thúc bằng dấu chấm)",
            },
            400
          );
        }
      } else {
        local = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
      }

      const email = `${local}@${domain}`;
      return json({ email, token: await sign(email, env.SECRET) });
    }

    if (url.pathname === "/api/inbox" && (req.method === "GET" || req.method === "DELETE")) {
      if (!(await checkLimit(env.INBOX_LIMITER, `inbox:${ip}`))) {
        return json(
          { error: "Tần suất kiểm tra quá nhanh, tạm chờ ít giây." },
          429,
          { "retry-after": "60" }
        );
      }

      const email = (url.searchParams.get("email") || "").toLowerCase();
      if (req.headers.get("x-token") !== (await sign(email, env.SECRET))) {
        return textResp("Forbidden", 403);
      }

      if (req.method === "DELETE") {
        let body = {};
        try {
          body = await req.json();
        } catch {}
        const rawIds = Array.isArray(body?.ids) ? body.ids : [];
        const ids = [
          ...new Set(
            rawIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
          ),
        ].slice(0, 50);

        if (!ids.length) {
          return json({ error: "Chưa chọn thư cần xoá." }, 400);
        }

        const placeholders = ids.map(() => "?").join(",");
        const { meta } = await env.DB.prepare(
          `DELETE FROM mails WHERE rcpt=? AND id IN (${placeholders})`
        )
          .bind(email, ...ids)
          .run();
        return json({ deleted: meta?.changes ?? 0 });
      }

      const { results } = await env.DB.prepare(
        "SELECT * FROM mails WHERE rcpt=? AND created>? ORDER BY created DESC LIMIT 20"
      )
        .bind(email, cutoff(env))
        .all();
      return json(results);
    }

    return textResp("Not found", 404);
  },

  // Tự xoá thư hết hạn
  async scheduled(event, env) {
    await env.DB.prepare("DELETE FROM mails WHERE created<?")
      .bind(cutoff(env))
      .run();
  },
};
