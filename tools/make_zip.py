# 포털 업로드용 ZIP 생성 (index.html 이 ZIP 최상단): python tools/make_zip.py → dist/lantern-keeper-web.zip
import pathlib, zipfile
root = pathlib.Path(__file__).resolve().parent.parent
out = root / "dist" / "lantern-keeper-web.zip"
out.parent.mkdir(exist_ok=True)
files = [root / "index.html", root / "style.css", *sorted((root / "src").glob("*.js"))]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in files:
        z.write(f, f.relative_to(root).as_posix())
print(out.relative_to(root).as_posix(), out.stat().st_size // 1024, "KB,", len(files), "files")
