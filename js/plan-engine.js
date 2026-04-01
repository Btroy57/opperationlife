/**
 * Evidence-based estimates + structured prompt for AI (e.g. Claude Sonnet).
 * Not medical advice — informational only.
 */

/**
 * @typedef {Object} UserProfile
 * @property {number} age
 * @property {'male'|'female'|'other'} sex
 * @property {number} heightCm
 * @property {number} weightKg
 * @property {number|null} [heightFt] user-entered feet
 * @property {number|null} [heightInch] inches within foot (0–11.9)
 * @property {number|null} [heightTotalIn] total height in inches (computed)
 * @property {number|null} [weightLb] user-entered pounds
 * @property {number|null} [waistIn] user-entered inches
 * @property {number|null} [waistCm]
 * @property {number|null} [bodyFatPct]
 * @property {'sedentary'|'light'|'moderate'|'active'|'very_active'} activityLevel
 * @property {number} sleepHours
 * @property {number} stressLevel
 * @property {string} alcohol
 * @property {string} smoking
 * @property {'omnivore'|'vegetarian'|'vegan'|'pescatarian'|'other'} dietPattern
 * @property {string} allergies
 * @property {string} medications
 * @property {string} supplementsCurrent
 * @property {number|null} [bpSystolic]
 * @property {number|null} [bpDiastolic]
 * @property {number|null} [restingHr]
 * @property {Object} medicalFlags
 * @property {string} medicalNotes
 * @property {string} fitnessGoals
 * @property {'lose_fat'|'build_muscle'|'maintain'|'performance'|'general_health'} primaryGoal
 */

/** @param {number} heightCm @param {number} weightKg @param {number} age @param {'male'|'female'|'other'} sex */
export function mifflinStJeorBmr(heightCm, weightKg, age, sex) {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  if (sex === "female") return base - 161;
  if (sex === "male") return base + 5;
  return base - 78;
}

const ACTIVITY = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

export function tdeeFromBmr(bmr, activityKey) {
  const m = ACTIVITY[activityKey] ?? ACTIVITY.moderate;
  return bmr * m;
}

function bmi(weightKg, heightCm) {
  const m = heightCm / 100;
  return weightKg / (m * m);
}

