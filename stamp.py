"""Stamp script and stylesheet links with a hash of their contents, so a browser never
pairs a new page with an old cached file. Run before committing changes."""
import hashlib, re, pathlib
root = pathlib.Path(__file__).parent
page = root / 'index.html'
text = page.read_text()
for name in ('style.css', 'sim.js', 'app.js'):
    tag = hashlib.sha256((root / name).read_bytes()).hexdigest()[:8]
    text, n = re.subn(rf'(["\']){re.escape(name)}(\?v=\w+)?\1', rf'\1{name}?v={tag}\1', text)
    assert n == 1, name
page.write_text(text)
