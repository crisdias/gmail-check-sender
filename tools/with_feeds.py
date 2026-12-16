"""Cria uma cópia local da extensão para consultar um servidor HTTPS próprio."""
import argparse
import json
import re
import shutil
from pathlib import Path


def build(host):
    if not re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", host) or len(host)>253:
        raise ValueError("Informe somente um nome DNS, sem esquema, porta ou caminho")
    root = Path(__file__).resolve().parents[1]
    target = root / "build-local"
    target.mkdir(exist_ok=True)
    for source in (root / "extension").iterdir():
        if source.suffix in (".js", ".html", ".css", ".png"):
            shutil.copyfile(source, target / source.name)
    manifest = json.loads((root / "extension" / "manifest.json").read_text())
    manifest["permissions"].append("alarms")
    manifest["host_permissions"] = [f"https://{host}/*"]
    policies = manifest["content_security_policy"]
    policies["extension_pages"] = policies["extension_pages"].replace(
        "connect-src 'none';", f"connect-src https://{host}/v1/feeds.json;"
    )
    (target / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False)+"\n")
    print("Carregue a pasta build-local no navegador.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host", help="Nome DNS do seu servidor de listas")
    build(parser.parse_args().host.lower())
