"use strict";

document.querySelector("[data-auth]").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const message = document.getElementById("form-message");
  const formData = new FormData(form);
  const password = formData.get("password");
  const action = form.dataset.auth;
  message.textContent = action === "sign-up" ? "Creating your account..." : "Signing in...";

  if (action === "sign-up" && password !== formData.get("confirmPassword")) {
    message.textContent = "Passwords do not match.";
    return;
  }

  if (!window.supabaseClient) {
    message.textContent = "Account services could not be loaded. Refresh and try again.";
    return;
  }

  const button = form.querySelector("button");
  button.disabled = true;
  try {
    if (action === "sign-up") {
      const username = String(formData.get("username") || "").trim();
      const email = String(formData.get("email") || "").trim();
      const { data, error } = await window.supabaseClient.auth.signUp({
        email,
        password,
        options: {
          data: {
            username,
            avatar_url: "/default-pfp.svg"
          }
        }
      });
      if (error) throw error;
      if (data.session) {
        window.location.assign("/");
      } else {
        message.textContent = "Account created. Check your email to confirm it, then sign in.";
      }
    } else {
      const email = String(formData.get("email") || "").trim();
      const { error } = await window.supabaseClient.auth.signInWithPassword({
        email,
        password
      });
      if (error) throw error;
      window.location.assign("/");
    }
  } catch (error) {
    message.textContent = error instanceof Error ? error.message : "Could not complete the request.";
  } finally {
    button.disabled = false;
  }
});
