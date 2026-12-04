"""Pack NoBluff's unchanged import structure and Vite build for a Python function."""
import base64
import io
from shutil import copyfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parent.parent
hosting = root / "hosted"
output = root / "production-package"
output.mkdir(exist_ok=True)

buffer = io.BytesIO()
with ZipFile(buffer, "w", ZIP_DEFLATED) as bundle:
    backend = root / "backend/src"
    for path in sorted((backend / "nobluff").rglob("*.py")):
        bundle.write(path, path.relative_to(backend))
    bundle.write(hosting / "hosted_app.py", "hosted_app.py")
    for path in sorted((root / "frontend/dist").rglob("*")):
        if path.is_file():
            bundle.write(path, Path("frontend") / path.relative_to(root / "frontend/dist"))
    for path in sorted((root / "examples/end-to-end").glob("*-output.*")):
        bundle.write(path, Path("recordings") / path.name)

output.joinpath("workspace_bundle.py").write_text(
    '"""Build artifact generated from hosted/build.py."""\n'
    + "PAYLOAD = " + repr(base64.b64encode(buffer.getvalue())) + "\n",
    encoding="utf-8",
)
copyfile(hosting / "entrypoint.py", output / "app.py")
output.joinpath("requirements.txt").write_text(
    "fastapi>=0.143,<1\nhttpx>=0.27,<1\nuvicorn>=0.30,<1\n",
    encoding="utf-8",
)