/** @param {UserProfile} profile */
export function buildLocalPlan(profile) {
  const h = profile.heightCm;
  const w = profile.weightKg;
  const age = profile.age;
  const sex = profile.sex;

  const bmr = mifflinStJeorBmr(h, w, age, sex);
  const tdee = tdeeFromBmr(bmr, profile.activityLevel);
  let calorieTarget = tdee;
  const goal = profile.primaryGoal;

  if (goal === "lose_fat") calorieTarget = tdee * 0.82;
  else if (goal === "build_muscle") calorieTarget = tdee * 1.08;
  else if (goal === "performance") calorieTarget = tdee * 1.04;
  else calorieTarget = tdee;

  const proteinPerKg =
    goal === "build_muscle" || goal === "performance"
      ? 2
      : goal === "lose_fat"
        ? 1.8
        : 1.6;
  const proteinG = Math.round(proteinPerKg * w);
  const fatG = Math.round(0.28 * (calorieTarget / 9));
  const carbG = Math.round((calorieTarget - proteinG * 4 - fatG * 9) / 4);

  const bmiVal = bmi(w, h);
  const flags = profile.medicalFlags;

  const systolic = profile.bpSystolic;
  const cardioCaution =
    flags.heart_disease ||
    flags.hypertension ||
    flags.kidney_disease ||
    (typeof systolic === "number" && systolic > 140);

  const strengthCaution =
    flags.recent_injury || flags.joint_pain || flags.pregnancy;

  let workout = [];
  if (cardioCaution) {
    workout.push(
      "Cardio: start with low-impact walking or cycling 20–30 min most days; avoid max-effort intervals until cleared by a clinician if you have heart or uncontrolled BP issues."
    );
  } else {
    workout.push(
      "Cardio: 2–4 sessions/week moderate intensity (e.g. brisk walk, bike, elliptical) 25–40 min, or intervals 1×/week if you tolerate them well."
    );
  }

  if (strengthCaution) {
    workout.push(
      "Strength: full-body 2×/week, machine or controlled free weights, pain-free range; prioritize form over load."
    );
  } else {
    workout.push(
      "Strength: full-body or upper/lower 3–4×/week; compound lifts + accessories; progressive overload when form is solid."
    );
  }

  if (goal === "build_muscle") {
    workout.push("Bias volume toward muscle groups you want to grow; keep 1–2 reps in reserve on most sets.");
  }
  if (goal === "lose_fat") {
    workout.push("Keep steps consistent (e.g. daily movement target); maintain strength training to preserve lean mass.");
  }
  if (goal === "performance") {
    workout.push("Add skill or sport-specific work after a base of strength and conditioning; periodize intensity around key sessions.");
  }
  if (goal === "general_health") {
    workout.push("Aim for sustainable consistency: mostly Zone 2-style cardio plus 2 strength sessions weekly if time is limited.");
  }

  let diet = [];
  diet.push(
    `Calorie target (estimate): ~${Math.round(calorieTarget)} kcal/day (from TDEE ~${Math.round(tdee)}). Adjust after 2–3 weeks of weight trend.`
  );
  diet.push(
    `Protein ~${proteinG} g/day; fats ~${fatG} g; carbs fill remaining (~${Math.max(0, carbG)} g) — flex if you prefer higher fat or carb.`
  );
  if (flags.diabetes || flags.prediabetes) {
    diet.push("Favor fiber-rich carbs, consistent meal timing; pair carbs with protein/fat; discuss carb targets with your clinician or dietitian.");
  }
  if (profile.dietPattern === "vegan" || profile.dietPattern === "vegetarian") {
    diet.push("Ensure B12, iron, zinc, omega-3 sources (algae oil); consider legumes + grains for complete protein spread across the day.");
  }

  let supplements = [
    "Vitamin D3 if sun exposure is low (common; dose with clinician if unsure).",
    "Creatine monohydrate 3–5 g/day is well-studied for strength/power if kidneys are healthy and your clinician agrees.",
  ];
  if (flags.pregnancy) {
    supplements = [
      "Pregnancy: use only prenatal and supplements approved by your OB — do not self-prescribe herbs or high-dose vitamins.",
    ];
  }

  return {
    bmi: Math.round(bmiVal * 10) / 10,
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
    calorieTarget: Math.round(calorieTarget),
    macros: { proteinG, fatG, carbG: Math.max(0, carbG) },
    dietLines: diet,
    workoutLines: workout,
    supplementLines: supplements,
    warnings: collectWarnings(profile),
  };
}

function collectWarnings(profile) {
  const w = [];
  w.push("Operation Life provides education, not diagnosis or treatment. Consult a physician before major diet or exercise changes.");
  if (profile.medicalFlags.eating_disorder_history) {
    w.push("History of eating disorder: avoid aggressive deficits; work with a licensed clinician or dietitian for nutrition plans.");
  }
  if (profile.medicalFlags.pregnancy) {
    w.push("Pregnancy/breastfeeding: all training and supplements must be cleared by your obstetric provider.");
  }
  if (
    profile.medicalFlags.heart_disease ||
    profile.medicalFlags.kidney_disease ||
    profile.medicalFlags.liver_disease
  ) {
    w.push("Serious medical conditions present: individualized medical clearance is essential.");
  }
  return w;
}

/**
 * Full prompt for Claude / Sonnet — paste into chat for tailored diet + workout + supplement reasoning.
 * @param {UserProfile} profile
 * @param {ReturnType<typeof buildLocalPlan>} local
 */
