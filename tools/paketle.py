#!/usr/bin/env python3
"""Lens eklentisini SketchUp'ın kurabileceği .rbz dosyasına paketler.

Kullanım:  python tools/paketle.py   ->  dist/lens_render_<sürüm>.rbz
"""
import pathlib
import re
import zipfile

root = pathlib.Path(__file__).resolve().parent.parent
src = root / "sketchup"
version = re.search(r"VERSION = '([^']+)'", (src / "000_lens_render.rb").read_text(encoding="utf-8")).group(1)
out = root / "dist" / f"lens_render_{version}.rbz"
out.parent.mkdir(exist_ok=True)

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    z.write(src / "000_lens_render.rb", "000_lens_render.rb")
    for f in sorted((src / "lens_render").rglob("*")):
        rel = f.relative_to(src / "lens_render").as_posix()
        # Günlükler, deneme ekran görüntüleri ve hız testi dosyaları pakete girmez.
        if not f.is_file() or rel.startswith(("veri/", "env-ekran/")) or rel.startswith("hiz_testi"):
            continue
        z.write(f, f.relative_to(src).as_posix())

print(out)
