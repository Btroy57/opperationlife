const input = document.getElementById("peptide-query");
const modelSelect = document.getElementById("peptide-model");
const btnSearch = document.getElementById("peptide-search");
const hint = document.getElementById("peptide-hint");
const errEl = document.getElementById("peptide-error");
const loading = document.getElementById("peptide-loading");
const resultWrap = document.getElementById("peptide-result");
const queryDisplay = document.getElementById("peptide-query-display");
const elSummary = document.getElementById("peptide-summary");
const elUses = document.getElementById("peptide-uses");
const elSafety = document.getElementById("peptide-safety");

async function renderMarkdown(el, text) {
  const { marked } = await import("https://esm.sh/marked@12");
  el.innerHTML = marked.parse(text || "");
}

async function checkHealth() {
  if (!hint) return;
  hint.textContent = "";
  hint.classList.remove("hint-ok", "hint-warn");
  try {
    const res = await fetch("/api/health", { method: "GET" });
    if (!res.ok) throw new Error("bad status");
    const data = await res.json();
    if (data.anthropic_configured) {
      hint.textContent =
        "Server is ready. Claude will return an educational summary and uses context.";
      hint.classList.add("hint-ok");
    } else {
      hint.textContent =
        "Server is running but ANTHROPIC_API_KEY is not set. Export your key and restart the server to use lookup.";
      hint.classList.add("hint-warn");
    }
  } catch {
    hint.textContent =
      "Connect to the Operation Life server (python server.py) with ANTHROPIC_API_KEY set.";
    hint.classList.add("hint-warn");
  }
}

function hideResult() {
  resultWrap.hidden = true;
  errEl.hidden = true;
  errEl.textContent = "";
  elSummary.innerHTML = "";
  elUses.innerHTML = "";
  elSafety.innerHTML = "";
}

btnSearch?.addEventListener("click", async () => {
  const peptide_name = input?.value?.trim() || "";
  if (peptide_name.length < 2) {
    errEl.textContent = "Enter at least 2 characters.";
    errEl.hidden = false;
    return;
  }

  const model = modelSelect?.value || "claude-3-5-sonnet-20241022";

  hideResult();
  loading.hidden = false;
  btnSearch.disabled = true;

  try {
    const res = await fetch("/api/peptide-lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, peptide_name }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      let detail = res.statusText;
      if (typeof body.detail === "string") detail = body.detail;
      else if (Array.isArray(body.detail)) {
        detail = body.detail
          .map((d) => (d && typeof d.msg === "string" ? d.msg : ""))
          .filter(Boolean)
          .join(" ");
      } else if (body.detail != null) detail = JSON.stringify(body.detail);
      throw new Error(detail || "Request failed");
    }

    queryDisplay.textContent = `Query: “${body.peptide_query}” · ${body.model_used}`;
    await renderMarkdown(elSummary, body.summary);
    await renderMarkdown(elUses, body.uses);
    await renderMarkdown(elSafety, body.safety_notes);
    resultWrap.hidden = false;
    resultWrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (e) {
    errEl.textContent =
      e instanceof Error
        ? e.message
        : "Lookup failed. Is the server running with ANTHROPIC_API_KEY?";
    errEl.hidden = false;
  } finally {
    loading.hidden = true;
    btnSearch.disabled = false;
  }
});

input?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    btnSearch?.click();
  }
});

checkHealth();
