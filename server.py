"""
Serve Operation Life and POST /api/generate-plan (Claude).

Set ANTHROPIC_API_KEY in the environment, then run:
  pip install -r requirements.txt
  python server.py

Open http://127.0.0.1:8000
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
- "human_summary": string — 2–4 short paragraphs in warm, plain language; explain the approach and what matters for this person.
- "workout_plan": string — markdown with ## headings and bullet lists; weekly structure, exercises, sets/reps or time, progression, rest.
- "nutrition_plan": string — markdown; calories/macros if appropriate, meal ideas, hydration, alignment with dietary pattern and allergies.
- "supplements": string — markdown or short paragraph; evidence-aware, conservative; note interactions.
- "safety_notes": string — when to stop and see a clinician; contraindications.

Education only — not medical advice. Be conservative with medical conditions.
"""

SYSTEM = """You are an expert strength coach and nutrition educator (not a substitute for licensed medical care or individualized dietitian care).
You reason from the user's metrics, goals, and medical flags. Prioritize safety; recommend medical clearance when appropriate.
Output must be valid JSON only as specified in the user message."""


class GeneratePlanBody(BaseModel):
    model: str = Field(
        default="claude-3-5-sonnet-20241022",
        description="Anthropic model id",
    )
    context_prompt: str = Field(..., min_length=50)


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

    user_text = body.context_prompt.strip() + "\n" + JSON_INSTRUCTION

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


@app.get("/")
def read_index():
    return FileResponse(BASE_DIR / "index.html")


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
