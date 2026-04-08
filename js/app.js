import { buildLocalPlan, buildSonnetPrompt } from "./plan-engine.js";

const LB_TO_KG = 0.45359237;
const IN_TO_CM = 2.54;

const STORAGE_KEY = "operation-life-wizard-draft";

const form = document.getElementById("life-form");
const btnNext = document.getElementById("btn-next");
const btnBack = document.getElementById("btn-back");
const steps = [...document.querySelectorAll(".wizard-step")];
const dots = [...document.querySelectorAll(".step-dot")];
const validationError = document.getElementById("validation-error");
const localPlanEl = document.getElementById("local-plan");
const sonnetPromptEl = document.getElementById("sonnet-prompt");
const copyPromptBtn = document.getElementById("copy-prompt");
const copyDoneBtn = document.getElementById("copy-done");

const serverHint = document.getElementById("server-hint");
const aiModel = document.getElementById("ai-model");
const btnGenerate = document.getElementById("btn-generate");
const btnDownload = document.getElementById("btn-download");
const aiLoading = document.getElementById("ai-loading");
const aiError = document.getElementById("ai-error");
const aiResult = document.getElementById("ai-result");
const aiSummary = document.getElementById("ai-summary");
const aiWorkout = document.getElementById("ai-workout");
const aiNutrition = document.getElementById("ai-nutrition");
const aiSupplements = document.getElementById("ai-supplements");
const aiSafety = document.getElementById("ai-safety");

let currentStep = 1;
/** @type {null | { model_used: string, human_summary: string, workout_plan: string, nutrition_plan: string, supplements: string, safety_notes: string }} */
let lastPlan = null;

function showStep(n) {
  currentStep = n;
  steps.forEach((el) => {
    const s = Number(el.dataset.step);
    const active = s === n;
    el.hidden = !active;
    el.classList.toggle("is-hidden", !active);
  });
  dots.forEach((d) => {
    const s = Number(d.dataset.step);
    d.classList.toggle("is-active", s === n);
    d.classList.toggle("is-done", s < n);
  });

  btnBack.hidden = n === 1;
  btnNext.textContent = n === 4 ? "—" : "Continue";
  btnNext.style.visibility = n === 4 ? "hidden" : "visible";
  btnNext.disabled = n === 4;

  if (n === 4) {
    renderResults();
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeForm()));
  } catch {
    /* ignore */
  }
}

function serializeForm() {
  const data = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === "checkbox") {
      data[el.name] = el.checked;
    } else if (el.type !== "submit" && el.type !== "button") {
      data[el.name] = el.value;
    }
  }
  return data;
}

function loadDraft() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    for (const el of form.elements) {
      if (!el.name || el.disabled) continue;
      if (!Object.prototype.hasOwnProperty.call(data, el.name)) continue;
      const val = data[el.name];
      if (el.type === "checkbox") {
        el.checked = Boolean(val);
      } else if (el.type !== "submit" && el.type !== "button") {
        el.value = val;
      }
    }
  } catch {
    /* ignore */
  }
}

