"use strict";

document.querySelector("[data-auth]").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const message = document.getElementById("form-message");
  const formData = new FormData(form);
  const password = formData.get("password");
  const action = form.dataset.auth;
  message.textContent = "";

  if (action === "sign-up" && password !== formData.get("confirmPassword")) {
    message.textContent = "Passwords do not match.";
    return;
  }

  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const response = await fetch(`/api/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: formData.get("username"),
        password
      })
    });
    let result;
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      try {
        result = await response.json();
      } catch {
        result = null;
      }
    }
    if (!response.ok) throw new Error(result?.error || "Authentication failed.");
    window.location.assign("/");
  } catch (error) {
    message.textContent = error instanceof Error ? error.message : "Authentication failed.";
  } finally {
    button.disabled = false;
  }
});
