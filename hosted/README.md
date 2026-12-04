# NoBluff on Vercel

Build the original React UI with its hosted API adapter, then package it with
the original FastAPI source review pipeline.

```sh
npm --prefix frontend ci
VITE_HOSTED_WORKSPACE=1 npm --prefix frontend run build
python3 hosted/build.py
```

Deploy the files generated in `production-package` as a Vercel Python project.
The private deployment repository can contain just that package and its
Vercel project configuration.

The hosted workspace reads public GitHub pull requests and pinned sources.
Reports and connected repositories are saved by the browser. The hosted
model uses Vercel AI Gateway OIDC. If the gateway refuses a request, the
same pipeline retrieves source citations and marks those claims unverified.
The original local workspace handles approved Docker runs.
