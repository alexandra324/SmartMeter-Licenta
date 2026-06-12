const API = "http://localhost:8080";

function showSignup() {
  document.getElementById("loginForm").classList.add("hidden");
  document.getElementById("signupForm").classList.remove("hidden");
}

function showLogin() {
  document.getElementById("signupForm").classList.add("hidden");
  document.getElementById("loginForm").classList.remove("hidden");
}

async function signup() {
  const name     = document.getElementById("signupName").value.trim();
  const email    = document.getElementById("signupEmail").value.trim();
  const password = document.getElementById("signupPassword").value;

  if (!name || !email || !password) {
    alert("Completează toate câmpurile!");
    return;
  }

  const res = await fetch(`${API}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email, password }),
  });

  if (res.ok) {
    const data = await res.json();
    _saveSession(data);
    window.location.href = "dashboard.html";
  } else if (res.status === 409) {
    alert("Email-ul este deja înregistrat.");
  } else {
    alert("Eroare la creare cont. Încearcă din nou.");
  }
}

async function login() {
  const email    = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value;

  const res = await fetch(`${API}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });

  if (res.ok) {
    const data = await res.json();
    _saveSession(data);
    window.location.href = "dashboard.html";
  } else if (res.status === 401) {
    alert("Email sau parolă incorecte.");
  } else {
    alert("Eroare la autentificare. Încearcă din nou.");
  }
}

function _saveSession(data) {
  localStorage.setItem("token", data.token);
  localStorage.setItem("userName", data.name);
}
