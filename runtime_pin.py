"""Check the course's runtime pin, runtime.json, and write its source block.

The course pins one runtime release (runtime release contract, section 5,
"Pins"). This script runs the contract's course checks:

1. the tag is a published prerelease pointing at the pinned commit;
2. the release's inventory.json has the pinned SHA-256, and agrees with
   the release's SHA256SUMS;
3. its attestation (run by the workflow with gh attestation verify);
4. Pages serves every Pages row at runtime_url with status 200, no
   redirect and the listed bytes, and every source file downloads
   anonymously: by size on pull requests, in full before a deploy and
   weekly;
5. the static HTML rules (from the switch on: every page carries the
   block this script writes);
6. the course's site/ holds no forbidden file.

It also writes the runtime part of the "Source and licences" block from
runtime.json and the pinned inventory, so the block is static HTML that
a reviewed pull request changes, never a deployment.

Usage:
  runtime_pin.py pin                  check runtime.json alone
  runtime_pin.py release DIR          fetch the release's inventory.json and
                                      SHA256SUMS into DIR and run checks 1-2
  runtime_pin.py pages DIR            check 4, Pages rows (needs DIR from release)
  runtime_pin.py sources DIR [--full] check 4, source files
  runtime_pin.py site DIR             check 6 on site/
  runtime_pin.py block DIR            print the block's runtime part
  runtime_pin.py html DIR PAGE...     check 5: each page has the block once
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import html
import json
import os
from pathlib import Path
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

PIN = Path('runtime.json')
SITE = Path('site')
# Runtimes this course may pin, and where each says to report a concern.
# The release check compares the address with the runtime's own
# release/site.json at the pinned commit.
RUNTIMES = {
    'snowch-labs/runtime-linux': {
        'name': 'runtime-linux',
        'report': 'https://github.com/snowch-labs/course-and-lab-shared/blob/main/docs/licence-compliance-and-remediation.md#report-a-concern',
    },
}
KEYS = {'repository', 'tag', 'commit', 'inventory_sha256', 'runtime_url'}
HEX40 = re.compile(r'^[0-9a-f]{40}$')
HEX64 = re.compile(r'^[0-9a-f]{64}$')
KINDS = {'runtime', 'notice', 'licence', 'source'}
# A row's served path inside the version folder.
SAFE = re.compile(r'^(?!/)(?!.*(?:^|/)\.\.?(?:/|$))[A-Za-z0-9._+/-]+$')
# Content signatures of files a course never ships (contract section 5,
# "What a course never ships").
SIGNATURES = {b'\x7fELF': 'ELF', b'\0asm': 'WebAssembly', b'\x1f\x8b': 'gzip',
              b'070701': 'cpio', b'070707': 'cpio'}
FORBIDDEN_NAMES = re.compile(r'(\.(wasm|bin|cpio|gz|tgz|tar|o|a|so|img|iso|qcow2)$)|(^|/)(prepared|v86|libv86)[^/]*$',
                             re.IGNORECASE)
USER_AGENT = 'c-foundry-runtime-check'
# Hosts reached over plain HTTP in the unit tests only.
LOCAL_TEST_HOSTS = set()
TRIES = 5


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load_pin(path=PIN):
    """runtime.json, checked. Returns the one runtime entry with its version."""
    data = json.loads(Path(path).read_text())
    require(isinstance(data, dict) and set(data) == {'runtimes'}, 'runtime.json must hold only "runtimes"')
    runtimes = data['runtimes']
    require(isinstance(runtimes, list) and len(runtimes) == 1, 'C Foundry pins exactly one runtime')
    pin = runtimes[0]
    require(isinstance(pin, dict) and set(pin) == KEYS, 'A runtime pin has exactly ' + ', '.join(sorted(KEYS)))
    require(pin['repository'] in RUNTIMES, 'Unknown runtime repository ' + str(pin['repository']))
    name = RUNTIMES[pin['repository']]['name']
    match = re.fullmatch(re.escape(name) + r'-(v\d+\.\d+\.\d+(?:-rc\.\d+)?)', str(pin['tag']))
    require(match, 'Unexpected tag ' + str(pin['tag']))
    require(HEX40.match(str(pin['commit'])), 'The commit must be 40 lowercase hex digits')
    require(HEX64.match(str(pin['inventory_sha256'])), 'inventory_sha256 must be 64 lowercase hex digits')
    url = urllib.parse.urlsplit(str(pin['runtime_url']))
    # The address is one setting. It is checked, never built from a fixed path.
    require(url.scheme == 'https' and url.netloc and url.path.endswith('/') and not url.query and
            not url.fragment and not url.username and not url.password, 'runtime_url must be an https folder address')
    require(url.path.rstrip('/').split('/')[-1] == match.group(1), 'runtime_url must end in the version folder')
    return {**pin, 'name': name, 'version': match.group(1)}


def read_sums(text):
    sums = {}
    for line in text.splitlines():
        digest, name = line.split('  ', 1)
        require(HEX64.match(digest) and name not in sums, 'Bad SHA256SUMS row ' + line)
        sums[name] = digest
    return sums


def read_inventory(pin, inventory, sums):
    """Check the inventory bytes against the pin and SHA256SUMS. Returns
    {'pages': [(path, size, sha)], 'sources': [(url, name, size, sha)]}."""
    require(sha256(inventory).hexdigest() == pin['inventory_sha256'], 'inventory.json does not have the pinned SHA-256')
    data = json.loads(inventory)
    require(data.get('runtime') == pin['name'] and data.get('tag') == pin['tag'] and
            data.get('version') == pin['version'] and data.get('commit') == pin['commit'],
            'inventory.json names another runtime, tag, version or commit')
    folder = pin['name'] + '/' + pin['version'] + '/'
    download = 'https://github.com/' + pin['repository'] + '/releases/download/' + pin['tag'] + '/'
    pages, sources, listed = [], [], {}
    for row in data['files']:
        require(row.get('kind') in KINDS and isinstance(row.get('size'), int) and row['size'] >= 0 and
                HEX64.match(str(row.get('sha256'))), 'Bad inventory row ' + json.dumps(row)[:200])
        if row['kind'] == 'source':
            url = row['url']
            require(url.startswith(download) and '/' not in url[len(download):], 'Source outside the release: ' + url)
            name = url[len(download):]
            sources.append((url, name, row['size'], row['sha256']))
            key = name
        else:
            path = row['path']
            require(path.startswith(folder) and SAFE.match(path[len(folder):]), 'Row outside the version folder: ' + path)
            pages.append((path[len(folder):], row['size'], row['sha256'], row['kind']))
            key = path
        require(key not in listed, 'Duplicate inventory row ' + key)
        listed[key] = row['sha256']
    require(sources and pages, 'The inventory lists no source or no Pages file')
    require(read_sums(sums) == listed, 'SHA256SUMS and inventory.json list different files or digests')
    return {'pages': pages, 'sources': sources}


def opener(follow=True):
    handlers = [] if follow else [NoRedirect()]
    return urllib.request.build_opener(*handlers)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, 'redirected to ' + newurl, headers, fp)


def request(url, *, method='GET', headers=None, follow=True, token=None):
    """Open url with retries on 429, 5xx and network errors. Anonymous unless token."""
    headers = {'User-Agent': USER_AGENT, **(headers or {})}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    for attempt in range(1, TRIES + 1):
        try:
            response = opener(follow).open(urllib.request.Request(url, method=method, headers=headers), timeout=120)
            final = urllib.parse.urlsplit(response.geturl())
            require(final.scheme == 'https' or final.hostname in LOCAL_TEST_HOSTS, 'Not HTTPS: ' + response.geturl())
            return response
        except urllib.error.HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt == TRIES:
                raise
            wait = int(error.headers.get('Retry-After') or 0) or 5 * attempt
        except (urllib.error.URLError, TimeoutError):
            if attempt == TRIES:
                raise
            wait = 5 * attempt
        time.sleep(wait)


def fetch_release(pin, directory):
    """Checks 1 and 2. Writes inventory.json and SHA256SUMS into directory."""
    api = 'https://api.github.com/repos/' + pin['repository']
    token = os.environ.get('GH_TOKEN') or os.environ.get('GITHUB_TOKEN')
    api_headers = {'Accept': 'application/vnd.github+json'}
    release = json.load(request(api + '/releases/tags/' + urllib.parse.quote(pin['tag']), headers=api_headers, token=token))
    require(release.get('prerelease') is True and release.get('draft') is False,
            'The tag is not a published prerelease')
    ref = json.load(request(api + '/git/ref/tags/' + urllib.parse.quote(pin['tag']), headers=api_headers, token=token))
    target = ref['object']
    if target['type'] == 'tag':
        target = json.load(request(target['url'], headers=api_headers, token=token))['object']
    require(target['type'] == 'commit' and target['sha'] == pin['commit'], 'The tag does not point at the pinned commit')
    # The reporting route on the page must be the runtime's own.
    site = json.load(request('https://raw.githubusercontent.com/' + pin['repository'] + '/' + pin['commit'] +
                             '/release/site.json'))
    require(site.get('report') == RUNTIMES[pin['repository']]['report'], 'The reporting route differs from the runtime\'s')
    download = 'https://github.com/' + pin['repository'] + '/releases/download/' + pin['tag'] + '/'
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    for name in ('inventory.json', 'SHA256SUMS'):
        (directory / name).write_bytes(request(download + name).read())
    rows = read_inventory(pin, (directory / 'inventory.json').read_bytes(), (directory / 'SHA256SUMS').read_text())
    print(f"Release {pin['tag']} at {pin['commit']}: prerelease, inventory SHA-256 {pin['inventory_sha256']},",
          len(rows['pages']), 'Pages rows,', len(rows['sources']), 'source files')
    return rows


def rows_from(pin, directory):
    directory = Path(directory)
    return read_inventory(pin, (directory / 'inventory.json').read_bytes(), (directory / 'SHA256SUMS').read_text())


def check_pages(pin, rows, workers=8):
    """Check 4, Pages: status 200, no redirect, the listed bytes."""
    def one(row):
        path, size, digest = row[:3]
        url = pin['runtime_url'] + path
        try:
            # No Accept-Encoding: the server sends the stored bytes.
            body = request(url, follow=False).read()
        except urllib.error.HTTPError as error:
            return f'{path}: HTTP {error.code} {error.reason}'
        if len(body) != size or sha256(body).hexdigest() != digest:
            return f'{path}: {len(body)} bytes, not the listed bytes'
        return None
    with ThreadPoolExecutor(workers) as pool:
        failures = [f for f in pool.map(one, rows['pages']) if f]
    require(not failures, 'Pages does not serve the listed files:\n' + '\n'.join(failures[:20]))
    print('Pages serves all', len(rows['pages']), 'rows at', pin['runtime_url'], 'with the listed bytes')


def check_sources(rows, full=False):
    """Check 4, sources, anonymously. By size, or the whole file by SHA-256."""
    for url, name, size, digest in rows['sources']:
        if full:
            hasher, count = sha256(), 0
            with request(url) as response:
                while chunk := response.read(1 << 20):
                    hasher.update(chunk)
                    count += len(chunk)
            require(count == size and hasher.hexdigest() == digest, f'{name}: not the listed bytes')
            print(f'{name}: {size} bytes, SHA-256 {digest}, downloaded in full')
            continue
        total = None
        try:
            response = request(url, method='HEAD')
            if response.status == 200:
                total = int(response.headers.get('Content-Length', -1))
        except urllib.error.HTTPError:
            pass
        if total is None:
            # Signed asset addresses may refuse HEAD. One byte gives the size.
            response = request(url, headers={'Range': 'bytes=0-0'})
            found = re.fullmatch(r'bytes 0-0/(\d+)', response.headers.get('Content-Range', ''))
            require(response.status == 206 and found, f'{name}: no size from the server')
            total = int(found.group(1))
        require(total == size, f'{name}: {total} bytes, the inventory lists {size}')
        print(f'{name}: exists, {size} bytes')


def check_site(rows, root=SITE):
    """Check 6: site/ holds no runtime file, by name, by content signature or by
    digest. A licence or notice text that is also the course's own licence is
    reported, not refused: the course is MIT, as the runtime's own code is."""
    digests = {}
    for path, size, digest, kind in rows['pages']:
        digests.setdefault(digest, (path, kind))
    for _, name, size, digest in rows['sources']:
        digests.setdefault(digest, (name, 'source'))
    failures, notes = [], []
    for path in sorted(Path(root).rglob('*')):
        if not path.is_file():
            continue
        relative = path.relative_to(root).as_posix()
        data = path.read_bytes()
        if FORBIDDEN_NAMES.search(relative):
            failures.append(relative + ': forbidden name')
        kind = next((kind for magic, kind in SIGNATURES.items() if data.startswith(magic)), None)
        if kind is None and data[257:262] == b'ustar':
            kind = 'tar'
        if kind:
            failures.append(relative + ': ' + kind + ' content')
        match = digests.get(sha256(data).hexdigest())
        if match and match[1] in ('licence', 'notice'):
            notes.append(f'{relative} has the same bytes as the runtime\'s {match[0]} ({match[1]} text)')
        elif match:
            failures.append(f'{relative}: same bytes as the runtime\'s {match[0]}')
    require(not failures, 'site/ holds forbidden files:\n' + '\n'.join(failures))
    for note in notes:
        print('Allowed:', note)
    print('site/ holds no runtime file')