function parseProfile() {
  const fd = new FormData(form);

  const num = (name) => {
    const v = fd.get(name);
    if (v === null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const str = (name) => {
    const v = fd.get(name);
    return typeof v === "string" ? v.trim() : "";
  };

  const medicalFlags = {
    diabetes: fd.get("med_diabetes") === "on",
    prediabetes: fd.get("med_prediabetes") === "on",
    thyroid_disorder: fd.get("med_thyroid_disorder") === "on",
    heart_disease: fd.get("med_heart_disease") === "on",
    hypertension: fd.get("med_hypertension") === "on",
    high_cholesterol: fd.get("med_high_cholesterol") === "on",
    kidney_disease: fd.get("med_kidney_disease") === "on",
    liver_disease: fd.get("med_liver_disease") === "on",
    mental_health_meds: fd.get("med_mental_health_meds") === "on",
    eating_disorder_history: fd.get("med_eating_disorder_history") === "on",
    pregnancy: fd.get("med_pregnancy") === "on",
    breastfeeding: fd.get("med_breastfeeding") === "on",
    joint_pain: fd.get("med_joint_pain") === "on",
    recent_injury: fd.get("med_recent_injury") === "on",
  };

  const sexRaw = str("sex");
  const heightFt = num("heightFt");
  const heightInch = num("heightInch");
  const weightLb = num("weightLb");
  const waistIn = num("waistIn");
  let heightTotalIn = null;
  if (heightFt != null && heightInch != null) {
    heightTotalIn = Math.round((heightFt * 12 + heightInch) * 10) / 10;
  }
  const heightCm =
    heightTotalIn != null
      ? Math.round(heightTotalIn * IN_TO_CM * 10) / 10
      : null;
  const weightKg =
    weightLb != null ? Math.round(weightLb * LB_TO_KG * 10) / 10 : null;
  const waistCm =
    waistIn != null ? Math.round(waistIn * IN_TO_CM * 10) / 10 : null;

  return {
    age: num("age"),
    sex: /** @type {'male'|'female'|'other'} */ (
      sexRaw === "male" || sexRaw === "female" || sexRaw === "other"
        ? sexRaw
        : "other"
    ),
    heightFt,
    heightInch,
    heightTotalIn,
    weightLb,
    waistIn,
    heightCm,
    weightKg,
    waistCm,
    bodyFatPct: num("bodyFatPct"),
    activityLevel:
      /** @type {'sedentary'|'light'|'moderate'|'active'|'very_active'} */ (
        str("activityLevel") || "moderate"
      ),
    sleepHours: num("sleepHours") ?? 7,
    stressLevel: num("stressLevel") ?? 3,
    alcohol: str("alcohol") || "none",
    smoking: str("smoking") || "no",
    dietPattern:
      /** @type {'omnivore'|'vegetarian'|'vegan'|'pescatarian'|'other'} */ (
        str("dietPattern") || "omnivore"
      ),
    allergies: str("allergies"),
    medications: str("medications"),
    supplementsCurrent: str("supplementsCurrent"),
    bpSystolic: num("bpSystolic"),
    bpDiastolic: num("bpDiastolic"),
    restingHr: num("restingHr"),
    medicalFlags,
    medicalNotes: str("medicalNotes"),
    fitnessGoals: str("fitnessGoals"),
    primaryGoal:
      /** @type {'lose_fat'|'build_muscle'|'maintain'|'performance'|'general_health'} */ (
        str("primaryGoal") || "general_health"
      ),
  };
}

/** @param {ReturnType<typeof parseProfile>} p */
function profileToAssessment(p) {
  if (p.age == null) throw new Error("Missing age.");
  if (p.heightFt == null || p.heightInch == null) {
    throw new Error("Missing height.");
  }
  if (p.weightLb == null) throw new Error("Missing weight.");
  return {
    age: p.age,
    sex: p.sex,
    height_ft: p.heightFt,
    height_inch: p.heightInch,
    weight_lb: p.weightLb,
    waist_in: p.waistIn,
    body_fat_pct: p.bodyFatPct,
    activity_level: p.activityLevel,
    sleep_hours: p.sleepHours,
    stress_level: p.stressLevel,
    alcohol: p.alcohol || "",
    smoking: p.smoking || "",
    diet_pattern: p.dietPattern,
    allergies: p.allergies || "",
    medications: p.medications || "",
    supplements_current: p.supplementsCurrent || "",
    bp_systolic: p.bpSystolic,
    bp_diastolic: p.bpDiastolic,
    resting_hr: p.restingHr,
    medical_flags: { ...p.medicalFlags },
    medical_notes: p.medicalNotes || "",
    fitness_goals: p.fitnessGoals || "",
    primary_goal: p.primaryGoal,
  };
}

/** @param {unknown} body @param {Response} res */
function formatApiError(body, res) {
  if (body && typeof body === "object" && "detail" in body) {
    const d = /** @type {{ detail: unknown }} */ (body).detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d)) {
      return d
        .map((item) => {
          if (typeof item === "string") return item;
          if (item && typeof item === "object" && "msg" in item) {
            const loc = Array.isArray(item.loc) ? item.loc.join(".") : "";
            const msg = String(item.msg);
            return loc ? `${loc}: ${msg}` : msg;
          }
          return "";
        })
        .filter(Boolean)
        .join("; ");
    }
    if (d != null) return JSON.stringify(d);
  }
  return res.statusText || "Request failed";
}

