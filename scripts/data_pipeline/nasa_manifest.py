"""
Write provenance manifest entries for local NASA captures, looked up in the NASA Image & Video Library (public domain, US federal works).
  python3 -I scripts/data_pipeline/nasa_manifest.py [--series "We Asked a NASA Expert"] [--captures .cache/mocap/nasa-expert]
        [--src .cache/mocap/src/nasa-expert] [--stage pretrain] [--write]

Videos/capture dirs are named by scripts/mocap/nasa_series.py from the nasa_id (log right after download, before extraction), so the slug is rebuilt from every search hit and matched.
retrieval_date = the downloaded file's modification date. Without --write, prints the entries; with it, appends the ones whose id is
not in data/provenance_manifest.jsonl yet.
"""
import datetime
import json
import os
import sys
import urllib.parse
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MANIFEST = os.path.join(ROOT, 'data', 'provenance_manifest.jsonl')
# Second nasa_ids for videos already in the set (same duration to the frame); would leak across the hold-out split
DUPLICATES = {'how-do-stars-influence-the-search-for-life----horizontal-vid'}
CENTERS = {'HQ': 'NASA Headquarters', 'GSFC': 'NASA Goddard', 'JPL': 'NASA JPL', 'JSC': 'NASA Johnson', 'KSC': 'NASA Kennedy', 'LaRC': 'NASA Langley',
           'ARC': 'NASA Ames', 'MSFC': 'NASA Marshall', 'GRC': 'NASA Glenn', 'AFRC': 'NASA Armstrong', 'SSC': 'NASA Stennis'}


def arg(name, default):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


def slug(nid):
    return ''.join(c if c.isalnum() else '-' for c in nid).strip('-').lower()[:60]


def search(q):
    hits, page = {}, 1
    while page < 20:
        url = 'https://images-api.nasa.gov/search?' + urllib.parse.urlencode({'q': q, 'media_type': 'video', 'page': page, 'page_size': 100})
        with urllib.request.urlopen(url, timeout=60) as r:
            batch = json.loads(r.read())['collection']['items']
        if not batch:
            break
        for it in batch:
            m = it['data'][0]
            hits.setdefault(slug(m['nasa_id']), m)
        page += 1
    return hits


def main():
    series = arg('--series', 'We Asked a NASA Expert')
    caps = os.path.join(ROOT, arg('--captures', '.cache/mocap/nasa-expert'))
    src = os.path.join(ROOT, arg('--src', '.cache/mocap/src/nasa-expert'))
    stage = arg('--stage', 'pretrain')
    hits = search(series)
    have = set()
    if os.path.exists(MANIFEST):
        have = {json.loads(l)['id'] for l in open(MANIFEST) if l.strip()}
    entries, missing = [], []
    names = {d for d in os.listdir(caps) if os.path.exists(os.path.join(caps, d, 'motion.json'))} if os.path.isdir(caps) else set()
    names |= {f[:-4] for f in os.listdir(src) if f.endswith('.mp4')} if os.path.isdir(src) else set()  # downloaded, not captured yet
    for d in sorted(names - DUPLICATES):
        m = hits.get(d)
        if not m:
            missing.append(d)
            continue
        video = os.path.join(src, d + '.mp4')
        got = os.path.getmtime(video if os.path.exists(video) else os.path.join(caps, d, 'motion.json'))
        center = CENTERS.get(m.get('center', ''), m.get('center') or 'NASA')
        entries.append({
            'id': f'nasa-{d}'[:72], 'stage': stage, 'split': 'monologue', 'emotion': 'neutral',
            'title': m.get('title', m['nasa_id']), 'dataset': 'NASA Image and Video Library',
            'source_url': 'https://images.nasa.gov/details/' + urllib.parse.quote(m['nasa_id']),
            'creator_name': f'NASA ({center})' + (f', {m["secondary_creator"]}' if m.get('secondary_creator') else ''),
            'license_type': 'PD', 'license_note': 'US federal work (17 U.S.C. § 105); NASA media guidelines: no implied endorsement, identifiable people keep publicity rights (keypoints only, no likeness)',
            'retrieval_date': datetime.date.fromtimestamp(got).isoformat(),
            'date_created': m.get('date_created', '')[:10],
            'modifications_made': 'Extracted body/hand/face keypoints with MediaPipe; retargeted to a 9-joint upper-body skeleton; cut to tracked spans; speech reduced to prosody features',
            'local_path': os.path.relpath(os.path.join(caps, d), ROOT),
        })
    new = [e for e in entries if e['id'] not in have]
    for e in entries:
        print(('new  ' if e in new else 'have ') + e['id'], '←', e['source_url'])
    for d in missing:
        print('NOT FOUND in the series search:', d)
    if '--write' in sys.argv and new:
        os.makedirs(os.path.dirname(MANIFEST), exist_ok=True)
        with open(MANIFEST, 'a') as f:
            for e in new:
                f.write(json.dumps(e, ensure_ascii=False) + '\n')
        print(f'appended {len(new)} entries to {MANIFEST}')


if __name__ == '__main__':
    main()