const MED_LABELS = {
  diabetes: "Diabetes (any type)",
  prediabetes: "Prediabetes / insulin resistance",
  thyroid_disorder: "Thyroid disorder",
  heart_disease: "Heart disease or stroke history",
  hypertension: "High blood pressure",
  high_cholesterol: "High cholesterol / lipids",
  kidney_disease: "Kidney disease",
  liver_disease: "Liver disease",
  mental_health_meds: "Mental health condition (medicated)",
  eating_disorder_history: "History of eating disorder",
  pregnancy: "Pregnant",
  breastfeeding: "Breastfeeding",
  joint_pain: "Chronic joint or back pain",
  recent_injury: "Recent injury or surgery (last 6 months)",
};

function fmtBodyLine(profile) {
  const wl = profile.weightLb;
  const hc = profile.heightCm;
  const wk = profile.weightKg;
  const ft = profile.heightFt;
  const inch = profile.heightInch;
  if (ft != null && inch != null && wl != null) {
    const inchLabel =
      Math.abs(inch - Math.round(inch)) < 1e-6
        ? String(Math.round(inch))
        : (Math.round(inch * 10) / 10).toString();
    return `- Height: ${ft} ft ${inchLabel} in (${hc} cm)\n- Weight: ${wl} lb (${wk} kg)`;
  }
  return `- Height: ${hc} cm\n- Weight: ${wk} kg`;
}

function fmtWaist(profile) {
  if (profile.waistIn != null && profile.waistCm != null) {
    return `${profile.waistIn} in (${profile.waistCm} cm)`;
  }
  if (profile.waistCm != null) return `${profile.waistCm} cm`;
  return "not provided";
}

export function buildSonnetPrompt(profile, local) {
  const med = Object.entries(profile.medicalFlags)
    .filter(([, v]) => v)
    .map(([k]) => MED_LABELS[k] || k);

  return `You are a careful health and fitness assistant. The user is building a plan in "Operation Life" (education only; not a substitute for medical care). Use sound exercise physiology and nutrition principles; flag when medical supervision is required.

## User profile (structured)

**Demographics & anthropometrics**
- Age: ${profile.age}
- Sex (for BMR estimate): ${profile.sex}
${fmtBodyLine(profile)}
- Waist (optional): ${fmtWaist(profile)}
- Body fat % (optional): ${profile.bodyFatPct ?? "not provided"}

**Lifestyle**
- Activity level: ${profile.activityLevel}
- Sleep (hours/night): ${profile.sleepHours}
- Stress (1–5): ${profile.stressLevel}
- Alcohol: ${profile.alcohol}
- Smoking: ${profile.smoking}

**Diet**
- Pattern: ${profile.dietPattern}
- Allergies/intolerances: ${profile.allergies || "none stated"}
- Current medications: ${profile.medications || "none stated"}
- Current supplements: ${profile.supplementsCurrent || "none stated"}

**Vitals (optional)**
- BP: ${profile.bpSystolic && profile.bpDiastolic ? `${profile.bpSystolic}/${profile.bpDiastolic}` : "not provided"}
- Resting HR: ${profile.restingHr ?? "not provided"}

**Medical history (checked)**
${med.length ? med.map((m) => `- ${m}`).join("\n") : "- none checked"}

**Other medical notes**
${profile.medicalNotes || "none"}

**Fitness goals (user’s own words)**
${profile.fitnessGoals}

**Rough automated estimates (for your calibration; may be wrong)**
- BMI ~${local.bmi}; BMR ~${local.bmr} kcal; TDEE ~${local.tdee} kcal; suggested calorie target ~${local.calorieTarget} kcal.

## Your task

1. Tailor a **weekly workout plan** (sessions, focus, progression, rest) that respects contraindications and the user’s goals.
2. Tailor a **nutrition plan** (calories if appropriate, protein emphasis, meal ideas, hydration) aligned with goals and dietary pattern.
3. Suggest **supplements** only as optional, evidence-aware additions — avoid hype; note interactions with conditions/meds.
4. Explicitly list **red flags** or when they must see a clinician.

Write clearly with headings and bullet points. Be conservative where data is uncertain.`;
}
