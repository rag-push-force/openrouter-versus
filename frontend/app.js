const OPENROUTER_MODELS_API = "/api/v1/models";
const percentiles = ["p50", "p75", "p90", "p95", "p99"];

let allModels = [];
let activeEndpoints = [];
let selectedPercentile = "p95";

const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");
const telemetryNotice = document.getElementById("telemetryNotice");
const modelFilterEl = document.getElementById("modelFilter");
const modelSelect = document.getElementById("modelSelect");
const providerASelect = document.getElementById("providerASelect");
const providerBSelect = document.getElementById("providerBSelect");

const tunerContainer = document.getElementById("tunerContainer");
const sliderConfigs = [
  { id: "inputTokens", label: "Avg Input Tokens", valId: "inputVal", min: 100, max: 8000, step: 100, val: 1000, fmt: v => Number(v).toLocaleString() },
  { id: "outputTokens", label: "Avg Output Tokens", valId: "outputVal", min: 50, max: 4000, step: 50, val: 500, fmt: v => Number(v).toLocaleString() },
  { id: "waitPenalty", label: "Wait / Infra Penalty", valId: "penaltyVal", min: 0, max: 100, step: 5, val: 25, fmt: v => "$" + v + " / hr" }
];

sliderConfigs.forEach(cfg => {
  const wrap = document.createElement("div");
  wrap.className = "tuner-item";
  const lbl = document.createElement("label");
  lbl.innerHTML = cfg.label + ' <span id="' + cfg.valId + '">' + cfg.fmt(cfg.val) + '</span>';
  const inp = document.createElement("input");
  inp.type = "range";
  inp.id = cfg.id;
  inp.min = cfg.min;
  inp.max = cfg.max;
  inp.step = cfg.step;
  inp.value = cfg.val;
  inp.addEventListener("input", runComparison);
  wrap.appendChild(lbl);
  wrap.appendChild(inp);
  tunerContainer.appendChild(wrap);
});

const inputTokensEl = document.getElementById("inputTokens");
const outputTokensEl = document.getElementById("outputTokens");
const waitPenaltyEl = document.getElementById("waitPenalty");

function setStatus(state, message) {
  statusDot.className = "status-dot " + state;
  statusText.textContent = message;
}

function showNotice(msg) {
  if (!msg) {
    telemetryNotice.style.display = "none";
    return;
  }
  telemetryNotice.textContent = msg;
  telemetryNotice.style.display = "block";
}

async function fetchModels() {
  try {
    setStatus("", "Fetching live model catalog...");
    const res = await fetch(OPENROUTER_MODELS_API);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const json = await res.json();

    allModels = (json.data || []).sort((a, b) => a.name.localeCompare(b.name));
    setStatus("connected", "Connected • " + allModels.length + " live models");
    renderModelOptions(allModels);

    if (allModels.length > 0) {
      const defaultIdx = allModels.findIndex(m =>
        m.id.includes("deepseek") || m.id.includes("llama-3.3-70b")
      );
      modelSelect.selectedIndex = defaultIdx >= 0 ? defaultIdx : 0;
      await fetchModelEndpoints(modelSelect.value);
    }
  } catch (err) {
    setStatus("error", "Failed to load OpenRouter catalog");
    showNotice("Could not reach OpenRouter API: " + err.message);
  }
}

function renderModelOptions(models) {
  modelSelect.innerHTML = "";
  models.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m.id;
    opt.textContent = m.name + " (" + m.id + ")";
    modelSelect.appendChild(opt);
  });
}

async function fetchModelEndpoints(modelId) {
  if (!modelId) return;
  showNotice("");
  providerASelect.innerHTML = "<option>Loading providers...</option>";
  providerBSelect.innerHTML = "<option>Loading providers...</option>";

  try {
    const res = await fetch(OPENROUTER_MODELS_API + "/" + modelId + "/endpoints");
    if (!res.ok) throw new Error("HTTP " + res.status);
    const json = await res.json();
    const rawEndpoints = (json.data && json.data.endpoints) ? json.data.endpoints : [];

    if (rawEndpoints.length < 2) {
      activeEndpoints = [];
      showNotice('"' + modelId + '" currently has fewer than 2 active providers on OpenRouter. Pick another model to compare competitors.');
      providerASelect.innerHTML = "<option>Only " + rawEndpoints.length + " provider available</option>";
      providerBSelect.innerHTML = "<option>Need at least 2 providers</option>";
      document.getElementById("matrixGrid").innerHTML = "";
      return;
    }

    const hasLiveLatency = rawEndpoints.some(ep => ep.latency_last_30m && ep.latency_last_30m.p50 !== null);
    if (!hasLiveLatency) {
      showNotice("Warning: OpenRouter returned null for p50–p99 telemetry. Check that OPENROUTER_API_KEY is set in your .env file and restart server.py.");
    }

    activeEndpoints = rawEndpoints.map((ep, idx) => normalizeEndpoint(ep, idx));
    populateProviderDropdowns();
  } catch (err) {
    showNotice("Unable to load endpoints for " + modelId + ": " + err.message);
  }
}