def megabytes(size):
    if size >= 1_000_000:
        return f'{size / 1_000_000:.0f} MB' if size >= 10_000_000 else f'{size / 1_000_000:.1f} MB'
    return f'{size / 1000:.0f} KB' if size >= 10_000 else f'{size / 1000:.1f} KB'


def block(pin, rows):
    """The runtime part of the page's Source and licences block, as static
    HTML. The page adds its own course links around it. The fragment holds
    no heading, disclosure or hidden attribute, so the page decides how the
    block shows: from the switch, inside the section's closed
    <details>, after its <summary> (owner decision, 2026-12-21)."""
    e = lambda text: html.escape(text, quote=True)
    label = e(pin['name'] + ' ' + pin['version'])
    release = 'https://github.com/' + pin['repository'] + '/releases/tag/' + pin['tag']
    items = ''.join(
        f'<li><a href="{e(url)}">{e(name)}</a>, {size:,} bytes ({megabytes(size)}). SHA-256 <code>{digest}</code></li>\n'
        for url, name, size, digest in rows['sources'])
    return (f'<div class="runtime-sources" data-runtime="{e(pin["tag"])}">\n'
            f'<p>Linux and its compilers run in {label}.</p>\n'
            f'<p class="source-links"><a href="{e(pin["runtime_url"] + "index.html")}">Runtime notices, licences and build instructions</a></p>\n'
            f'<p>Complete corresponding source for exactly this version:</p>\n'
            f'<ul class="source-files">\n{items}</ul>\n'
            f'<p class="source-links"><a href="{e(release)}">{label} release and offline archive</a> '
            f'<a href="{e(RUNTIMES[pin["repository"]]["report"])}">Report missing source or a licence concern</a></p>\n'
            f'</div>\n')


