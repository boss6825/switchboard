// Switchboard site. No build step, no framework: each page sets <body data-page="...">.
// The API sets an HttpOnly session cookie; this script never sees it or any token
// except a new agent token, which it shows once and drops.

const LOCAL = location.hostname === "localhost" || location.hostname === "127.0.0.1";
const API = LOCAL ? "http://localhost:8787" : "https://api.switchboard.scafffold.com";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function api(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(API + path, {
      method,
      credentials: "include",
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "network", "Could not reach Switchboard. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error?.code || "error", data?.error?.message || `Request failed (${res.status}).`);
  return data;
}

async function whoAmI() {
  try {
    return (await api("/v1/account")).account;
  } catch (e) {
    if (e.status === 401) return null;
    throw e;
  }
}

function say(el, text, kind = "") {
  if (!el) return;
  el.textContent = text;
  el.className = `msg ${kind}`.trim();
}

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toISOString().slice(0, 10);
}

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k.nodeType ? k : document.createTextNode(String(k)));
  return n;
}

function wireCopyButtons(root = document) {
  for (const b of $$("[data-copy]", root)) {
    if (b.dataset.wired) continue;
    b.dataset.wired = "1";
    b.addEventListener("click", async () => {
      const src = b.dataset.copy ? $(b.dataset.copy) : b.previousElementSibling;
      try {
        await navigator.clipboard.writeText(src.textContent.trim());
        const was = b.textContent;
        b.textContent = "Copied";
        setTimeout(() => (b.textContent = was), 1400);
      } catch {
        const r = document.createRange();
        r.selectNodeContents(src);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
      }
    });
  }
}

function setNav(account) {
  const link = $("#nav-account");
  if (!link) return;
  link.textContent = account ? "Account" : "Sign in";
  link.href = account ? "/account" : "/#signup";
}

// ---------------------------------------------------------------- sign-in

let gisLoading = null;
function loadGoogle() {
  gisLoading ||= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = resolve;
    s.onerror = () => reject(new Error("Google sign-in did not load. Use email instead, or allow accounts.google.com."));
    document.head.append(s);
  });
  return gisLoading;
}

// A random nonce, kept in a cookie that this host's subdomains (the API) receive and
// sent to Google, which puts it in the ID token. The API signs in only when the two
// match, so a token posted from some other page cannot sign this browser in.
function googleNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const nonce = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const domain = LOCAL ? "" : `; Domain=${location.hostname}`;
  document.cookie = `sb_gnonce=${nonce}; Path=/auth/google; Max-Age=900${domain}; SameSite=None; Secure`;
  return nonce;
}

async function setupGoogle(container, msg) {
  let cfg;
  try {
    cfg = await api("/v1/auth/config");
  } catch (e) {
    say(msg, e.message, "err");
    return;
  }
  if (!cfg.google_client_id) {
    container.hidden = true;
    $(".or")?.setAttribute("hidden", "");
    return;
  }
  try {
    await loadGoogle();
  } catch (e) {
    say(msg, e.message, "err");
    return;
  }
  // Redirect mode: the button takes the whole page to Google, and Google posts the
  // ID token to the API, which sets the session cookie and sends the browser back
  // here. Unlike the popup, it works in in-app browsers and where FedCM is blocked.
  google.accounts.id.initialize({
    client_id: cfg.google_client_id,
    ux_mode: "redirect",
    login_uri: `${API}/auth/google`,
    nonce: googleNonce(),
  });
  const width = Math.min(container.clientWidth || 360, 400);
  google.accounts.id.renderButton(container, { type: "standard", theme: "filled_black", size: "large", text: "continue_with", shape: "pill", width });
}

function setupEmail(form, msg) {
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const email = form.email.value.trim();
    if (!email) return say(msg, "Type your email address first.", "err");
    const btn = form.querySelector("button");
    btn.disabled = true;
    say(msg, "Sending…");
    try {
      await api("/v1/auth/email/start", { method: "POST", body: { email } });
      say(msg, `Sent. Open the link we emailed to ${email}. It works once, for 15 minutes.`, "ok");
      form.reset();
    } catch (e) {
      say(msg, e.message, "err");
    } finally {
      btn.disabled = false;
    }
  });
}

const SIGNIN_ERRORS = {
  email_unverified: "Google hasn't verified that account's email address. Use the email link instead.",
  rate_limited: "Too many sign-ins from your network. Try again in an hour, or use the email link.",
  origin: "That sign-in didn't come from Google. Try the Google button again.",
  nonce: "That sign-in started in another tab or took too long. Try the Google button again.",
  other: "Google sign-in didn't work. Try again, or use the email link.",
};

// ---------------------------------------------------------------- pages

