"""Stateless public demo for NoBluff's recorded investigations."""
import json
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles

HERE = Path(__file__).parent
REPORTS = HERE / "site" / "recordings"
CASES = frozenset({"unicode", "contradicted", "inconclusive"})

app = FastAPI(title="NoBluff Demo")


def report_file(case: str, extension: str) -> Path:
    if case not in CASES:
        raise HTTPException(404, "Report not found.")
    return REPORTS / f"{case}-output.{extension}"


@app.get("/api/health")
def health():
    return {"status": "ok", "mode": "recorded", "verification": False}


@app.get("/api/analyses/{case}")
def analysis(case: str):
    return json.loads(report_file(case, "json").read_text(encoding="utf-8"))


@app.get("/api/analyses/{case}/export")
def export_analysis(case: str, format: Literal["json", "markdown"] = "json"):
    extension = "json" if format == "json" else "md"
    return Response(
        content=report_file(case, extension).read_bytes(),
        media_type="application/json" if format == "json" else "text/markdown",
        headers={"Content-Disposition": f'attachment; filename="nobluff-{case}.{extension}"'},
    )


app.mount("/", StaticFiles(directory=HERE / "site", html=True), name="frontend")
