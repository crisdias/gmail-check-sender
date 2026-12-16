"""Gera ZIP instalável e prévia estática usando somente arquivos do projeto."""
from pathlib import Path
import shutil
import zipfile
root = Path(__file__).resolve().parents[1]
out = root / "dist"
out.mkdir(exist_ok=True)
for f in (root / "preview").iterdir():
    if f.is_file():
        shutil.copyfile(f, out / f.name)
with zipfile.ZipFile(out / "remetente.zip", "w", zipfile.ZIP_DEFLATED) as archive:
    for f in sorted((root / "extension").iterdir()):
        if f.suffix not in {".js", ".png", ".html", ".css", ".json"}:
            continue
        archive.write(f, f.name)
        if f.name in ("48.png", "engine.js", "view.js"):
            shutil.copyfile(f, out / f.name)
