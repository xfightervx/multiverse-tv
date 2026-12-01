"""
List (and optionally download) a NASA Image & Video Library series (public domain, US federal works).
  python3 -I scripts/mocap/nasa_series.py "We Asked a NASA Expert" [--download <dir>] [--size small|mobile|medium]
"""
import json, os, sys, urllib.parse, urllib.request

def get(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return json.loads(r.read())

def main():
    q = sys.argv[1]
    dl = sys.argv[sys.argv.index('--download') + 1] if '--download' in sys.argv else None
    size = sys.argv[sys.argv.index('--size') + 1] if '--size' in sys.argv else 'mobile'
    items, page = [], 1
    while page < 20:
        d = get('https://images-api.nasa.gov/search?' + urllib.parse.urlencode({'q': q, 'media_type': 'video', 'page': page, 'page_size': 100}))
        batch = d['collection']['items']
        if not batch:
            break
        for it in batch:
            m = it['data'][0]
            if q.lower() in (m.get('title', '') + ' ' + m.get('description', '')).lower():
                items.append(m['nasa_id'])
        page += 1
    items = sorted(set(items))
    print(f'{len(items)} videos match "{q}"')
    if not dl:
        for i in items: print(' ', i)
        return
    os.makedirs(dl, exist_ok=True)
    for nid in items:
        slug = ''.join(c if c.isalnum() else '-' for c in nid).strip('-').lower()[:60]
        out = os.path.join(dl, slug + '.mp4')
        if os.path.exists(out):
            continue
        try:
            hrefs = [x['href'] for x in get('https://images-api.nasa.gov/asset/' + urllib.parse.quote(nid))['collection']['items'] if x['href'].endswith('.mp4')]
            pick = [h for h in hrefs if f'~{size}' in h] or [h for h in hrefs if '~small' in h] or hrefs
            host, _, path = pick[0].replace('http:', 'https:').partition('.gov/')
            url = host + '.gov/' + urllib.parse.quote(urllib.parse.unquote(path))  # '?' in titles must be encoded (no urlsplit: it eats the '?')
            urllib.request.urlretrieve(url, out)
            print('ok', slug, os.path.getsize(out) // 1024, 'KB')
        except Exception as e:
            print('skip', nid, e)

if __name__ == '__main__':
    main()
