# PULAU BERAPI — preview bundler.
# Concatenates the game's ES modules into one inline <script> inside a copy
# of index.html, so the game plays from a single file with no server and no
# relative paths. Run: python3 tools/bundle_preview.py
# Output: pulau-berapi-preview.html (entry root).
import re
import pathlib

ENTRY = pathlib.Path('/home/hatch/workspace/makefun/best-racing-game-20261202-2000')
BASE = ENTRY / 'repo' / 'game'
ORDER = [
    'config.js', 'random.js', 'road.js', 'audio.js', 'input.js',
    'player.js', 'enemies.js', 'render.js', 'main.js',
]

parts = []
for name in ORDER:
    src = (BASE / 'src' / name).read_text()
    # Strip all relative imports (single- and multi-line).
    src = re.sub(r"^\s*import\s[\s\S]*?from\s+['\"]\./[^'\"]*['\"];?\s*$", '', src, flags=re.M)
    out_lines = []
    for line in src.splitlines():
        if re.match(r'\s*export\s*\{[^}]*\};?\s*$', line):
            continue
        line = re.sub(r'^(\s*)export\s+(const|function|class|let|var)\s+', r'\1\2 ', line)
        if re.match(r'\s*export\s+default\b', line):
            raise SystemExit(f'export default found in {name}: {line}')
        out_lines.append(line)
    parts.append(f'\n// ===== {name} =====\n' + '\n'.join(out_lines))

js = '\n'.join(parts)
assert "from './" not in js and 'from "./' not in js, 'leftover relative import'
assert not re.search(r'^\s*import\s', js, re.M), 'leftover import'

html = (BASE / 'index.html').read_text()
html = html.replace(
    '<script type="module" src="./src/main.js"></script>',
    '<script type="module">\n' + js + '\n</script>',
)
html = html.replace('<title>PULAU BERAPI', '<title>PULAU BERAPI [PREVIEW]')
out = ENTRY / 'pulau-berapi-preview.html'
out.write_text(html)
print('wrote', out, len(html), 'bytes')
pathlib.Path('/tmp/bundled-racing.mjs').write_text(js)
