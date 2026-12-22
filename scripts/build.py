#!/usr/bin/env python3
"""Build standalone offline and authenticated Pages bundles. No input data or remote access."""
from pathlib import Path
import re, subprocess, shutil
root=Path(__file__).resolve().parent.parent
src=root/'web/src'; static=root/'web/static'
source=(src/'校园台.html').read_text(encoding='utf-8')
assets=('学业面板.css','课程地图.js','课表导入.js','学业面板.js','通知面板.css','通知面板.js')
for name in assets:
    tag='style' if name.endswith('.css') else 'script'
    marker=f'<link rel="stylesheet" href="{name}" data-bundle>' if tag=='style' else f'<script src="{name}" data-bundle></script>'
    body=(src/name).read_text(encoding='utf-8')
    if source.count(marker)!=1 or f'</{tag}' in body.lower(): raise RuntimeError(f'invalid bundle marker {name}')
    source=source.replace(marker,f'<{tag}>\n{body}</{tag}>')
for script in re.findall(r'<script>(.*?)</script>',source,re.S):
    subprocess.run(['node','--check','-'],input=script.encode(),check=True)
assert source.count('data-sync="off"')==1
offline=root/'dist/offline'; cloud=root/'dist/cloudflare'
for dest in (offline,cloud): dest.mkdir(parents=True,exist_ok=True)
# Standalone file contains all style and script, no network or service worker.
local=source.replace('<link rel="manifest" href="manifest.json" crossorigin="use-credentials">','').replace('<link rel="apple-touch-icon" href="icon-180.png">','')
(offline/'index.html').write_text(local,encoding='utf-8')
(cloud/'index.html').write_text(source.replace('data-sync="off"','data-sync="on"',1),encoding='utf-8')
for asset in ('manifest.json','sw.js','icon-180.png','icon-192.png','icon-512.png'):
    shutil.copyfile(static/asset,cloud/asset)
shutil.copyfile(root/'server/worker.mjs',cloud/'_worker.js')
print('Built:',offline/'index.html',cloud)