function normalizeEndpoint(ep, idx) {
  const promptPricePer1M = parseFloat((ep.pricing && ep.pricing.prompt) || 0) * 1000000;
  const completionPricePer1M = parseFloat((ep.pricing && ep.pricing.completion) || 0) * 1000000;

  const latStats = ep.latency_last_30m || {};
  const tpsStats = ep.throughput_last_30m || {};

  const metrics = {
    p50: {
      latencyMs: latStats.p50 != null ? latStats.p50 : null,
      tps: tpsStats.p50 != null ? tpsStats.p50 : null
    },
    p75: {
      latencyMs: latStats.p75 != null ? latStats.p75 : null,
      tps: tpsStats.p75 != null ? tpsStats.p75 : null
    },
    p90: {
      latencyMs: latStats.p90 != null ? latStats.p90 : null,
      tps: tpsStats.p90 != null ? tpsStats.p90 : null
    },
    p95: {
      latencyMs: latStats.p95 != null ? latStats.p95 : null,
      tps: tpsStats.p95 != null ? tpsStats.p95 : null
    },
    p99: {
      latencyMs: latStats.p99 != null ? latStats.p99 : null,
      tps: tpsStats.p99 != null ? tpsStats.p99 : null
    }
  };

  return {
    id: (ep.provider_name || "provider") + "-" + idx,
    name: ep.provider_name || ep.name || ("Provider " + (idx + 1)),
    inputRate: promptPricePer1M,
    outputRate: completionPricePer1M,
    metrics: metrics
  };
}

function populateProviderDropdowns() {
  providerASelect.innerHTML = "";
  providerBSelect.innerHTML = "";

  activeEndpoints.forEach((ep, idx) => {
    const label = ep.name + " ($" + ep.inputRate.toFixed(2) + " in / $" + ep.outputRate.toFixed(2) + " out)";
    providerASelect.add(new Option(label, idx));
    providerBSelect.add(new Option(label, idx));
  });

  providerASelect.selectedIndex = 0;
  providerBSelect.selectedIndex = activeEndpoints.length > 1 ? 1 : 0;
  runComparison();
}

function calculateProviderMetrics(provider, pKey, inTok, outTok, penaltyPerHour) {
  const totalTok = inTok + outTok;
  const rawCostPer1M = ((inTok * provider.inputRate) + (outTok * provider.outputRate)) / totalTok;

  const m = provider.metrics[pKey];
  if (m.latencyMs === null || m.tps === null) {
    return {
      rawCostPer1M: rawCostPer1M,
      effectiveCostPer1M: rawCostPer1M,
      latencyMs: null,
      tps: null
    };
  }

  const ttftSec = m.latencyMs / 1000;
  const genSec = outTok / Math.max(0.1, m.tps);
  const totalReqSec = ttftSec + genSec;

  const requestsPer1M = 1000000 / totalTok;
  const totalWaitHoursPer1M = (totalReqSec * requestsPer1M) / 3600;
  const waitPenaltyCostPer1M = totalWaitHoursPer1M * penaltyPerHour;

  return {
    rawCostPer1M: rawCostPer1M,
    effectiveCostPer1M: rawCostPer1M + waitPenaltyCostPer1M,
    latencyMs: Math.round(m.latencyMs),
    tps: Math.round(m.tps * 10) / 10
  };
}

