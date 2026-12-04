# NoBluff resume demo

This FastAPI deployment serves the built React interface and recorded
investigation reports from the existing NoBluff synthetic fixtures. It
supports pinned source excerpts, the recorded Docker comparison, and JSON
and Markdown downloads. Live GitHub investigation and Docker execution
are available in the original local project.

## Run locally

```sh
python -m pip install -r requirements.txt
python -m uvicorn app:app
```

## Deploy

From this directory, use `npx vercel@latest --prod` with a Vercel Hobby account.
For a Git-based import, select this branch and set `deploy/resume` as the project
root. The frontend and API share one origin. No environment variables are required.
