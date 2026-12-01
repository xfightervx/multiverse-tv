"""
Find, license-check, download and capture videos from Wikimedia Commons, logging provenance BEFORE pose extraction.
  .venv/bin/python scripts/data_pipeline/commons_fetch.py "<search>" [--limit 20] [--match "Weekly Address"] [--stage pretrain]
        [--split monologue] [--height 480] [--videos .cache/mocap/src/commons] [--captures .cache/mocap/commons] [--dry-run]

Per file: Commons extmetadata license → must pass gate() (CC0 / PD / CC BY 3.0–4.0) → download a transcode (≤ --height) →
manifest entry appended to data/provenance_manifest.jsonl → scripts/mocap/extract.py → capture dir (= the entry's local_path).
Files already in the manifest (same source_url) are skipped.
"""
import argparse
import datetime
import html
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

import common as C

API = 'https://commons.wikimedia.org/w/api.php'
UA = 'MultiverseTV-data-pipeline/0.1 (provenance-logged research fetch)'
LICENSES = {'public domain': 'PD', 'pd': 'PD', 'cc0': 'CC0', 'cc-zero': 'CC0', 'cc by 4.0': 'CC-BY-4.0', 'cc-by-4.0': 'CC-BY-4.0',
            'cc by 3.0': 'CC-BY-3.0', 'cc-by-3.0': 'CC-BY-3.0'}


def api(**params):
    url = API + '?' + urllib.parse.urlencode(dict(params, format='json'))
    for attempt in range(6):
        time.sleep(1.0)  # stay well under Commons' rate limits
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=60) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 5:
                raise
            time.sleep(float(e.headers.get('Retry-After') or 10 * 2 ** attempt))


def text(v):
    return html.unescape(re.sub(r'<[^>]+>', '', v or '')).strip()


def slug(title):
    return re.sub(r'[^a-z0-9]+', '-', title.lower().replace('file:', '')).strip('-')[:60]


def key(title):
    """Same recording, other encoding (HD / webm / ogv): keyed by the date in the title when there is one."""
    m = re.search(r'\d{4}-\d{2}-\d{2}', title)
    return m.group(0) if m else re.sub(r'\b(hd|webm|ogv|mp4)\b', '', slug(title))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('query')
    ap.add_argument('--limit', type=int, default=20)
    ap.add_argument('--match', default='', help='keep only titles containing this text')
    ap.add_argument('--stage', default='pretrain')
    ap.add_argument('--split', default='monologue')
    ap.add_argument('--height', type=int, default=480)
    ap.add_argument('--videos', default='.cache/mocap/src/commons')
    ap.add_argument('--captures', default='.cache/mocap/commons')
    ap.add_argument('--dry-run', action='store_true')
    a = ap.parse_args()
    known = {e.get('source_url') for e in C.load_manifest()}
    seen = {key(e.get('title', '')) for e in C.load_manifest() if e.get('dataset') == 'Wikimedia Commons' or e['id'].startswith('wh-')}
    titles, offset = [], 0
    while len(titles) < a.limit:
        r = api(action='query', list='search', srnamespace=6, srsearch=a.query + ' filetype:video', srlimit=50, sroffset=offset)
        hits = [h['title'] for h in r['query']['search']]
        titles += [t for t in hits if a.match.lower() in t.lower() and t not in titles]
        if 'continue' not in r:
            break
        offset = r['continue']['sroffset']
    pages = {}
    for i in range(0, len(titles), 50):  # metadata for up to 50 files per request
        r = api(action='query', titles='|'.join(titles[i:i + 50]), prop='imageinfo|videoinfo', iiprop='extmetadata|url', viprop='derivatives')
        norm = {n['to']: n['from'] for n in r['query'].get('normalized', [])}
        for pg in r['query']['pages'].values():
            pages[norm.get(pg['title'], pg['title'])] = pg
    done = 0
    for title in titles:
        if done >= a.limit:
            break
        page = pages.get(title)
        if not page or 'imageinfo' not in page:
            continue
        info = page['imageinfo'][0]
        meta = info['extmetadata']
        url = info['descriptionurl']
        if url in known or key(title) in seen:
            continue
        lic = LICENSES.get(text(meta.get('LicenseShortName', {}).get('value')).lower()) or text(meta.get('LicenseShortName', {}).get('value'))
        eid = 'wc-' + slug(title)
        entry = {'id': eid, 'stage': a.stage, 'split': a.split, 'emotion': 'neutral', 'title': title.replace('File:', ''),
                 'dataset': 'Wikimedia Commons', 'source_url': url, 'creator_name': text(meta.get('Artist', {}).get('value')),
                 'license_type': lic, 'license_note': text(meta.get('UsageTerms', {}).get('value')),
                 'retrieval_date': datetime.date.today().isoformat(),
                 'modifications_made': 'Downscaled transcode; extracted body/hand/face keypoints with MediaPipe; retargeted to a 9-joint upper-body skeleton; cut to tracked spans; speech reduced to prosody features',
                 'local_path': os.path.join(a.captures, eid)}
        try:
            C.gate(entry)
        except C.ProvenanceError as err:
            print(f'SKIP {title}: {err}')
            continue
        derivs = [d for d in page.get('videoinfo', [{}])[0].get('derivatives', []) if d.get('height', 0) and d['height'] <= a.height]
        src = max(derivs, key=lambda d: d['height'])['src'] if derivs else info['url']
        print(f'{"(dry) " if a.dry_run else ""}{eid}: {lic}, {entry["creator_name"]}')
        if a.dry_run:
            seen.add(key(title))
            done += 1
            continue
        video = os.path.join(C.ROOT, a.videos, eid + os.path.splitext(urllib.parse.urlparse(src).path)[1])
        os.makedirs(os.path.dirname(video), exist_ok=True)
        if not os.path.exists(video):
            req = urllib.request.Request(src, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=300) as r, open(video + '.part', 'wb') as f:
                f.write(r.read())
            os.replace(video + '.part', video)
            time.sleep(1)
        with open(C.MANIFEST, 'a') as f:  # provenance logged before extraction
            f.write(json.dumps(entry, ensure_ascii=False) + '\n')
        known.add(url)
        seen.add(key(title))
        cap = os.path.join(C.ROOT, entry['local_path'])
        if not os.path.exists(os.path.join(cap, 'motion.json')):
            subprocess.run([sys.executable, os.path.join(C.ROOT, 'scripts', 'mocap', 'extract.py'), video, cap, '--fps', str(C.FPS)],
                           check=True, stderr=subprocess.DEVNULL)
        done += 1
    print(f'{done} files')


if __name__ == '__main__':
    main()
