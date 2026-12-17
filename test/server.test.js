"use strict";

const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

let server;
let origin;
let dataDirectory;

before(async () => {
  dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "keyethewizard-test-"));
  process.env.DATA_DIR = dataDirectory;
  const { createServer } = require("../server");
  server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await fs.rm(dataDirectory, { recursive: true, force: true });
  delete process.env.DATA_DIR;
});

async function request(route, { method = "GET", body, cookie, originHeader = origin } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    headers.Origin = originHeader;
  }
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`${origin}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const responseBody = response.headers.get("content-type")?.includes("application/json")
    ? await response.json()
    : await response.text();
  return {
    status: response.status,
    body: responseBody,
    cookie: response.headers.get("set-cookie")?.split(";")[0]
  };
}

test("local signup, signin, signout, and authenticated comments work without user pages", async () => {
  const crossOrigin = await request("/api/sign-up", {
    method: "POST",
    originHeader: "https://attacker.example",
    body: { username: "test_user", password: "a-secure-test-password" }
  });
  assert.equal(crossOrigin.status, 403);

  const signup = await request("/api/sign-up", {
    method: "POST",
    body: { username: "test_user", password: "a-secure-test-password" }
  });
  assert.equal(signup.status, 201);
  assert.match(signup.cookie, /^site_session=/);

  const duplicate = await request("/api/sign-up", {
    method: "POST",
    body: { username: "TEST_USER", password: "another-secure-password" }
  });
  assert.equal(duplicate.status, 409);

  const account = await request("/api/me", { cookie: signup.cookie });
  assert.deepEqual(account.body, { user: { username: "test_user" } });

  const postWithoutSession = await request("/api/comments", {
    method: "POST",
    body: { message: "Must be signed in" }
  });
  assert.equal(postWithoutSession.status, 401);

  const post = await request("/api/comments", {
    method: "POST",
    cookie: signup.cookie,
    body: { message: "A local account comment" }
  });
  assert.equal(post.status, 201);
  assert.equal(post.body.comment.username, "test_user");
  assert.equal((await request("/api/comments")).body.comments[0].message, "A local account comment");

  const signin = await request("/api/sign-in", {
    method: "POST",
    body: { username: "TEST_USER", password: "a-secure-test-password" }
  });
  assert.equal(signin.status, 200);
  const signout = await request("/api/sign-out", {
    method: "POST",
    cookie: signin.cookie
  });
  assert.equal(signout.status, 200);
  assert.deepEqual((await request("/api/me", { cookie: signin.cookie })).body, { user: null });

  assert.equal((await request("/users/")).status, 404);
  const homepage = await request("/");
  assert.equal(homepage.status, 200);
  assert.match(homepage.body, /Sign up/);
  assert.match(homepage.body, /<section class="comments"/);
  assert.match(homepage.body, /id="comment-form"/);
  assert.match(homepage.body, /id="recent-commits"/);
  assert.match(homepage.body, /keyethewizard\.github\.io\/commits\?per_page=5/);
  assert.match(homepage.body, /recent-commit-avatar/);
  assert.match(homepage.body, /recent-commit-author/);
  assert.match(homepage.body, /id="theme-palette"/);
  assert.match(homepage.body, /id="theme-toggle"/);
  assert.match(homepage.body, /id="outline-toggle"/);
  assert.match(homepage.body, /id="custom-theme-color"/);
  assert.match(homepage.body, /data-palette="red"/);
  assert.match(homepage.body, /<option value="orange">Orange<\/option>/);
  assert.match(homepage.body, /<option value="grey">Grey<\/option>/);
  assert.match(homepage.body, /id="ai-assistant-button"/);
  assert.match(homepage.body, /Privacy Policy/);
  assert.match(homepage.body, /Terms of Service/);
  assert.match(homepage.body, /Commenting Guidelines/);
  assert.match(homepage.body, /data-palette="ocean"/);
  assert.match(homepage.body, /localStorage\.setItem\("site-theme"/);
  assert.doesNotMatch(homepage.body, /utteranc|Sign in with GitHub/);
  assert.doesNotMatch(homepage.body, /Comments are temporarily unavailable/);
  assert.doesNotMatch(homepage.body, /Unexpected token/);
});
