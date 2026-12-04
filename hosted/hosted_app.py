"""Public Vercel entry point for NoBluff's original source review pipeline."""
import os
import re
from pathlib import Path

from fastapi import FastAPI, HTTPException, Path as RoutePath, Query, Request
from fastapi.responses import Response
from pydantic import ValidationError

from nobluff.api import APIAnalysisRequest, BodyLimitMiddleware
from nobluff.github import GitHub, GitHubError

FREE_MODEL = "recursive/flint-v1.1"
GATEWAY = "https://ai-gateway.vercel.sh/v1/chat/completions"
MIME = {".html": "text/html", ".js": "text/javascript", ".css": "text/css"}
CASES = frozenset({"unicode", "contradicted", "inconclusive"})


def repo_name(value: str) -> str:
    try:
        url = APIAnalysisRequest.github_repository_only(value.strip())
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return url.removeprefix("https://github.com/")


def github_call(method, *args):
    try:
        return method(*args)
    except GitHubError as exc:
        raise HTTPException(exc.status, str(exc)) from exc
    except (AttributeError, KeyError, TypeError) as exc:
        raise HTTPException(502, "GitHub returned incomplete metadata.") from exc


def archive_download(body: bytes, extension: str, name: str):
    return Response(
        body,
        media_type="application/json" if extension == "json" else "text/markdown",
        headers={"Content-Disposition": f'attachment; filename="{name}.{extension}"'},
    )


def create_hosted_app(bundle, *, runner, github=None):
    app = FastAPI(title="NoBluff", telemetry={"logs": False})
    app.add_middleware(BodyLimitMiddleware)
    github = github or GitHub()
    assets = frozenset(bundle.namelist())

    @app.get("/api/health")
    def health(request: Request):
        model_available = bool(os.environ.get("VERCEL_OIDC_TOKEN") or request.headers.get("x-vercel-oidc-token"))
        return {
            "status": "ok",
            "scope": "source_review",
            "model": FREE_MODEL,
            "model_readiness": "not_checked" if model_available else "error",
            "repository_loading": True,
            "evidence_assessment": model_available,
            "verification": False,
        }

    @app.get("/api/live/repository")
    def repository(repository: str = Query(min_length=1, max_length=250)):
        name = repo_name(repository)
        data = github_call(github.repository, name)
        full_name = data["full_name"]
        return {
            "id": data["id"], "full_name": full_name,
            "url": "https://github.com/" + full_name,
            "default_branch": data["default_branch"],
        }

    @app.get("/api/live/{owner}/{repo}/pulls")
    def pulls(owner: str, repo: str, page: int = Query(1, ge=1, le=1000)):
        return github_call(github.pulls, repo_name(f"{owner}/{repo}"), page)

    @app.get("/api/live/{owner}/{repo}/pulls/{number}")
    def pull(owner: str, repo: str, number: int = RoutePath(ge=1)):
        return github_call(github.pull, repo_name(f"{owner}/{repo}"), number)

    @app.post("/api/live/{owner}/{repo}/pulls/{number}/review")
    def review_pull(request: Request, owner: str, repo: str, number: int = RoutePath(ge=1)):
        name = repo_name(f"{owner}/{repo}")
        pr = github_call(github.pull, name, number)
        comparison = github_call(github.comparison, name, pr)
        try:
            review = APIAnalysisRequest(
                repository=name,
                revision=comparison["original_revision"],
                comparison_revision=comparison["head_revision"],
                source_revision=comparison["head_revision"],
                source_repository=pr["head_repository"],
                report_text=(pr["title"] + "\n\n" + pr["body"])[:12000],
            )
        except ValidationError as exc:
            raise HTTPException(422, "The pull request could not be prepared for review.") from exc
        result = runner(request, review)
        result["context"] = {
            "pr_number": number, "title": pr["title"], "url": pr["url"],
            "head_sha": pr["head_sha"], "head_repository": pr["head_repository"],
            "base_tip_sha": pr["base_sha"], "comparison_basis": comparison["comparison_basis"],
            "files": comparison["files"], "diff_note": comparison["diff_note"],
        }
        return result

    @app.post("/api/live/review")
    def review_text(request: Request, review: APIAnalysisRequest):
        return runner(request, review)

    @app.get("/api/analyses/{case}")
    def example(case: str):
        if case not in CASES:
            raise HTTPException(404, "Report not found.")
        return Response(bundle.read(f"recordings/{case}-output.json"), media_type="application/json")

    @app.get("/api/analyses/{case}/export")
    def export_example(case: str, format: str = Query("json", pattern="^(json|markdown)$")):
        if case not in CASES:
            raise HTTPException(404, "Report not found.")
        extension = "json" if format == "json" else "md"
        return archive_download(bundle.read(f"recordings/{case}-output.{extension}"), extension, f"nobluff-{case}")

    @app.get("/")
    def home():
        return Response(bundle.read("frontend/index.html"), media_type="text/html")

    @app.get("/assets/{name}")
    def asset(name: str):
        member = f"frontend/assets/{name}"
        if member not in assets or not re.fullmatch(r"[A-Za-z0-9_.-]+", name):
            raise HTTPException(404)
        return Response(
            bundle.read(member), media_type=MIME[Path(name).suffix],
            headers={"Cache-Control": "public, max-age=31536000, immutable"},
        )

    return app