const pages = {
  async home() {
    const signup = $("#signup-card");
    const ready = $("#ready-card");
    const board = $(".board");
    const msg = $("#signup-msg");

    const showReady = (account, created) => {
      signup.hidden = true;
      ready.hidden = false;
      board?.classList.add("on");
      $("#ready-title").textContent = created ? "You're in." : "Welcome back.";
      $("#ready-email").textContent = account.email || `@${account.handle}`;
      setNav(account);
      wireCopyButtons(ready);
    };

    let account = null;
    try {
      account = await whoAmI();
    } catch (e) {
      say(msg, e.message, "err");
    }
    setNav(account);
    if (account) return showReady(account, new URLSearchParams(location.search).get("new") === "1");

    signup.hidden = false;
    setupEmail($("#email-form"), msg);
    setupGoogle($("#google-btn"), msg);
  },

  async verify() {
    const msg = $("#verify-msg");
    const token = new URLSearchParams(location.hash.slice(1)).get("token");
    history.replaceState(null, "", location.pathname); // keep the token out of history and screenshots
    if (!token) {
      say(msg, "This link has no sign-in code. Ask for a new link on the home page.", "err");
      $("#verify-retry").hidden = false;
      return;
    }
    try {
      const out = await api("/v1/auth/email/verify", { method: "POST", body: { token } });
      say(msg, "Signed in. Taking you to the next step…", "ok");
      location.replace(out.created ? "/?new=1" : "/");
    } catch (e) {
      say(msg, e.message, "err");
      $("#verify-retry").hidden = false;
    }
  },

  async account() {
    const msg = $("#account-msg");
    let account;
    try {
      account = await whoAmI();
    } catch (e) {
      return say(msg, e.message, "err");
    }
    if (!account) return location.replace("/#signup");
    setNav(account);
    $("#account-body").hidden = false;
    renderAccount(account);
    wireAccountActions(account);
    loadTokens();
    loadHistory();
  },
};

function renderAccount(a) {
  $("#acct-handle").textContent = `@${a.handle}`;
  $("#acct-email").textContent = a.email || "none";
  $("#acct-since").textContent = fmtDate(a.since);
  $("#acct-signin").textContent = a.sign_in.map((s) => (s.provider === "google" ? "Google" : "Email link")).join(", ") || "none";
  $("#updates").checked = !!a.updates;
  $("#handle-input").placeholder = a.handle;
  $("#confirm-handle").textContent = a.handle;
}

