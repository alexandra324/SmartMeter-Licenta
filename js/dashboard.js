const API = "http://localhost:8080";

let chartInstance = null;
let selectedDevice = null;

window.onload = function() {
  const token = localStorage.getItem("token");
  const user  = localStorage.getItem("userName");
  if (!token || !user) {
    window.location.href = "index.html";
    return;
  }

  document.getElementById("userName").innerText = user;
  initDateFilter();
  loadDevices();
  loadSharedDevices();
  loadChartData(null);
};

// ── Own devices ───────────────────────────────────────────────────────────────

async function loadDevices() {
  const token = localStorage.getItem("token");
  const res = await fetch(`${API}/devices`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return;
  renderDevices(await res.json());
}

function renderDevices(devices) {
  const list = document.getElementById("deviceList");
  if (devices.length === 0) {
    list.innerHTML = "<p class='no-devices'>Niciun dispozitiv adăugat încă.</p>";
    return;
  }
  list.innerHTML = devices.map(d => `
    <div class="device-card ${selectedDevice?.id === d.id ? "selected" : ""}"
         onclick="selectDevice(${JSON.stringify(d).replace(/"/g, '&quot;')})">
      <div class="device-info">
        <strong>${d.name}</strong>
        ${d.description ? `<span class="device-desc">${d.description}</span>` : ""}
        <button class="btn-share-toggle" onclick="event.stopPropagation(); toggleShareForm(${d.id})">Partajează</button>
      </div>
      <div class="secret-row">
        <input type="text" readonly value="${d.secret}" id="secret-${d.id}">
        <button class="btn-copy" onclick="event.stopPropagation(); copySecret('${d.id}')">Copiază</button>
      </div>
      <div class="share-form hidden" id="share-form-${d.id}">
        <input type="email" id="share-email-${d.id}" placeholder="Email utilizator...">
        <button onclick="event.stopPropagation(); shareDevice(${d.id})">Trimite</button>
        <button class="btn-outline" onclick="event.stopPropagation(); toggleShareForm(${d.id})">Anulează</button>
      </div>
    </div>
  `).join("");
}

async function addDevice(event) {
  event.preventDefault();
  const token = localStorage.getItem("token");
  const name  = document.getElementById("deviceName").value.trim();
  const description = document.getElementById("deviceDesc").value.trim();

  const res = await fetch(`${API}/devices`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ name, description }),
  });

  if (res.ok) {
    document.getElementById("deviceName").value = "";
    document.getElementById("deviceDesc").value = "";
    await loadDevices();
    loadChartData(selectedDevice);
  } else {
    alert("Eroare la adăugarea dispozitivului.");
  }
}

function toggleShareForm(deviceId) {
  document.getElementById(`share-form-${deviceId}`).classList.toggle("hidden");
}

async function shareDevice(deviceId) {
  const token = localStorage.getItem("token");
  const email = document.getElementById(`share-email-${deviceId}`).value.trim();
  if (!email) return;

  const res = await fetch(`${API}/devices/${deviceId}/share`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ email }),
  });

  if (res.ok) {
    toggleShareForm(deviceId);
    document.getElementById(`share-email-${deviceId}`).value = "";
    alert(`Dispozitiv partajat cu ${email}.`);
  } else {
    const err = await res.json();
    alert(err.detail || "Eroare la partajare.");
  }
}

// ── Shared devices ────────────────────────────────────────────────────────────

