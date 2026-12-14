"use strict";

const crypto = require("node:crypto");
const { promisify } = require("node:util");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");

const scrypt = promisify(crypto.scrypt);
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(ROOT, "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const COMMENTS_FILE = path.join(DATA_DIR, "comments.json");
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PASSWORD_BYTES = 64;
const sessions = new Map();
const limits = new Map();
const fileQueues = new Map();

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers
  });
  response.end(JSON.stringify(value));
}

function readJsonFile(file, fallback) {
  return fs.readFile(file, "utf8")
    .then((contents) => JSON.parse(contents))
    .catch((error) => {
      if (error.code === "ENOENT") return fallback;
      throw error;
    });
}

async function writeJsonFile(file, value) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const temporary = `${file}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
  await fs.rename(temporary, file);
}

function serializeFile(file, operation) {
  const previous = fileQueues.get(file) || Promise.resolve();
  const current = previous.then(operation);
  fileQueues.set(file, current.catch(() => {}));
  return current;
}

function getSession(request) {
  const cookie = request.headers.cookie || "";
  const token = cookie.match(/(?:^|;\s*)site_session=([A-Za-z0-9_-]+)/)?.[1];
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { token, ...session };
}

function setSession(response, username) {
  const token = crypto.randomBytes(32).toString("base64url");
  sessions.set(token, { username, expiresAt: Date.now() + SESSION_TTL_MS });
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.setHeader(
    "Set-Cookie",
    `site_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure}`
  );
}

function clearSession(response, token) {
  if (token) sessions.delete(token);
  response.setHeader(
    "Set-Cookie",
    `site_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${process.env.NODE_ENV === "production" ? "; Secure" : ""}`
  );
}

function checkOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return request.headers["sec-fetch-site"] !== "cross-site";
  try {
    const parsedOrigin = new URL(origin);
    if (process.env.PUBLIC_ORIGIN) {
      return parsedOrigin.origin === new URL(process.env.PUBLIC_ORIGIN).origin;
    }
    return parsedOrigin.host === request.headers.host;
  } catch {
    return false;
  }
}

function rateLimit(request, key, maxAttempts) {
  const now = Date.now();
  const client = request.socket.remoteAddress || "unknown";
  const limitKey = `${key}:${client}`;
  const record = limits.get(limitKey);
  if (!record || record.resetAt <= now) {
    limits.set(limitKey, { count: 1, resetAt: now + 15 * 60 * 1000 });
    if (limits.size > 1000) {
      for (const [storedKey, stored] of limits) {
        if (stored.resetAt <= now) limits.delete(storedKey);
      }
    }
    return true;
  }
  record.count += 1;
  return record.count <= maxAttempts;
}

async function parseRequestBody(request) {
  if (!request.headers["content-type"]?.startsWith("application/json")) {
    const error = new Error("Send this request as JSON.");
    error.status = 415;
    throw error;
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 16 * 1024) {
      const error = new Error("Request body is too large.");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.status = 400;
    throw error;
  }
}

function requireSameOrigin(request, response) {
  if (checkOrigin(request)) return true;
  sendJson(response, 403, { error: "Request origin was not accepted." });
  return false;
}

function sessionCookie(token) {
  return token || null;
}

async function handleApi(request, response, url) {
  if (request.method === "GET" && url.pathname === "/api/me") {
    const session = getSession(request);
    return sendJson(response, 200, {
      user: session ? { username: session.username } : null
    });
  }

  if (request.method === "GET" && url.pathname === "/api/comments") {
    const comments = await readJsonFile(COMMENTS_FILE, []);
    return sendJson(response, 200, { comments: comments.slice(-100).reverse() });
  }

  if (request.method === "POST" && url.pathname === "/api/sign-up") {
    if (!requireSameOrigin(request, response)) return;
    if (!rateLimit(request, "sign-up", 8)) {
      return sendJson(response, 429, { error: "Too many sign-up attempts. Try again later." });
    }
    const body = await parseRequestBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return sendJson(response, 400, { error: "Request body must be a JSON object." });
    }
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
      return sendJson(response, 400, {
        error: "Username must be 3–24 characters using letters, numbers, or underscores."
      });
    }
    if (password.length < 10 || password.length > 128) {
      return sendJson(response, 400, { error: "Password must be 10–128 characters." });
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const passwordHash = (await scrypt(password, salt, PASSWORD_BYTES)).toString("hex");
    const usernameKey = username.toLowerCase();
    await serializeFile(USERS_FILE, async () => {
      const users = await readJsonFile(USERS_FILE, {});
      if (users[usernameKey]) {
        const error = new Error("That username is already registered.");
        error.status = 409;
        throw error;
      }
      users[usernameKey] = { username, salt, passwordHash };
      await writeJsonFile(USERS_FILE, users);
    });
    setSession(response, username);
    return sendJson(response, 201, { user: { username } });
  }

  if (request.method === "POST" && url.pathname === "/api/sign-in") {
    if (!requireSameOrigin(request, response)) return;
    if (!rateLimit(request, "sign-in", 10)) {
      return sendJson(response, 429, { error: "Too many sign-in attempts. Try again later." });
    }
    const body = await parseRequestBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return sendJson(response, 400, { error: "Request body must be a JSON object." });
    }
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (username.length > 24 || password.length > 128) {
      return sendJson(response, 401, { error: "Username or password is incorrect." });
    }
    const users = await readJsonFile(USERS_FILE, {});
    const user = users[username.toLowerCase()];
    const salt = user?.salt || "site-login-dummy-salt";
    const submittedHash = await scrypt(password, salt, PASSWORD_BYTES);
    const validHash = user
      && Buffer.from(user.passwordHash, "hex").length === PASSWORD_BYTES
      && crypto.timingSafeEqual(submittedHash, Buffer.from(user.passwordHash, "hex"));
    if (!validHash) {
      return sendJson(response, 401, { error: "Username or password is incorrect." });
    }
    setSession(response, user.username);
    return sendJson(response, 200, { user: { username: user.username } });
  }

  if (request.method === "POST" && url.pathname === "/api/sign-out") {
    if (!requireSameOrigin(request, response)) return;
    const session = getSession(request);
    clearSession(response, sessionCookie(session?.token));
    return sendJson(response, 200, { ok: true });
  }

  if (request.method === "POST" && url.pathname === "/api/comments") {
    if (!requireSameOrigin(request, response)) return;
    const session = getSession(request);
    if (!session) return sendJson(response, 401, { error: "Sign in before posting a comment." });
    const body = await parseRequestBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return sendJson(response, 400, { error: "Request body must be a JSON object." });
    }
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message || message.length > 500) {
      return sendJson(response, 400, { error: "Comments must be 1–500 characters." });
    }
    const comment = {
      username: session.username,
      message,
      createdAt: new Date().toISOString()
    };
    await serializeFile(COMMENTS_FILE, async () => {
      const comments = await readJsonFile(COMMENTS_FILE, []);
      comments.push(comment);
      await writeJsonFile(COMMENTS_FILE, comments);
    });
    return sendJson(response, 201, { comment });
  }

  return sendJson(response, 404, { error: "API route not found." });
}

function contentType(file) {
  const types = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml"
  };
  return types[path.extname(file).toLowerCase()] || "application/octet-stream";
}

async function serveFile(request, response, url) {
  if (!["GET", "HEAD"].includes(request.method)) {
    response.writeHead(405, { Allow: "GET, HEAD" });
    return response.end("Method not allowed");
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400);
    return response.end("Bad request");
  }
  const filePath = path.resolve(ROOT, `.${pathname}`);
  if (filePath !== ROOT && !filePath.startsWith(`${ROOT}${path.sep}`)) {
    response.writeHead(403);
    return response.end("Forbidden");
  }
  try {
    let stat = await fs.stat(filePath);
    let resolvedPath = filePath;
    if (stat.isDirectory()) {
      resolvedPath = path.join(filePath, "index.html");
      stat = await fs.stat(resolvedPath);
    }
    if (!stat.isFile()) throw Object.assign(new Error("Not a file"), { code: "ENOENT" });
    const contents = request.method === "HEAD" ? null : await fs.readFile(resolvedPath);
    response.writeHead(200, {
      "Content-Type": contentType(resolvedPath),
      "Content-Length": stat.size,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff"
    });
    if (request.method === "HEAD") return response.end();
    response.end(contents);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return response.end("Not found");
    }
    throw error;
  }
}

function createServer() {
  return http.createServer(async (request, response) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "same-origin");
    try {
      const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
      if (url.pathname.startsWith("/api/")) {
        await handleApi(request, response, url);
      } else {
        await serveFile(request, response, url);
      }
    } catch (error) {
      if (response.headersSent) {
        response.destroy(error);
      } else {
        sendJson(response, error.status || 500, {
          error: error.status ? error.message : "The server encountered an error."
        });
        if (!error.status) console.error(error);
      }
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || "0.0.0.0";
  createServer().listen(port, host, () => {
    console.log(`Site server listening on http://${host}:${port}`);
  });
}

module.exports = { createServer };
