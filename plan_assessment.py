"""
Structured assessment (steps 1–3) → metrics + Claude user message.
Mirrors client plan-engine math so the server can feed Claude without a client-built prompt.
"""

from __future__ import annotations

import math
from typing import Literal

from pydantic import BaseModel, Field, field_validator

IN_TO_CM = 2.54
LB_TO_KG = 0.45359237

ACTIVITY_MULT = {
    "sedentary": 1.2,
    "light": 1.375,
    "moderate": 1.55,
    "active": 1.725,
    "very_active": 1.9,
}

MED_LABELS = {
    "diabetes": "Diabetes (any type)",
    "prediabetes": "Prediabetes / insulin resistance",
    "thyroid_disorder": "Thyroid disorder",
    "heart_disease": "Heart disease or stroke history",
    "hypertension": "High blood pressure",
    "high_cholesterol": "High cholesterol / lipids",
    "kidney_disease": "Kidney disease",
    "liver_disease": "Liver disease",
    "mental_health_meds": "Mental health condition (medicated)",
    "eating_disorder_history": "History of eating disorder",
    "pregnancy": "Pregnant",
    "breastfeeding": "Breastfeeding",
    "joint_pain": "Chronic joint or back pain",
    "recent_injury": "Recent injury or surgery (last 6 months)",
}


class MedicalFlagsIn(BaseModel):
    diabetes: bool = False
    prediabetes: bool = False
    thyroid_disorder: bool = False
    heart_disease: bool = False
    hypertension: bool = False
    high_cholesterol: bool = False
    kidney_disease: bool = False
    liver_disease: bool = False
    mental_health_meds: bool = False
    eating_disorder_history: bool = False
    pregnancy: bool = False
    breastfeeding: bool = False
    joint_pain: bool = False
    recent_injury: bool = False


PrimaryGoal = Literal["lose_fat", "build_muscle", "maintain", "performance", "general_health"]
Sex = Literal["male", "female", "other"]
ActivityLevel = Literal["sedentary", "light", "moderate", "active", "very_active"]
DietPattern = Literal["omnivore", "vegetarian", "vegan", "pescatarian", "other"]


class AssessmentIn(BaseModel):
    age: int = Field(ge=16, le=100)
    sex: Sex
    height_ft: float = Field(ge=4, le=8)
    height_inch: float = Field(ge=0, lt=12)
    weight_lb: float = Field(ge=77, le=800)
    waist_in: float | None = Field(default=None, ge=15, le=80)
    body_fat_pct: float | None = Field(default=None, ge=5, le=60)
    activity_level: ActivityLevel
    sleep_hours: float = Field(ge=3, le=14)
    stress_level: int = Field(ge=1, le=5)
    alcohol: str = ""
    smoking: str = ""
    diet_pattern: DietPattern
    allergies: str = ""
    medications: str = ""
    supplements_current: str = ""
    bp_systolic: float | None = Field(default=None, ge=70, le=220)
    bp_diastolic: float | None = Field(default=None, ge=40, le=140)
    resting_hr: float | None = Field(default=None, ge=35, le=120)
    medical_flags: MedicalFlagsIn = Field(default_factory=MedicalFlagsIn)
    medical_notes: str = ""
    fitness_goals: str = Field(min_length=10, max_length=20000)
    primary_goal: PrimaryGoal

    @field_validator("height_ft", "height_inch")
    @classmethod
    def finite_height(cls, v: float) -> float:
        if not math.isfinite(v):
            raise ValueError("must be finite")
        return v


def mifflin_st_jeor_bmr(height_cm: float, weight_kg: float, age: int, sex: Sex) -> float:
    base = 10 * weight_kg + 6.25 * height_cm - 5 * age
    if sex == "female":
        return base - 161
    if sex == "male":
        return base + 5
    return base - 78


def compute_metrics(a: AssessmentIn) -> dict:
    total_in = round((a.height_ft * 12 + a.height_inch) * 10) / 10
    height_cm = round(total_in * IN_TO_CM * 10) / 10
    weight_kg = round(a.weight_lb * LB_TO_KG * 10) / 10
    waist_cm = round(a.waist_in * IN_TO_CM * 10) / 10 if a.waist_in is not None else None

    bmi = weight_kg / ((height_cm / 100) ** 2)
    bmr = mifflin_st_jeor_bmr(height_cm, weight_kg, a.age, a.sex)
    mult = ACTIVITY_MULT.get(a.activity_level, 1.55)
    tdee = bmr * mult

    goal = a.primary_goal
    if goal == "lose_fat":
        calorie_target = tdee * 0.82
    elif goal == "build_muscle":
        calorie_target = tdee * 1.08
    elif goal == "performance":
        calorie_target = tdee * 1.04
    else:
        calorie_target = tdee

    if goal in ("build_muscle", "performance"):
        protein_per_kg = 2.0
    elif goal == "lose_fat":
        protein_per_kg = 1.8
    else:
        protein_per_kg = 1.6
    protein_g = round(protein_per_kg * weight_kg)
    fat_g = round(0.28 * (calorie_target / 9))
    carb_g = max(0, round((calorie_target - protein_g * 4 - fat_g * 9) / 4))

    f = a.medical_flags
    systolic = a.bp_systolic
    cardio_caution = (
        f.heart_disease
        or f.hypertension
        or f.kidney_disease
        or (systolic is not None and systolic > 140)
    )
    strength_caution = f.recent_injury or f.joint_pain or f.pregnancy

    return {
        "height_cm": height_cm,
        "weight_kg": weight_kg,
        "height_total_in": total_in,
        "waist_cm": waist_cm,
        "bmi": round(bmi * 10) / 10,
        "bmr": round(bmr),
        "tdee": round(tdee),
        "calorie_target": round(calorie_target),
        "protein_g": protein_g,
        "fat_g": fat_g,
        "carb_g": carb_g,
        "cardio_caution": cardio_caution,
        "strength_caution": strength_caution,
    }