function validateStep(step) {
  if (step === 1) {
    const p = parseProfile();
    if (!p.age || p.age < 16) return "Please enter a valid age (16+).";
    const sexEl = form.querySelector('[name="sex"]');
    if (!sexEl || !sexEl.value) return "Please select sex for the energy estimate.";
    if (p.heightFt == null || p.heightFt < 4 || p.heightFt > 8) {
      return "Please enter feet between 4 and 8.";
    }
    if (p.heightInch == null || p.heightInch < 0 || p.heightInch >= 12) {
      return "Inches must be from 0 to 11.9.";
    }
    if (
      p.heightTotalIn == null ||
      p.heightTotalIn < 48 ||
      p.heightTotalIn > 96
    ) {
      return "Overall height must be between 4 ft and 8 ft (48–96 in).";
    }
    if (p.weightLb == null || p.weightLb < 77 || p.weightLb > 800) {
      return "Please enter weight between 77 and 800 lb.";
    }
    if (!p.activityLevel) return "Please select activity level.";
    if (p.sleepHours == null || p.sleepHours < 3) return "Please enter sleep hours.";
    if (!p.dietPattern) return "Please select an eating pattern.";
    return null;
  }
  if (step === 2) return null;
  if (step === 3) {
    const p = parseProfile();
    if (!p.primaryGoal) return "Please select a primary goal.";
    if (!p.fitnessGoals || p.fitnessGoals.length < 10) {
      return "Please describe your goals in at least a sentence or two.";
    }
    return null;
  }
  return null;
}

async function checkServerHealth() {
  if (!serverHint) return;
  try {
    const res = await fetch("/api/health", { method: "GET" });
    if (!res.ok) throw new Error("bad status");
    const data = await res.json();
    if (data.anthropic_configured) {
      serverHint.textContent =
        "Server is ready. Steps 1–3 are sent to the backend; Claude produces your full training, diet, and supplement plan.";
      serverHint.classList.remove("hint-warn");
      serverHint.classList.add("hint-ok");
    } else {
      serverHint.textContent =
        "Server is running but ANTHROPIC_API_KEY is not set. Export your key and restart the server, or use “Manual: copy prompt” below.";
      serverHint.classList.add("hint-warn");
      serverHint.classList.remove("hint-ok");
    }
  } catch {
    serverHint.textContent =
      "AI generation needs the Operation Life server: run `python server.py` in this folder (see requirements.txt), set ANTHROPIC_API_KEY, then open http://127.0.0.1:8000 — or copy the prompt manually below.";
    serverHint.classList.add("hint-warn");
    serverHint.classList.remove("hint-ok");
  }
}

function resetAiOutput() {
  lastPlan = null;
  aiError.hidden = true;
  aiResult.hidden = true;
  btnDownload.hidden = true;
  aiLoading.hidden = true;
  [aiSummary, aiWorkout, aiNutrition, aiSupplements, aiSafety].forEach((el) => {
    el.innerHTML = "";
  });
}

function renderResults() {
  validationError.hidden = true;
  resetAiOutput();

  const p = parseProfile();
  const err = validateStep(3);
  if (err) {
    validationError.textContent = err;
    validationError.hidden = false;
    localPlanEl.hidden = true;
    sonnetPromptEl.value = "";
    return;
  }

  let local;
  try {
    local = buildLocalPlan(p);
  } catch {
    validationError.textContent =
      "Could not compute estimates. Check numbers and try again.";
    validationError.hidden = false;
    localPlanEl.hidden = true;
    sonnetPromptEl.value = "";
    return;
  }

  localPlanEl.hidden = false;
  const hStr =
    p.heightFt != null && p.heightInch != null
      ? `${p.heightFt} ft ${p.heightInch} in`
      : "";
  const wl = p.weightLb != null ? p.weightLb : "";
  document.getElementById("stat-list").innerHTML = `
    <li><strong>Body</strong>: ${hStr} · ${wl} lb (used for estimates)</li>
    <li><strong>BMI</strong> (informational): ~${local.bmi}</li>
    <li><strong>BMR</strong> ~${local.bmr} kcal/day</li>
    <li><strong>TDEE</strong> ~${local.tdee} kcal/day (estimate)</li>
    <li><strong>Calorie target</strong> ~${local.calorieTarget} kcal/day (starter)</li>
    <li><strong>Protein</strong> ~${local.macros.proteinG} g · <strong>Fat</strong> ~${local.macros.fatG} g · <strong>Carbs</strong> ~${local.macros.carbG} g</li>
  `;

  const fillList = (id, lines) => {
    const ul = document.getElementById(id);
    ul.innerHTML = lines.map((x) => `<li>${escapeHtml(x)}</li>`).join("");
  };

  fillList("diet-list", local.dietLines);
  fillList("workout-list", local.workoutLines);
  fillList("supp-list", local.supplementLines);
  fillList("warn-list", local.warnings);

  const prompt = buildSonnetPrompt(p, local);
  sonnetPromptEl.value = prompt;

  copyDoneBtn.hidden = true;
  checkServerHealth();
}

