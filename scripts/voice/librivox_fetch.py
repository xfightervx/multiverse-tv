"""
Fetch public-domain LibriVox storytelling chapters (archive.org) to MEASURE the target delivery (pace, pauses, pitch range).
They are never used to clone a reader: the public-domain release covers the recording, not the reader's own voice.
  .venv/bin/python scripts/voice/librivox_fetch.py [--subject "fairy tales"] [--items 16] [--out .cache/voice/librivox]

Each chapter is logged in data/provenance_manifest.jsonl (stage "voice-prosody") before it is downloaded.
"""
import datetime
import json
import os
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'data_pipeline'))
import common as C  # noqa: E402

UA = 'MultiverseTV-voice-prosody/0.1'


def arg(name, default):
    return type(default)(sys.argv[sys.argv.index(name) + 1]) if name in sys.argv else default


def get(url):
    time.sleep(0.5)
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=60) as r:
        return json.loads(r.read())


def main():
    subject, items, out = arg('--subject', 'fairy tales'), arg('--items', 16), os.path.join(ROOT, arg('--out', '.cache/voice/librivox'))
    q = f'collection:librivoxaudio AND subject:({subject})'
    docs = get('https://archive.org/advancedsearch.php?' + urllib.parse.urlencode(
        {'q': q, 'fl[]': ['identifier', 'title', 'licenseurl'], 'rows': items * 2, 'output': 'json'}, doseq=True))['response']['docs']
    known = {e['id'] for e in C.load_manifest()}
    done = 0
    for d in docs:
        if done >= items:
            break
        ident = d['identifier']
        meta = get(f'https://archive.org/metadata/{ident}')
        md = meta['metadata']
        lic = md.get('licenseurl', d.get('licenseurl', ''))
        if str(md.get('language', '')).lower() not in ('eng', 'english'):
            continue  # the target is English delivery
        mp3s = [f for f in meta['files'] if f['name'].endswith('_64kb.mp3')]
        if not mp3s:
            continue
        f = sorted(mp3s, key=lambda x: x['name'])[0]
        # the mp3 'artist' tag is the book's author; readers are only named in free-text descriptions, so credit the project
        author = (f.get('artist') or md.get('creator') or '').strip()
        reader = 'LibriVox volunteer reader(s)'
        eid = f'lv-{ident}'[:80]
        entry = {'id': eid, 'stage': 'voice-prosody', 'title': f'{d.get("title")} — {f.get("title") or f["name"]}', 'dataset': 'LibriVox',
                 'source_url': f'https://archive.org/details/{ident}', 'creator_name': reader, 'author': author,
                 'license_type': 'PD' if 'publicdomain' in lic else lic, 'license_note': lic,
                 'retrieval_date': datetime.date.today().isoformat(),
                 'modifications_made': 'Measured prosody statistics only (speech rate, pauses, pitch); audio not redistributed and not used for voice cloning',
                 'local_path': os.path.relpath(os.path.join(out, ident, f['name']), ROOT)}
        try:
            C.gate(entry)
        except C.ProvenanceError as e:
            print('SKIP', ident, e)
            continue
        if eid not in known:
            with open(C.MANIFEST, 'a') as m:
                m.write(json.dumps(entry, ensure_ascii=False) + '\n')
        dst = os.path.join(ROOT, entry['local_path'])
        if not os.path.exists(dst):
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            url = f'https://archive.org/download/{ident}/{urllib.parse.quote(f["name"])}'
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=300) as r, open(dst + '.part', 'wb') as o:
                o.write(r.read())
            os.replace(dst + '.part', dst)
        print(f'ok {ident}: {author}')
        done += 1
    print(f'{done} chapters')


if __name__ == '__main__':
    main()
