#!/usr/bin/env python3
"""Regenerate the hero/keep-out tables in src/dims/bridges.wgsl (between the // <gen> markers) from layout.json."""
import os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
gen = subprocess.run([sys.executable, os.path.join(HERE, 'gen.py')], capture_output=True, text=True, check=True).stdout
p = os.path.join(ROOT, 'src/dims/bridges.wgsl')
s = open(p).read()
a = s.index('\n', s.index('// <gen>')) + 1
b = s.index('// </gen>')
open(p, 'w').write(s[:a] + gen + s[b:])