async function renderMarkdown(el, text) {
  const { marked } = await import("https://esm.sh/marked@12");
  el.innerHTML = marked.parse(text || "");
}

async function displayAiPlan(data) {
  await renderMarkdown(aiSummary, data.human_summary);
  await renderMarkdown(aiWorkout, data.workout_plan);
  await renderMarkdown(aiNutrition, data.nutrition_plan);
  await renderMarkdown(aiSupplements, data.supplements);
  await renderMarkdown(aiSafety, data.safety_notes);
  aiResult.hidden = false;
  btnDownload.hidden = false;
}

btnGenerate?.addEventListener("click", async () => {
  const err = validateStep(3);
  if (err) {
    aiError.textContent = err;
    aiError.hidden = false;
    return;
  }

  const p = parseProfile();
  let assessment;
  try {
    assessment = profileToAssessment(p);
  } catch (e) {
    aiError.textContent =
      e instanceof Error ? e.message : "Could not build assessment payload.";
    aiError.hidden = false;
    return;
  }

  const model = aiModel?.value || "claude-3-5-sonnet-20241022";

  aiError.hidden = true;
  aiLoading.hidden = false;
  btnGenerate.disabled = true;
  aiResult.hidden = true;
  btnDownload.hidden = true;

  try {
    const res = await fetch("/api/generate-plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        assessment,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(formatApiError(body, res));
    }
    lastPlan = body;
    await displayAiPlan(body);
  } catch (e) {
    aiError.textContent =
      e instanceof Error
        ? e.message
        : "Could not generate plan. Is the server running with ANTHROPIC_API_KEY?";
    aiError.hidden = false;
  } finally {
    aiLoading.hidden = true;
    btnGenerate.disabled = false;
  }
});

btnDownload?.addEventListener("click", () => {
  if (!lastPlan) return;
  const d = new Date();
  const stamp = d.toISOString().slice(0, 10);
  const title = "# Operation Life — your plan\n\n";
  const meta = `*Generated ${d.toLocaleString()} · ${lastPlan.model_used}*\n\n---\n\n`;
  const doc =
    title +
    meta +
    "## Summary for you\n\n" +
    lastPlan.human_summary +
    "\n\n## Workout plan\n\n" +
    lastPlan.workout_plan +
    "\n\n## Nutrition & eating plan\n\n" +
    lastPlan.nutrition_plan +
    "\n\n## Supplements\n\n" +
    lastPlan.supplements +
    "\n\n## Safety\n\n" +
    lastPlan.safety_notes +
    "\n";

  const blob = new Blob([doc], { type: "text/markdown;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `operation-life-plan-${stamp}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
});

function escapeHtml(s) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

btnNext.addEventListener("click", () => {
  const err = validateStep(currentStep);
  if (err) {
    validationError.textContent = err;
    validationError.hidden = false;
    validationError.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return;
  }
  validationError.hidden = true;
  if (currentStep < 4) {
    showStep(currentStep + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
});

btnBack.addEventListener("click", () => {
  if (currentStep > 1) {
    showStep(currentStep - 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
});

copyPromptBtn.addEventListener("click", async () => {
  const text = sonnetPromptEl.value;
  try {
    await navigator.clipboard.writeText(text);
    copyDoneBtn.hidden = false;
    setTimeout(() => {
      copyDoneBtn.hidden = true;
    }, 2000);
  } catch {
    sonnetPromptEl.select();
    document.execCommand("copy");
    copyDoneBtn.hidden = false;
  }
});

form.addEventListener("submit", (e) => e.preventDefault());

loadDraft();
showStep(1);