def _fmt_body_line(a: AssessmentIn, m: dict) -> str:
    inch = a.height_inch
    inch_label = str(round(inch)) if abs(inch - round(inch)) < 1e-6 else str(round(inch * 10) / 10)
    return (
        f"- Height: {a.height_ft} ft {inch_label} in ({m['height_cm']} cm)\n"
        f"- Weight: {a.weight_lb} lb ({m['weight_kg']} kg)"
    )


def _fmt_waist(a: AssessmentIn, m: dict) -> str:
    if a.waist_in is not None and m.get("waist_cm") is not None:
        return f"{a.waist_in} in ({m['waist_cm']} cm)"
    return "not provided"


def build_claude_user_message(a: AssessmentIn, m: dict) -> str:
    med = [MED_LABELS[k] for k, v in a.medical_flags.model_dump().items() if v]

    rough_training = []
    if m["cardio_caution"]:
        rough_training.append(
            "Cardio caution: prefer low-impact, moderate intensity; avoid max efforts "
            "without clearance if heart/BP issues."
        )
    else:
        rough_training.append(
            "Cardio: generally 2–4 moderate sessions/week tolerated unless contradicted."
        )
    if m["strength_caution"]:
        rough_training.append(
            "Strength caution: controlled ranges, machines OK, pain-free ROM; prioritize form."
        )
    else:
        rough_training.append(
            "Strength: full-body or split 3–4×/week with compounds + accessories is reasonable."
        )

    return f"""You are generating a personalized plan for an Operation Life user. All inputs below were submitted through the structured assessment (health metrics, medical history, goals). Use your reasoning to synthesize a cohesive, in-depth program—not generic boilerplate.

## Part 1 — Demographics & anthropometrics
- Age: {a.age}
- Sex (for energy equations): {a.sex}
{_fmt_body_line(a, m)}
- Waist (optional): {_fmt_waist(a, m)}
- Body fat % (optional): {a.body_fat_pct if a.body_fat_pct is not None else "not provided"}

## Part 2 — Lifestyle
- Non-exercise activity level: {a.activity_level}
- Sleep (hours/night): {a.sleep_hours}
- Stress (1–5): {a.stress_level}
- Alcohol: {a.alcohol or "not stated"}
- Smoking/vaping: {a.smoking or "not stated"}

## Part 3 — Diet context
- Pattern: {a.diet_pattern}
- Allergies/intolerances: {a.allergies or "none stated"}
- Medications: {a.medications or "none stated"}
- Supplements already in use: {a.supplements_current or "none stated"}

## Part 4 — Vitals (optional)
- BP: {f"{a.bp_systolic}/{a.bp_diastolic}" if a.bp_systolic and a.bp_diastolic else "not provided"}
- Resting HR: {a.resting_hr if a.resting_hr is not None else "not provided"}

## Part 5 — Medical history (checked flags)
{chr(10).join(f"- {x}" for x in med) if med else "- none checked"}

## Part 6 — Other medical context
{a.medical_notes or "none"}

## Part 7 — Goals
- Primary goal category: {a.primary_goal}
- User’s own words:
{a.fitness_goals}

## Part 8 — Server-computed estimates (calibration only; adjust if inconsistent with clinical reality)
- BMI ~{m["bmi"]}
- BMR ~{m["bmr"]} kcal/day; TDEE ~{m["tdee"]} kcal/day (activity multiplier for {a.activity_level})
- Starting calorie target ~{m["calorie_target"]} kcal/day (aligned with primary goal)
- Macro starting points: protein ~{m["protein_g"]} g/day, fat ~{m["fat_g"]} g, carbs ~{m["carb_g"]} g
- Rough training cautions from flags: {"; ".join(rough_training)}

## Your task (reason from ALL of the above)
Produce an **in-depth, individualized** plan. Tie training volume, exercise selection, and nutrition directly to their goals, equipment assumptions (state assumptions), schedule flexibility, and medical flags. Be specific: sessions per week, exercise names, sets/reps or duration, RPE or rep targets, progression rules, deload or adjustment triggers, warm-up structure, and cardio placement.

Nutrition: daily structure (meals/snacks), macro emphasis, example foods fitting their dietary pattern and allergies, hydration, fiber, peri-workout fueling, and how to adjust calories/macros after 2–3 weeks of weight trend. Include practical grocery or meal-prep angles.

Supplements: conservative, evidence-tiered; note interactions with conditions/meds; avoid hype.

Safety: explicit red flags, when to stop training, and when medical or dietitian sign-off is required.

The next message block specifies the exact JSON keys you must return."""
