#!/usr/bin/env python3
"""Builds ha-cards.js from src/ (cards) and tools/backgrounds.py (red rock pictures).
Usage: tools/build.py VERSION"""
import json, pathlib, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
import backgrounds  # noqa: E402

version = sys.argv[1] if len(sys.argv) > 1 else 'dev'
card = (ROOT / 'src' / 'pottle-home-card.js').read_text()
assert '/*__BACKGROUNDS__*/ { dark: {}, light: {} }' in card
card = card.replace('/*__BACKGROUNDS__*/ { dark: {}, light: {} }', json.dumps(backgrounds.svgs(), separators=(',', ':')))
card = card.replace("'__VERSION__'", json.dumps(version))
out = (f"/* Pottle Labs Cards {version} - custom Lovelace cards for Home Assistant.\n"
       f"   Built from src/ by tools/build.py; edit those, not this file. */\n"
       f"console.info('%c POTTLE-CARDS %c {version}', 'color:#fff;background:#2563eb;padding:2px 6px', '');\n\n"
       + card)
(ROOT / 'ha-cards.js').write_text(out)
print('ha-cards.js', len(out), 'bytes')
