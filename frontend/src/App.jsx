"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Copy,
  Droplets,
  Gauge,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Share2,
  ShieldCheck,
  TimerReset,
  UserPlus,
  Waves,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";
const SESSION_KEY = "smartmeter_session";

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function daysAgoIso(days) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

function formatDate(value) {
  if (!value) return "N/A";
  return new Date(value).toLocaleString("ro-RO", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatLiters(value) {
  return `${Number(value || 0).toFixed(3)} L`;
}

function loadSession() {
  if (typeof window === "undefined") return null;

  const saved = localStorage.getItem(SESSION_KEY);
  if (saved) return JSON.parse(saved);

  const token = localStorage.getItem("token");
  const name = localStorage.getItem("userName");
  if (token && name) return { token, name, email: "" };

  return null;
}

async function request(path, options = {}, token = "") {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };

  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API}${path}`, { ...options, headers });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;

  if (!response.ok) {
    const message = data?.detail || "Cererea nu a reușit.";
    throw new Error(message);
  }

  return data;
}

function buildChart(raw) {
  const days = [...new Set(raw.map((item) => item.day))].sort();
  const series = [...new Set(raw.map((item) => item.device_name))];

  const rows = days.map((day) => {
    const chartRow = {
      day,
      label: new Date(`${day}T00:00:00`).toLocaleDateString("ro-RO", {
        day: "2-digit",
        month: "short",
      }),
      total: 0,
    };

    series.forEach((name) => {
      const row = raw.find((item) => item.day === day && item.device_name === name);
      const value = Number(row?.total_l || 0);
      chartRow[name] = value;
      chartRow.total += value;
    });

    return chartRow;
  });

  return { rows, series };
}

function saveSession(data) {
  const session = { token: data.token, name: data.name, email: data.email };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  localStorage.setItem("token", data.token);
  localStorage.setItem("userName", data.name);
  return session;
}

export default function App() {
  const [session, setSession] = useState(null);
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    setSession(loadSession());
    setBooted(true);
  }, []);

  if (!booted) {
    return (
      <main className="loading-screen">
        <div className="loading-mark">
          <img src="/logo.png" alt="" />
        </div>
      </main>
    );
  }

  return session ? (
    <Dashboard session={session} onLogout={() => setSession(null)} />
  ) : (
    <AuthScreen onSession={setSession} />
  );
}

function AuthScreen({ onSession }) {
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const isSignup = mode === "signup";

  async function submit(event) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const path = isSignup ? "/auth/signup" : "/auth/login";
      const body = isSignup
        ? { name: form.name, email: form.email, password: form.password }
        : { email: form.email, password: form.password };
      const data = await request(path, { method: "POST", body: JSON.stringify(body) });
      onSession(saveSession(data));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-brand">
        <div className="brand-mark">
          <img src="/logo.png" alt="SmartMeter" />
        </div>
        <div>
          <p className="eyebrow">SmartMeter Console</p>
          <h1>Monitorizare apă, clară și la timp.</h1>
          <p className="lead">
            Datele trimise de ESP32 ajung în server, se salvează în Postgres și apar în dashboard.
          </p>
        </div>
        <div className="signal-strip">
          <span><ShieldCheck size={16} /> API securizat</span>
          <span><Activity size={16} /> citiri active</span>
          <span><BarChart3 size={16} /> raport zilnic</span>
        </div>
      </section>

      <section className="auth-panel" aria-label="Autentificare">
        <div className="panel-heading">
          <p className="eyebrow">{isSignup ? "Cont nou" : "Bine ai revenit"}</p>
          <h2>{isSignup ? "Creează cont" : "Autentificare"}</h2>
        </div>

        <div className="segmented">
          <button
            type="button"
            className={mode === "login" ? "active" : ""}
            onClick={() => setMode("login")}
          >
            Login
          </button>
          <button
            type="button"
            className={mode === "signup" ? "active" : ""}
            onClick={() => setMode("signup")}
          >
            Register
          </button>
        </div>

        <form className="auth-form" onSubmit={submit}>
          {isSignup && (
            <label>
              Nume
              <input
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="Mihai Popescu"
                required
              />
            </label>
          )}
          <label>
            Email
            <input
              type="email"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              placeholder="email@example.com"
              required
            />
          </label>
          <label>
            Parolă
            <input
              type="password"
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              placeholder="Parola ta"
              required
            />
          </label>

          {error && <p className="form-error">{error}</p>}

          <button className="primary-action" type="submit" disabled={loading}>
            {isSignup ? <UserPlus size={18} /> : <ArrowRight size={18} />}
            {loading ? "Se procesează..." : isSignup ? "Creează cont" : "Intră în dashboard"}
          </button>
        </form>
      </section>
    </main>
  );
}

function Dashboard({ session, onLogout }) {
  const [devices, setDevices] = useState([]);
  const [sharedDevices, setSharedDevices] = useState([]);
  const [selectedSecret, setSelectedSecret] = useState("");
  const [daily, setDaily] = useState([]);
  const [latest, setLatest] = useState([]);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [range, setRange] = useState({ start: daysAgoIso(6), end: todayIso() });
  const [deviceForm, setDeviceForm] = useState({ name: "", description: "" });
  const [shareEmail, setShareEmail] = useState("");

  const allDevices = useMemo(
    () => [
      ...devices.map((device) => ({ ...device, scope: "own" })),
      ...sharedDevices.map((device) => ({ ...device, scope: "shared" })),
    ],
    [devices, sharedDevices],
  );

  const selectedDevice = allDevices.find((device) => device.secret === selectedSecret) || null;
  const chart = useMemo(() => buildChart(daily), [daily]);

  const stats = useMemo(() => {
    const today = todayIso();
    const todayTotal = daily
      .filter((row) => row.day === today)
      .reduce((sum, row) => sum + Number(row.total_l || 0), 0);
    const last = latest[0];
    return {
      todayTotal,
      flow: last?.flow_rate || 0,
      total: last?.total_consumption_l || todayTotal,
      lastUpdate: last?.received_at,
    };
  }, [daily, latest]);

  async function loadDevices() {
    const [own, shared] = await Promise.all([
      request("/devices", {}, session.token),
      request("/devices/shared", {}, session.token),
    ]);

    setDevices(own);
    setSharedDevices(shared);

    const combined = [
      ...own.map((device) => ({ ...device, scope: "own" })),
      ...shared.map((device) => ({ ...device, scope: "shared" })),
    ];

    if (!selectedSecret && combined.length > 0) {
      setSelectedSecret(combined[0].secret);
    }
  }

  async function loadReadings(secret = selectedSecret) {
    const params = new URLSearchParams();
    if (secret) params.set("device", secret);
    params.set("start", range.start);
    params.set("end", range.end);

    const dailyRows = await request(`/readings/daily?${params}`, {}, session.token);
    setDaily(dailyRows);

    if (secret) {
      const rows = await request(`/readings?device=${encodeURIComponent(secret)}&limit=12`);
      setLatest(rows);
    } else {
      setLatest([]);
    }
  }

  async function refreshAll() {
    setLoading(true);
    setError("");
    try {
      const healthData = await request("/health");
      setHealth(healthData);
      await loadDevices();
      await loadReadings();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refreshAll();
  }, []);

  useEffect(() => {
    if (allDevices.length === 0 && !selectedSecret) return;
    loadReadings(selectedSecret).catch((err) => setError(err.message));
  }, [selectedSecret, range.start, range.end]);

  useEffect(() => {
    const timer = setInterval(() => {
      request("/health")
        .then(setHealth)
        .catch(() => setHealth(null));
      loadReadings(selectedSecret).catch(() => {});
    }, 15000);
    return () => clearInterval(timer);
  }, [selectedSecret, range.start, range.end]);

  async function createDevice(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      const device = await request(
        "/devices",
        { method: "POST", body: JSON.stringify(deviceForm) },
        session.token,
      );
      setDeviceForm({ name: "", description: "" });
      setNotice("Dispozitiv adăugat.");
      await loadDevices();
      setSelectedSecret(device.secret);
    } catch (err) {
      setError(err.message);
    }
  }

  async function shareDevice(event) {
    event.preventDefault();
    if (!selectedDevice || selectedDevice.scope !== "own" || !shareEmail.trim()) return;

    setError("");
    setNotice("");
    try {
      await request(
        `/devices/${selectedDevice.id}/share`,
        { method: "POST", body: JSON.stringify({ email: shareEmail.trim() }) },
        session.token,
      );
      setShareEmail("");
      setNotice("Dispozitiv partajat.");
    } catch (err) {
      setError(err.message);
    }
  }

  function logout() {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem("token");
    localStorage.removeItem("userName");
    onLogout();
  }

  function copySecret(secret) {
    navigator.clipboard.writeText(secret);
    setNotice("Secret copiat.");
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="product-lockup">
          <img src="/logo.png" alt="" />
          <div>
            <strong>SmartMeter</strong>
            <span>Water console</span>
          </div>
        </div>

        <nav className="nav-list" aria-label="Navigare">
          <a className="active" href="#overview"><BarChart3 size={18} /> Overview</a>
          <a href="#devices"><Settings2 size={18} /> Dispozitive</a>
          <a href="#readings"><Droplets size={18} /> Citiri</a>
        </nav>

        <div className="api-state">
          <span className={health ? "status-dot online" : "status-dot"} />
          <div>
            <strong>{health ? "API online" : "API offline"}</strong>
            <span>Queue: {health?.queue_depth ?? "N/A"}</span>
          </div>
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">Dashboard</p>
            <h1>Bun venit, {session.name}</h1>
          </div>
          <div className="topbar-actions">
            <button className="ghost-button" onClick={refreshAll} disabled={loading}>
              <RefreshCw size={17} />
              Refresh
            </button>
            <button className="ghost-button" onClick={logout}>
              <LogOut size={17} />
              Logout
            </button>
          </div>
        </header>

        {(error || notice) && (
          <div className={error ? "toast error" : "toast"}>
            {error ? error : <><CheckCircle2 size={17} /> {notice}</>}
          </div>
        )}

        <section className="stats-grid" id="overview">
          <Metric icon={<Droplets />} label="Astăzi" value={formatLiters(stats.todayTotal)} tone="teal" />
          <Metric icon={<Gauge />} label="Debit curent" value={`${Number(stats.flow).toFixed(2)} L/min`} tone="green" />
          <Metric icon={<Waves />} label="Total contor" value={formatLiters(stats.total)} tone="amber" />
          <Metric icon={<TimerReset />} label="Ultima citire" value={formatDate(stats.lastUpdate)} tone="coral" />
        </section>

        <section className="content-grid">
          <div className="analytics-panel">
            <div className="section-header">
              <div>
                <p className="eyebrow">Consum</p>
                <h2>{selectedDevice ? selectedDevice.name : "Toate dispozitivele"}</h2>
              </div>
              <div className="filters">
                <input
                  type="date"
                  value={range.start}
                  onChange={(event) => setRange({ ...range, start: event.target.value })}
                />
                <input
                  type="date"
                  value={range.end}
                  onChange={(event) => setRange({ ...range, end: event.target.value })}
                />
              </div>
            </div>

            <DailyChart data={chart} />
          </div>

          <div className="side-panel" id="devices">
            <div className="section-header compact">
              <div>
                <p className="eyebrow">Management</p>
                <h2>Dispozitive</h2>
              </div>
              <span className="count-badge">{allDevices.length}</span>
            </div>

            <div className="device-search">
              <Search size={16} />
              <select
                value={selectedSecret}
                onChange={(event) => setSelectedSecret(event.target.value)}
              >
                <option value="">Toate dispozitivele</option>
                {allDevices.map((device) => (
                  <option key={`${device.scope}-${device.id}`} value={device.secret}>
                    {device.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="device-list">
              {allDevices.length === 0 ? (
                <p className="empty-state">Nu există dispozitive.</p>
              ) : (
                allDevices.map((device) => (
                  <button
                    key={`${device.scope}-${device.id}`}
                    className={`device-row ${selectedSecret === device.secret ? "selected" : ""}`}
                    onClick={() => setSelectedSecret(device.secret)}
                  >
                    <span>
                      <strong>{device.name}</strong>
                      <small>{device.description || (device.scope === "shared" ? "Partajat" : "Personal")}</small>
                    </span>
                    <span className="mini-badge">{device.scope === "shared" ? "shared" : "own"}</span>
                  </button>
                ))
              )}
            </div>

            <form className="inline-form" onSubmit={createDevice}>
              <input
                placeholder="Nume dispozitiv"
                value={deviceForm.name}
                onChange={(event) => setDeviceForm({ ...deviceForm, name: event.target.value })}
                required
              />
              <input
                placeholder="Descriere"
                value={deviceForm.description}
                onChange={(event) => setDeviceForm({ ...deviceForm, description: event.target.value })}
              />
              <button type="submit"><Plus size={17} /> Adaugă</button>
            </form>
          </div>
        </section>

        <section className="lower-grid" id="readings">
          <div className="readings-panel">
            <div className="section-header">
              <div>
                <p className="eyebrow">Live</p>
                <h2>Ultimele citiri</h2>
              </div>
              {selectedDevice && (
                <button className="ghost-button" onClick={() => copySecret(selectedDevice.secret)}>
                  <Copy size={16} />
                  Copiază secret
                </button>
              )}
            </div>

            <div className="readings-table">
              <div className="table-head">
                <span>Ora</span>
                <span>Debit</span>
                <span>Total</span>
                <span>Impulsuri</span>
              </div>
              {latest.length === 0 ? (
                <p className="empty-state">Nu există citiri pentru selecția curentă.</p>
              ) : (
                latest.map((reading) => (
                  <div className="table-row" key={reading.id}>
                    <span>{formatDate(reading.received_at)}</span>
                    <span>{Number(reading.flow_rate).toFixed(2)} L/min</span>
                    <span>{formatLiters(reading.total_consumption_l)}</span>
                    <span>{reading.pulses_per_sec}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="share-panel">
            <div className="section-header compact">
              <div>
                <p className="eyebrow">Acces</p>
                <h2>Partajare</h2>
              </div>
              <Share2 size={20} />
            </div>
            <p className="muted">
              {selectedDevice
                ? `Dispozitiv selectat: ${selectedDevice.name}`
                : "Selectează un dispozitiv personal."}
            </p>
            <form className="inline-form share" onSubmit={shareDevice}>
              <input
                type="email"
                placeholder="email utilizator"
                value={shareEmail}
                disabled={!selectedDevice || selectedDevice.scope !== "own"}
                onChange={(event) => setShareEmail(event.target.value)}
              />
              <button disabled={!selectedDevice || selectedDevice.scope !== "own"} type="submit">
                <Send size={17} />
                Trimite
              </button>
            </form>
          </div>
        </section>
      </section>
    </main>
  );
}

function Metric({ icon, label, value, tone }) {
  return (
    <article className={`metric ${tone}`}>
      <div className="metric-icon">{icon}</div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </article>
  );
}

function DailyChart({ data }) {
  if (data.rows.length === 0) {
    return <div className="chart-empty">Nu există date pentru intervalul selectat.</div>;
  }

  const colors = ["#147770", "#4d7cfe", "#e0a02d", "#df6658", "#7b61b8"];
  const maxTotal = Math.max(...data.rows.map((row) => row.total), 1);
  const yMax = Number((maxTotal * 1.25).toFixed(3));

  return (
    <div className="chart-wrap real-chart" aria-label="Grafic consum zilnic">
      <ResponsiveContainer width="100%" height={330}>
        <BarChart data={data.rows} margin={{ top: 20, right: 18, left: 4, bottom: 8 }}>
          <CartesianGrid stroke="#e8eef0" vertical={false} />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#667688", fontSize: 12, fontWeight: 700 }}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            domain={[0, yMax]}
            tick={{ fill: "#667688", fontSize: 12, fontWeight: 700 }}
            tickFormatter={(value) => `${Number(value).toFixed(2)} L`}
            width={64}
          />
          <Tooltip
            cursor={{ fill: "rgba(20, 119, 112, 0.08)" }}
            formatter={(value, name) => [formatLiters(value), name]}
            labelFormatter={(label) => `Ziua: ${label}`}
            contentStyle={{
              border: "1px solid #dfe7ea",
              borderRadius: 8,
              boxShadow: "0 16px 35px rgba(23, 32, 51, 0.12)",
              fontWeight: 700,
            }}
          />
          <Legend
            iconType="circle"
            wrapperStyle={{ color: "#46586c", fontSize: 12, fontWeight: 800 }}
          />
          {data.series.map((name, index) => (
            <Bar
              key={name}
              dataKey={name}
              name={name}
              stackId="consumption"
              fill={colors[index % colors.length]}
              radius={index === data.series.length - 1 ? [8, 8, 0, 0] : [0, 0, 0, 0]}
              barSize={46}
              maxBarSize={54}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