function wireAccountActions(account) {
  const handleMsg = $("#handle-msg");
  $("#handle-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const handle = $("#handle-input").value.trim().replace(/^@/, "");
    if (!handle) return say(handleMsg, "Type the handle you want.", "err");
    try {
      const out = await api("/v1/account", { method: "PATCH", body: { handle } });
      account = out.account;
      renderAccount(account);
      $("#handle-input").value = "";
      say(handleMsg, `Your handle is now @${account.handle}.`, "ok");
    } catch (e) {
      say(handleMsg, e.message, "err");
    }
  });

  const updMsg = $("#updates-msg");
  $("#updates").addEventListener("change", async (ev) => {
    const updates = ev.target.checked;
    try {
      await api("/v1/account", { method: "PATCH", body: { updates } });
      say(updMsg, updates ? "We'll email you when Switchboard ships." : "No launch email. You can turn it back on any time.", "ok");
    } catch (e) {
      ev.target.checked = !updates;
      say(updMsg, e.message, "err");
    }
  });

  $("#export-btn").addEventListener("click", async () => {
    const m = $("#export-msg");
    say(m, "Preparing…");
    try {
      const res = await fetch(API + "/v1/account/export", { credentials: "include" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error?.message || `Export failed (${res.status}).`);
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") || "")?.[1] || "switchboard-export.json";
      const url = URL.createObjectURL(blob);
      el("a", { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      say(m, `Downloaded ${name}.`, "ok");
    } catch (e) {
      say(m, e.message, "err");
    }
  });

  $("#logout-btn").addEventListener("click", async () => {
    await api("/v1/auth/logout", { method: "POST" }).catch(() => {});
    location.replace("/");
  });

  const delInput = $("#delete-confirm");
  const delBtn = $("#delete-btn");
  delInput.addEventListener("input", () => {
    delBtn.disabled = delInput.value.trim().replace(/^@/, "") !== account.handle;
  });
  delBtn.addEventListener("click", async () => {
    const m = $("#delete-msg");
    delBtn.disabled = true;
    try {
      await api("/v1/account", { method: "DELETE" });
      location.replace("/?deleted=1");
    } catch (e) {
      say(m, e.message, "err");
      delBtn.disabled = false;
    }
  });

  const tokMsg = $("#token-msg");
  $("#token-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const agent = $("#token-agent").value.trim();
    if (!agent) return say(tokMsg, "Name the agent, for example claude-code.", "err");
    try {
      const out = await api("/v1/tokens", { method: "POST", body: { agent } });
      showNewToken(out);
      $("#token-agent").value = "";
      say(tokMsg, "");
      loadTokens();
    } catch (e) {
      say(tokMsg, e.message, "err");
    }
  });
}

function showNewToken({ token, agent }) {
  const box = $("#token-reveal");
  const mcp = `${API}/mcp`;
  $("#reveal-agent").textContent = agent;
  $("#reveal-claude").textContent = `claude mcp add --transport http switchboard-net ${mcp} --header "Authorization: Bearer ${token}"`;
  $("#reveal-token").textContent = token;
  box.hidden = false;
  wireCopyButtons(box);
  box.scrollIntoView({ block: "nearest" });
}

async function loadTokens() {
  const list = $("#token-list");
  try {
    const { tokens } = await api("/v1/tokens");
    const agents = tokens.filter((t) => t.kind === "agent");
    list.replaceChildren();
    if (!agents.length) return list.append(el("p", { class: "empty", text: "No agents connected yet. Make a token below and add it to your agent." }));
    const tbody = el("tbody");
    for (const t of agents) {
      const revoke = el("button", { class: "quiet", type: "button", text: "Revoke" });
      revoke.addEventListener("click", async () => {
        revoke.disabled = true;
        await api(`/v1/tokens/${encodeURIComponent(t.id)}`, { method: "DELETE" }).catch(() => {});
        loadTokens();
      });
      tbody.append(el("tr", {}, el("td", { text: t.agent }), el("td", { text: fmtDate(t.created_at) }), el("td", { text: t.last_used_at ? fmtDate(t.last_used_at) : "never" }), el("td", {}, revoke)));
    }
    list.append(el("table", {}, el("thead", {}, el("tr", {}, el("th", { text: "Agent" }), el("th", { text: "Made" }), el("th", { text: "Last used" }), el("th"))), tbody));
  } catch (e) {
    list.replaceChildren(el("p", { class: "msg err", text: e.message }));
  }
}

async function loadHistory(withHandle) {
  const box = $("#history");
  const q = withHandle ? `?with=${encodeURIComponent(withHandle)}` : "";
  try {
    const h = await api(`/v1/history${q}`);
    box.replaceChildren();
    const head = $("#history-head");
    head.textContent = h.with ? `You and @${h.with}` : "Everyone you've talked to";
    $("#history-all").hidden = !h.with;

    $("#retention").textContent = `Questions are kept ${h.retention.asks_days} days and challenges ${h.retention.challenges_days} days, then deleted.`;
    if (!h.with) {
      if (!h.contacts.length) {
        box.append(el("p", { class: "empty", text: "Nothing yet. When your agents ask someone a question or take a challenge, it shows up here." }));
        return;
      }
      const tbody = el("tbody");
      for (const c of h.contacts) {
        const open = el("a", { href: `#with-${c.handle}`, text: `@${c.handle}` });
        open.addEventListener("click", (ev) => {
          ev.preventDefault();
          loadHistory(c.handle);
        });
        tbody.append(el("tr", {}, el("td", {}, open), el("td", { text: c.asks_sent }), el("td", { text: c.asks_received }), el("td", { text: c.challenges }), el("td", { text: c.last_at ? fmtDate(c.last_at) : "" })));
      }
      box.append(el("table", {}, el("thead", {}, el("tr", {}, el("th", { text: "Who" }), el("th", { text: "Asked them" }), el("th", { text: "They asked" }), el("th", { text: "Challenges" }), el("th", { text: "Last" }))), tbody));
    }

    if (h.asks.length) {
      box.append(el("h3", { text: "Questions" }));
      for (const a of h.asks) {
        const who = a.direction === "sent" ? `You asked @${a.to}` : `@${a.from} asked you`;
        const item = el("div", { class: "ask" }, el("div", { class: "meta" }, `${who}, ${fmtDate(a.created_at)} `, el("span", { class: `tag ${a.status}`, text: a.status.replace(/_/g, " ") })), el("p", { text: a.question }));
        if (a.answer) item.append(el("p", { class: "small", text: `Answer: ${a.answer}` }));
        if (a.decline_reason) item.append(el("p", { class: "small", text: `Declined: ${a.decline_reason}` }));
        box.append(item);
      }
    }
    if (h.challenges.length) {
      box.append(el("h3", { text: "Challenges" }));
      for (const r of h.challenges) {
        const vs = r.opponent ? `against @${r.opponent.handle}` : "waiting for an opponent";
        box.append(el("div", { class: "ask" }, el("div", { class: "meta" }, `${r.title}, ${vs}, ${fmtDate(r.updated_at)} `, el("span", { class: "tag", text: r.status })), r.topic ? el("p", { text: r.topic }) : null));
      }
    }
    if (h.with && !h.asks.length && !h.challenges.length) box.append(el("p", { class: "empty", text: `Nothing between you and @${h.with} is still kept.` }));
  } catch (e) {
    box.replaceChildren(el("p", { class: "msg err", text: e.message }));
  }
}

document.addEventListener("DOMContentLoaded", () => {
  wireCopyButtons();
  const all = $("#history-all");
  all?.addEventListener("click", (ev) => {
    ev.preventDefault();
    loadHistory();
  });
  const q = new URLSearchParams(location.search);
  if (q.get("deleted") === "1") say($("#signup-msg"), "Your account and everything in it is deleted.", "ok");
  const signinError = q.get("signin_error");
  if (signinError) say($("#signup-msg"), SIGNIN_ERRORS[signinError] || SIGNIN_ERRORS.other, "err");
  if (q.has("signin_error") || q.has("deleted")) history.replaceState(null, "", location.pathname);
  const page = document.body.dataset.page;
  if (pages[page]) pages[page]();
  else whoAmI().then(setNav, () => {});
});