def check_html(pin, rows, pages):
    """Check 5: each page carries the block exactly once, inside its
    Source and licences section."""
    expected = block(pin, rows)
    for page in pages:
        text = Path(page).read_text()
        require(text.count(expected) == 1, f'{page}: the runtime block is missing, changed or repeated')
        section = text.index('id="source-and-licences"')
        require(section < text.index(expected) < text.index('</section>', section), f'{page}: block outside the section')
    print('All', len(pages), 'pages carry the runtime block')


def main(argv):
    pin = load_pin()
    command, args = (argv[0], argv[1:]) if argv else ('pin', [])
    if command == 'pin':
        print(f"runtime.json pins {pin['tag']} at {pin['commit']}, served at {pin['runtime_url']}")
    elif command == 'release' and len(args) == 1:
        fetch_release(pin, args[0])
    elif command == 'pages' and len(args) == 1:
        check_pages(pin, rows_from(pin, args[0]))
    elif command == 'sources' and len(args) in (1, 2) and args[1:] in ([], ['--full']):
        check_sources(rows_from(pin, args[0]), full=args[1:] == ['--full'])
    elif command == 'site' and len(args) == 1:
        check_site(rows_from(pin, args[0]))
    elif command == 'block' and len(args) == 1:
        sys.stdout.write(block(pin, rows_from(pin, args[0])))
    elif command == 'html' and len(args) >= 2:
        check_html(pin, rows_from(pin, args[0]), args[1:])
    else:
        raise SystemExit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
