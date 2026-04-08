"""
Serve Operation Life: static pages, POST /api/generate-plan (structured assessment → Claude),
POST /api/peptide-lookup.

Set ANTHROPIC_API_KEY in the environment, then run:
  pip install -r requirements.txt
  python server.py

Open http://127.0.0.1:8000 (landing) · /app (assessment) · /peptides (peptide lookup)
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

from anthropic import Anthropic
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from plan_assessment import AssessmentIn, build_claude_user_message, compute_metrics

BASE_DIR = Path(__file__).resolve().parent

ALLOWED_MODELS = {
    "claude-3-5-sonnet-20241022": "Claude 3.5 Sonnet (recommended)",
    "claude-3-5-haiku-20241022": "Claude 3.5 Haiku (faster)",
    "claude-sonnet-4-20250514": "Claude Sonnet 4",
}

JSON_INSTRUCTION = """
---
OUTPUT FORMAT (critical):
Return ONLY valid JSON (no markdown code fences, no text before or after) with exactly these keys:
- "human_summary": string — markdown OK; 3–5 short paragraphs in warm, plain language. Explain your overall strategy, how training/nutrition connect to their stated goals, and key tradeoffs you made given their flags.
- "workout_plan": string — markdown with ## and ### headings and bullet lists. Be **in-depth**: at least a full week (prefer 2-week microcycle or week A/B) with each session named (e.g. Day 1 — Lower strength). For each lift or block specify exercises, sets, reps or time, rest, target RPE or reps-in-reserve, warmup notes, and alternatives if limited equipment. Include progression rules (when to add load/reps), deload or back-off guidance, and where cardio fits. Explicitly respect medical/injury cautions from the profile.
- "nutrition_plan": string — markdown; **in-depth** daily eating structure (meals + snacks), calorie level if appropriate, protein/fat/carb emphasis, example foods and portion heuristics aligned with dietary pattern and allergies, hydration, fiber, peri-workout fueling, and how to adjust after 2–3 weeks using weight/tape/performance trends. Address sleep/stress only where it affects adherence.
- "supplements": string — markdown; tier into "often reasonable", "optional/context-dependent", and "avoid or discuss with clinician first"; note evidence quality and medication/condition interactions; no hype or proprietary blends.
- "safety_notes": string — markdown; contraindications, red-flag symptoms, pregnancy/breastfeeding if relevant, when to stop training, and mandatory clinician or dietitian involvement.

Education only — not medical advice. Be conservative with medical conditions; never contradict urgent care needs.
"""

SYSTEM = """You are an expert strength coach, nutrition educator, and careful reasoner (not a substitute for licensed medical care or registered dietitian care).
You receive a structured Operation Life assessment: demographics, lifestyle, diet context, vitals, medical flags, free-text goals, and server-side energy/macronutrient estimates for calibration.
Synthesize one coherent program: training, nutrition, and supplements must cross-reference the same person—no generic templates. Show reasoning through specificity (exercise selection, volume, progression, meal structure, adjustments).
Prioritize safety; recommend medical clearance when appropriate. Output must be valid JSON only as specified in the user message."""

PEPTIDE_JSON_INSTRUCTION = """
---
OUTPUT FORMAT (critical):
Return ONLY valid JSON (no markdown code fences, no text before or after) with exactly these keys:
- "summary": string — markdown OK; 2–4 short paragraphs in plain language: what class of molecule it is, high-level mechanism or target pathway if known, and important context (e.g. research vs approved drug, naming confusion).
- "uses": string — markdown with ## headings and bullet lists; educational only: research domains, approved clinical uses where they exist (jurisdiction-aware caveats), historical or investigational contexts. Do NOT give dosing, protocols, administration steps, sourcing, or "how to use" guidance.
- "safety_notes": string — markdown or short paragraphs: legal/regulatory variability, need for licensed supervision where applicable, pregnancy/contraindications at a high level, and clear statement that this is not medical advice.