async function loadSharedDevices() {
  const token = localStorage.getItem("token");
  const res = await fetch(`${API}/devices/shared`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return;
  const devices = await res.json();
  renderSharedDevices(devices);
}

function renderSharedDevices(devices) {
  const section = document.getElementById("sharedSection");
  const list    = document.getElementById("sharedDeviceList");

  if (devices.length === 0) {
    section.style.display = "none";
    return;
  }

  section.style.display = "block";
  list.innerHTML = devices.map(d => `
    <div class="device-card shared-card ${selectedDevice?.id === d.id ? "selected" : ""}"
         onclick="selectDevice(${JSON.stringify(d).replace(/"/g, '&quot;')})">
      <div class="device-info">
        <strong>${d.name}</strong>
        ${d.description ? `<span class="device-desc">${d.description}</span>` : ""}
        <span class="owner-badge">Proprietar: ${d.owner_name}</span>
      </div>
    </div>
  `).join("");
}

// ── Chart ─────────────────────────────────────────────────────────────────────

const DEVICE_COLORS = [
  { bg: "rgba(0,119,182,0.8)",   border: "#0077b6" },
  { bg: "rgba(0,180,216,0.8)",   border: "#00b4d8" },
  { bg: "rgba(2,62,138,0.8)",    border: "#023e8a" },
  { bg: "rgba(72,202,228,0.8)",  border: "#48cae4" },
  { bg: "rgba(3,4,94,0.8)",      border: "#03045e" },
  { bg: "rgba(144,224,239,0.8)", border: "#90e0ef" },
];

function pivotData(raw) {
  const days        = [...new Set(raw.map(r => r.day))].sort();
  const deviceNames = [...new Set(raw.map(r => r.device_name))];

  const datasets = deviceNames.map((name, i) => {
    const color = DEVICE_COLORS[i % DEVICE_COLORS.length];
    return {
      label: name,
      data: days.map(day => {
        const row = raw.find(r => r.day === day && r.device_name === name);
        return row ? row.total_l : 0;
      }),
      backgroundColor: color.bg,
      borderColor: color.border,
      borderWidth: 1,
      stack: "consumption",
    };
  });

  const labels = days.map(d =>
    new Date(d + "T00:00:00").toLocaleDateString("ro-RO", { month: "short", day: "numeric" })
  );

  return { labels, datasets };
}

function initDateFilter() {
  const end   = new Date();
  const start = new Date();
  start.setDate(start.getDate() - 6);
  document.getElementById("dateEnd").value   = end.toISOString().split("T")[0];
  document.getElementById("dateStart").value = start.toISOString().split("T")[0];
}

function applyDateFilter() {
  loadChartData(selectedDevice);
}

async function loadChartData(device = null) {
  const token = localStorage.getItem("token");
  const start = document.getElementById("dateStart")?.value;
  const end   = document.getElementById("dateEnd")?.value;

  const params = new URLSearchParams();
  if (device) params.set("device", device.secret);
  if (start)  params.set("start", start);
  if (end)    params.set("end", end);

  const res = await fetch(`${API}/readings/daily?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return;
  const raw = await res.json();
  if (raw.length === 0) return;

  document.getElementById("chartSection").classList.remove("hidden");

  const { labels, datasets } = pivotData(raw);

  if (chartInstance) { chartInstance.destroy(); chartInstance = null; }

  const ctx = document.getElementById("waterChart").getContext("2d");
  chartInstance = new Chart(ctx, {
    type: "bar",
    data: { labels, datasets },
    options: {
      animation: { duration: 800 },
      layout: { padding: { top: 24 } },
      scales: {
        x: { stacked: true, grid: { color: "rgba(2,62,138,0.1)" }, ticks: { color: "#03045e" } },
        y: {
          stacked: true, beginAtZero: true,
          grid: { color: "rgba(2,62,138,0.1)" }, ticks: { color: "#03045e" },
          title: { display: true, text: "Litri (L)", color: "#03045e" },
        },
      },
      plugins: {
        legend: { display: true, labels: { color: "#023e8a" } },
        title: {
          display: true,
          text: device ? `Consum acumulat: ${device.name}` : "Consum acumulat per zi (L)",
          color: "#03045e",
          font: { size: 16, weight: "bold" },
        },
        tooltip: {
          callbacks: {
            footer: items => `Total: ${items.reduce((s, i) => s + i.raw, 0).toFixed(3)} L`,
          },
        },
      },
    },
  });
}

function selectDevice(device) {
  selectedDevice = selectedDevice?.id === device.id ? null : device;
  loadChartData(selectedDevice);
  document.querySelectorAll(".device-card").forEach(el => el.classList.remove("selected"));
  if (selectedDevice) event.currentTarget.classList.add("selected");
}

function copySecret(id) {
  const input = document.getElementById(`secret-${id}`);
  navigator.clipboard.writeText(input.value).then(() => {
    const btn = input.nextElementSibling;
    btn.textContent = "Copiat!";
    setTimeout(() => btn.textContent = "Copiază", 2000);
  });
}

function logout() {
  localStorage.removeItem("token");
  localStorage.removeItem("userName");
  window.location.href = "index.html";
}