function runComparison() {
  if (activeEndpoints.length < 2) return;

  const provA = activeEndpoints[Number(providerASelect.value)];
  const provB = activeEndpoints[Number(providerBSelect.value)];
  if (!provA || !provB) return;

  const inTok = Number(inputTokensEl.value);
  const outTok = Number(outputTokensEl.value);
  const penalty = Number(waitPenaltyEl.value);

  document.getElementById("inputVal").textContent = inTok.toLocaleString();
  document.getElementById("outputVal").textContent = outTok.toLocaleString();
  document.getElementById("penaltyVal").textContent = "$" + penalty + " / hr";

  const activeA = calculateProviderMetrics(provA, selectedPercentile, inTok, outTok, penalty);
  const activeB = calculateProviderMetrics(provB, selectedPercentile, inTok, outTok, penalty);

  const stickerCheaper = activeA.rawCostPer1M <= activeB.rawCostPer1M
    ? { p: provA, m: activeA, other: activeB }
    : { p: provB, m: activeB, other: activeA };

  const stickerDiffPct = stickerCheaper.other.rawCostPer1M > 0
    ? (((stickerCheaper.other.rawCostPer1M - stickerCheaper.m.rawCostPer1M) / stickerCheaper.other.rawCostPer1M) * 100).toFixed(1)
    : "0.0";

  document.getElementById("stickerWinnerName").textContent = stickerCheaper.p.name;
  document.getElementById("stickerWinnerPrice").innerHTML = "$" + stickerCheaper.m.rawCostPer1M.toFixed(3) + " <small>/ 1M blended tokens</small>";
  document.getElementById("stickerInsight").innerHTML = "<strong>" + stickerDiffPct + "% cheaper</strong> on advertised token pricing before latency & throughput delays.";

  const realCheaper = activeA.effectiveCostPer1M <= activeB.effectiveCostPer1M
    ? { p: provA, m: activeA, other: activeB }
    : { p: provB, m: activeB, other: activeA };

  const realSavingsPct = realCheaper.other.effectiveCostPer1M > 0
    ? (((realCheaper.other.effectiveCostPer1M - realCheaper.m.effectiveCostPer1M) / realCheaper.other.effectiveCostPer1M) * 100).toFixed(1)
    : "0.0";

  document.getElementById("realWinnerLabel").textContent = "🏆 Real-World Winner (At " + selectedPercentile.toUpperCase() + " Load)";
  document.getElementById("realWinnerName").textContent = realCheaper.p.name;
  document.getElementById("realWinnerPrice").innerHTML = "$" + realCheaper.m.effectiveCostPer1M.toFixed(3) + " <small>/ 1M effective tokens</small>";

  if (activeA.latencyMs === null || activeB.latencyMs === null) {
    document.getElementById("realInsight").innerHTML = "Check OPENROUTER_API_KEY in .env to factor live P50–P99 latency & throughput.";
  } else {
    const tpsAdvPct = realCheaper.other.tps > 0
      ? (((realCheaper.m.tps - realCheaper.other.tps) / realCheaper.other.tps) * 100).toFixed(0)
      : "0";
    const speedLabel = tpsAdvPct >= 0 ? ("+" + tpsAdvPct + "% faster") : (tpsAdvPct + "% slower");
    document.getElementById("realInsight").innerHTML = "Saves <strong>" + realSavingsPct + "%</strong> in effective cost (" + speedLabel + " throughput at " + selectedPercentile.toUpperCase() + ").";
  }

  const grid = document.getElementById("matrixGrid");
  const headers = [
    "Percentile",
    "Latency (TTFT) & % Diff",
    "Throughput & % Diff",
    provA.name + " Effective / 1M",
    provB.name + " Effective / 1M",
    "Tier Winner"
  ];

  grid.innerHTML = headers.map(h => '<div class="grid-cell grid-head">' + h + '</div>').join("");

  percentiles.forEach((pKey) => {
    const resA = calculateProviderMetrics(provA, pKey, inTok, outTok, penalty);
    const resB = calculateProviderMetrics(provB, pKey, inTok, outTok, penalty);

    let latText = "N/A (Key required)";
    let tpsText = "N/A (Key required)";

    if (resA.latencyMs !== null && resB.latencyMs !== null) {
      const latDiffPct = resB.latencyMs > 0
        ? (((resA.latencyMs - resB.latencyMs) / resB.latencyMs) * 100).toFixed(0)
        : 0;
      const latBadge = latDiffPct <= 0
        ? '<span class="delta-pos">(' + latDiffPct + '% faster A)</span>'
        : '<span class="delta-neg">(+' + latDiffPct + '% slower A)</span>';
      latText = resA.latencyMs + "ms vs " + resB.latencyMs + "ms " + latBadge;

      const tpsDiffPct = resB.tps > 0
        ? (((resA.tps - resB.tps) / resB.tps) * 100).toFixed(0)
        : 0;
      const tpsBadge = tpsDiffPct >= 0
        ? '<span class="delta-pos">(+' + tpsDiffPct + '% A)</span>'
        : '<span class="delta-neg">(' + tpsDiffPct + '% A)</span>';
      tpsText = resA.tps + " t/s vs " + resB.tps + " t/s " + tpsBadge;
    }

    const tierWinner = resA.effectiveCostPer1M <= resB.effectiveCostPer1M ? provA.name : provB.name;
    const hl = pKey === selectedPercentile ? " highlight-cell" : "";

    const rowCells = [
      '<strong>' + pKey.toUpperCase() + '</strong>',
      latText,
      tpsText,
      "$" + resA.effectiveCostPer1M.toFixed(3),
      "$" + resB.effectiveCostPer1M.toFixed(3),
      '<span class="delta-pos">' + tierWinner + '</span>'
    ];

    grid.innerHTML += rowCells.map(c => '<div class="grid-cell' + hl + '">' + c + '</div>').join("");
  });
}

modelFilterEl.addEventListener("input", () => {
  const q = modelFilterEl.value.toLowerCase().trim();
  const filtered = allModels.filter(m =>
    m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)
  );
  renderModelOptions(filtered);
  if (filtered.length > 0) {
    fetchModelEndpoints(filtered[0].id);
  }
});

modelSelect.addEventListener("change", () => fetchModelEndpoints(modelSelect.value));
providerASelect.addEventListener("change", runComparison);
providerBSelect.addEventListener("change", runComparison);

document.querySelectorAll(".p-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".p-tab").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    selectedPercentile = btn.dataset.p;
    runComparison();
  });
});

fetchModels();