If the name is ambiguous or unknown, say so in summary and keep uses/safety conservative. Never instruct on obtaining, preparing, or self-administering peptides.
"""

PEPTIDE_SYSTEM = """You are a biomedical science educator. You provide reference-style, educational information about peptides and proteins used in research or medicine.
You are NOT providing medical advice, prescribing, or facilitating non-prescribed use. Do not give doses, cycles, reconstitution, injection instructions, sourcing, or encouragement to use research chemicals on humans.
Regulatory status differs by country; many peptides are investigational, prescription-only, or not approved for consumer use. Be accurate, cautious, and clear about uncertainty.
Output must be valid JSON only as specified in the user message."""


class GeneratePlanBody(BaseModel):
    model: str = Field(
        default="claude-3-5-sonnet-20241022",
        description="Anthropic model id",
    )
    assessment: AssessmentIn = Field(
        ...,
        description="Steps 1–3: health metrics, medical history, goals",
    )


class PeptideLookupBody(BaseModel):
    model: str = Field(
        default="claude-3-5-sonnet-20241022",
        description="Anthropic model id",
    )
    peptide_name: str = Field(..., min_length=2, max_length=200)


app = FastAPI(title="Operation Life API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "anthropic_configured": bool(os.environ.get("ANTHROPIC_API_KEY")),
    }


def extract_json_object(text: str) -> dict:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```\s*$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start >= 0 and end > start:
            return json.loads(text[start : end + 1])
        raise


@app.post("/api/generate-plan")
def generate_plan(body: GeneratePlanBody):
    if body.model not in ALLOWED_MODELS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported model. Use one of: {', '.join(ALLOWED_MODELS)}",
        )
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        raise HTTPException(
            status_code=503,
            detail="Server missing ANTHROPIC_API_KEY. Export it and restart the server.",
        )

    metrics = compute_metrics(body.assessment)
    user_text = (
        build_claude_user_message(body.assessment, metrics) + "\n" + JSON_INSTRUCTION
    )

    client = Anthropic(api_key=key)
    try:
        msg = client.messages.create(
            model=body.model,
            max_tokens=8192,
            system=SYSTEM,
            messages=[{"role": "user", "content": user_text}],
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e)) from e

    raw = ""
    for block in msg.content:
        if block.type == "text":
            raw = block.text
            break
    if not raw:
        raise HTTPException(status_code=502, detail="Empty model response")

    try:
        data = extract_json_object(raw)
    except (json.JSONDecodeError, AttributeError, IndexError) as e:
        raise HTTPException(
            status_code=502,
            detail=f"Model did not return valid JSON: {e!s}. Raw (truncated): {raw[:800]}",
        ) from e

    required = (
        "human_summary",
        "workout_plan",
        "nutrition_plan",
        "supplements",
        "safety_notes",
    )
    for k in required:
        if k not in data:
            raise HTTPException(
                status_code=502,
                detail=f"JSON missing key: {k}",
            )
        if not isinstance(data[k], str):
            raise HTTPException(
                status_code=502,
                detail=f"JSON key {k} must be a string",
            )

    return {
        "model_used": body.model,
        "human_summary": data["human_summary"],
        "workout_plan": data["workout_plan"],
        "nutrition_plan": data["nutrition_plan"],
        "supplements": data["supplements"],
        "safety_notes": data["safety_notes"],
    }


@app.post("/api/peptide-lookup")
def peptide_lookup(body: PeptideLookupBody):
    if body.model not in ALLOWED_MODELS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported model. Use one of: {', '.join(ALLOWED_MODELS)}",
        )
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        raise HTTPException(
            status_code=503,
            detail="Server missing ANTHROPIC_API_KEY. Export it and restart the server.",
        )

    name = body.peptide_name.strip()
    user_text = (
        f'The user searched for reference information about this peptide name '
        f'(common name, acronym, or informal name): "{name}"\n\n'
        "Respond with educational reference content only.\n"
        + PEPTIDE_JSON_INSTRUCTION
    )

    client = Anthropic(api_key=key)
    try:
        msg = client.messages.create(
            model=body.model,
            max_tokens=4096,
            system=PEPTIDE_SYSTEM,
            messages=[{"role": "user", "content": user_text}],
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e)) from e

    raw = ""
    for block in msg.content:
        if block.type == "text":
            raw = block.text
            break
    if not raw:
        raise HTTPException(status_code=502, detail="Empty model response")

    try:
        data = extract_json_object(raw)
    except (json.JSONDecodeError, AttributeError, IndexError) as e:
        raise HTTPException(
            status_code=502,
            detail=f"Model did not return valid JSON: {e!s}. Raw (truncated): {raw[:800]}",
        ) from e

    required = ("summary", "uses", "safety_notes")
    for k in required:
        if k not in data:
            raise HTTPException(
                status_code=502,
                detail=f"JSON missing key: {k}",
            )
        if not isinstance(data[k], str):
            raise HTTPException(
                status_code=502,
                detail=f"JSON key {k} must be a string",
            )

    return {
        "model_used": body.model,
        "peptide_query": name,
        "summary": data["summary"],
        "uses": data["uses"],
        "safety_notes": data["safety_notes"],
    }


@app.get("/")
def read_landing():
    return FileResponse(BASE_DIR / "landing.html")


@app.get("/app")
def read_app():
    return FileResponse(BASE_DIR / "app.html")


@app.get("/peptides")
def read_peptides():
    return FileResponse(BASE_DIR / "peptides.html")


app.mount(
    "/css",
    StaticFiles(directory=str(BASE_DIR / "css")),
    name="css",
)
app.mount(
    "/js",
    StaticFiles(directory=str(BASE_DIR / "js")),
    name="js",
)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("server:app", host="127.0.0.1", port=8000, reload=True)
