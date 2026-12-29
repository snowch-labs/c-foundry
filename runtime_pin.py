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
5. the static HTML rules, read as shared's pipeline.py reads a page
   (see check_html);
6. the course's site/ holds no forbidden file. One exception: a course
   licence file named in COURSE_LICENCES may have the same bytes as a
   runtime `licence` row, also when the runtime repeats that text as a
   `notice` row (decision 63). There are two: the course's MIT licence, which
   is also the runtime's, and the GPL-2 text that the manual set ships for
   printf(3) and ascii(7), which the runtime ships for its own GPL-2 parts. Each match is printed, and a
   person confirms that the course serves it as a licence text.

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
  runtime_pin.py fill DIR             write that part into every page of site/,
                                      in place of the one there
  runtime_pin.py html DIR [PAGE...]   check 5: the static HTML rules, on every
                                      page of site/ unless pages are named
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import html
import html.parser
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
# Course files allowed to have the same bytes as a runtime `licence` row,
# with the row's path inside the version folder. Check 6 allows no other
# match, except a `notice` row that repeats the same bytes.
COURSE_LICENCES = {'LICENSE.txt': 'LICENSE',
                   # The GPL-2 text that the manual set ships for printf(3) and ascii(7): Debian's
                   # common-licenses/GPL-2, which the runtime also ships for its own GPL-2 parts.
                   'manuals/licences/GPL-2.0.txt': 'licences/common-licenses/GPL-2'}
USER_AGENT = 'c-foundry-runtime-check'
# The token goes to this host only, never to Pages or a download.
API_HOST = 'api.github.com'
# Hosts reached over plain HTTP in the unit tests only.
LOCAL_TEST_HOSTS = set()
TRIES = 5
MAX_WAIT = 60
# inventory.json is 0.34 MB and SHA256SUMS 0.13 MB for v0.2.0-rc.3.
MAX_LIST = 8_000_000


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
    require(len(inventory) <= MAX_LIST and len(sums) <= MAX_LIST, 'inventory.json or SHA256SUMS is too large')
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
            require(SAFE.match(name), 'Unsafe source file name: ' + name)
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


def retry_wait(error, attempt):
    """Seconds to wait before the next try: Retry-After when it is a whole
    number of seconds, capped at MAX_WAIT, else a growing default."""
    value = (error.headers.get('Retry-After') or '').strip() if error.headers else ''
    seconds = int(value) if value.isdigit() else 5 * attempt
    return min(max(seconds, 1), MAX_WAIT)


def request(url, *, method='GET', headers=None, follow=True, token=None):
    """Open url with retries on 429, 5xx and network errors. Anonymous unless
    token and url is on API_HOST. A request with the token follows no
    redirect, so the token never leaves API_HOST."""
    headers = {'User-Agent': USER_AGENT, **(headers or {})}
    if token and urllib.parse.urlsplit(url).hostname == API_HOST:
        headers['Authorization'] = 'Bearer ' + token
        follow = False
    for attempt in range(1, TRIES + 1):
        try:
            response = opener(follow).open(urllib.request.Request(url, method=method, headers=headers), timeout=120)
            final = urllib.parse.urlsplit(response.geturl())
            require(final.scheme == 'https' or final.hostname in LOCAL_TEST_HOSTS, 'Not HTTPS: ' + response.geturl())
            return response
        except urllib.error.HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt == TRIES:
                raise
            wait = retry_wait(error, attempt)
        except (urllib.error.URLError, TimeoutError):
            if attempt == TRIES:
                raise
            wait = 5 * attempt
        time.sleep(wait)


def read_limited(response, limit=None):
    """A small file's bytes, refused when over limit (MAX_LIST by default)."""
    limit = MAX_LIST if limit is None else limit
    length = response.headers.get('Content-Length')
    require(not (length and length.isdigit() and int(length) > limit), response.geturl() + ' is too large')
    data = response.read(limit + 1)
    require(len(data) <= limit, response.geturl() + ' is too large')
    return data


def fetch_release(pin, directory):
    """Checks 1 and 2. Writes inventory.json and SHA256SUMS into directory."""
    api = 'https://' + API_HOST + '/repos/' + pin['repository']
    token = os.environ.get('GH_TOKEN') or os.environ.get('GITHUB_TOKEN')
    api_headers = {'Accept': 'application/vnd.github+json'}

    def api_json(url):
        return json.loads(read_limited(request(url, headers=api_headers, token=token)))

    release = api_json(api + '/releases/tags/' + urllib.parse.quote(pin['tag']))
    require(release.get('prerelease') is True and release.get('draft') is False,
            'The tag is not a published prerelease')
    target = api_json(api + '/git/ref/tags/' + urllib.parse.quote(pin['tag']))['object']
    if target['type'] == 'tag':
        # An annotated tag: its object names the commit.
        require(str(target.get('url', '')).startswith(api + '/git/tags/'), 'Unexpected tag object address')
        target = api_json(target['url'])['object']
    require(target['type'] == 'commit' and target['sha'] == pin['commit'], 'The tag does not point at the pinned commit')
    # The reporting route on the page must be the runtime's own.
    site = json.loads(read_limited(request('https://raw.githubusercontent.com/' + pin['repository'] + '/' +
                                           pin['commit'] + '/release/site.json')))
    require(site.get('report') == RUNTIMES[pin['repository']]['report'], 'The reporting route differs from the runtime\'s')
    download = 'https://github.com/' + pin['repository'] + '/releases/download/' + pin['tag'] + '/'
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    for name in ('inventory.json', 'SHA256SUMS'):
        (directory / name).write_bytes(read_limited(request(download + name)))
    rows = read_inventory(pin, (directory / 'inventory.json').read_bytes(), (directory / 'SHA256SUMS').read_text())
    print(f"Release {pin['tag']} at {pin['commit']}: prerelease, inventory SHA-256 {pin['inventory_sha256']},",
          len(rows['pages']), 'Pages rows,', len(rows['sources']), 'source files')
    return rows


def rows_from(pin, directory):
    directory = Path(directory)
    for name in ('inventory.json', 'SHA256SUMS'):
        require((directory / name).stat().st_size <= MAX_LIST, name + ' is too large')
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
    digest. One exception: a file named in COURSE_LICENCES may have the same
    bytes as the runtime `licence` row named there, because both ship the same
    licence text: MIT for the course and the runtime, and GPL-2 for the manual
    set's printf(3) and ascii(7) and the runtime's GPL-2 parts. The runtime may serve that text again as a `notice`
    row (runtime release contract, decision 63). Each such match is printed for
    a person to confirm. Any other match fails, including one on a `notice` row
    alone."""
    digests = {}
    for path, size, digest, kind in rows['pages']:
        digests.setdefault(digest, []).append((path, kind))
    for _, name, size, digest in rows['sources']:
        digests.setdefault(digest, []).append((name, 'source'))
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
        matches = digests.get(sha256(data).hexdigest(), [])
        named = (COURSE_LICENCES.get(relative), 'licence')
        if named in matches and all(match == named or match[1] == 'notice' for match in matches):
            notes.append(f'site/{relative} has the same bytes as the runtime\'s ' +
                         ', '.join(f'{kind} row {name}' for name, kind in matches))
        elif matches:
            failures.append(f'{relative}: same bytes as the runtime\'s ' +
                            ', '.join(f'{name} ({kind} row)' for name, kind in matches))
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
    block shows: inside the Source and licences section, which one closed
    <details> wraps from outside (contract decision 47)."""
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


BLOCK = re.compile(r'<div class="runtime-sources" data-runtime="[^"]*">\n.*?</div>\n', re.DOTALL)


def site_pages():
    # The manual set's pages (site/manuals/pages/) are fragments for the reader, not pages.
    pages = sorted(path for path in SITE.rglob('*.html') if SITE/'manuals' not in path.parents)
    require(pages, 'site/ holds no page')
    return pages


def fill(pin, rows, pages):
    """Write the block into each page, in place of the one there. The block
    holds no nested div, so its first </div> line ends it."""
    text = block(pin, rows)
    for page in pages:
        old = page.read_text()
        require(len(BLOCK.findall(old)) == 1, f'{page}: expected one runtime block to replace')
        page.write_text(BLOCK.sub(lambda match: text, old))
    print('Wrote the', pin['tag'], 'block into', len(pages), 'pages')


class Visible(html.parser.HTMLParser):
    """What a reader sees without scripts, as shared's
    platform/release/pipeline.py Visible class reads it: text and link
    targets outside script, style, template and hidden elements. It also
    notes, for each visible text run and link, whether it is inside the
    Source and licences section or main, and where each runtime
    block starts. For the collapsed block it also notes each details
    element: its summary's text, and the disclosures and panels around it.
    Every link target, hidden or not, is kept in all_links."""
    VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
    CONCEALED = {'script', 'style', 'template'}
    PANELS = {'dialog', 'menu'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.text, self.links, self.all_links, self.blocks = [], [], [], [], []
        self.details = []
        # The text runs of the Source and licences section, each with what is
        # to be opened to see it.
        self.source_text = []
        self.link = None
        # The names of the visible buttons in main, outside closed panels.
        # For each open element, the buttons just before this point in it.
        self.buttons, self.button, self.rows = [], None, [[]]
        self.run_controls = 0

    def hidden(self):
        return any(entry[1] for entry in self.stack)

    def inside(self, name):
        return any(entry[2] == name for entry in self.stack)

    def panels(self):
        """What the reader must open to see this point: each details (but not
        for its own summary, which always shows), dialog, menu or popover."""
        return [entry[3] for i, entry in enumerate(self.stack) if entry[3] is not None and
                not (isinstance(entry[3], dict) and len(self.stack) > i + 1 and self.stack[i + 1][0] == 'summary')]

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        concealed = tag in self.CONCEALED or 'hidden' in values
        place = 'sources' if values.get('id') == 'source-and-licences' else 'main' if tag == 'main' else None
        visible = not (concealed or self.hidden())
        panel = None
        if tag == 'details':
            panel = {'open': 'open' in values, 'visible': visible, 'inside': self.panels(), 'summary': []}
            self.details.append(panel)
        elif tag in self.PANELS or 'popover' in values:
            panel = tag
        self.run_controls += 'data-build' in values
        before = list(self.rows[-1])
        if tag == 'button':
            if visible and self.inside('main') and not self.panels():
                self.button = {'label': values.get('aria-label'), 'text': []}
                self.buttons.append(self.button)
                self.rows[-1].append(self.button)
        else:
            self.rows[-1].clear()
        if tag == 'a' and 'href' in values:
            self.all_links.append(values['href'])
            if visible:
                self.link = {'href': values['href'], 'text': [], 'sources': self.inside('sources') or place == 'sources',
                             'main': self.inside('main'), 'after': before, 'panels': self.panels()}
                self.links.append(self.link)
        if 'data-runtime' in values:
            self.blocks.append({'runtime': values['data-runtime'], 'visible': visible,
                                'sources': self.inside('sources') and visible, 'panels': self.panels()})
        if tag not in self.VOID:
            self.stack.append((tag, concealed, place, panel))
            self.rows.append([])

    def handle_startendtag(self, tag, attrs):
        # HTML ignores the slash, so <div hidden/> stays open.
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        if tag == 'a':
            self.link = None
        if tag == 'button':
            self.button = None
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                del self.rows[i + 1:]
                return

    def handle_data(self, data):
        if not self.hidden():
            run = ' '.join(data.split())
            self.text.append(run)
            if run:
                self.rows[-1].clear()
            if self.button is not None:
                self.button['text'].append(run)
            if run and self.inside('sources'):
                self.source_text.append((run, self.panels()))
            if self.link is not None:
                self.link['text'].append(run)
            for i, entry in enumerate(self.stack[1:]):
                if entry[0] == 'summary' and isinstance(self.stack[i][3], dict):
                    self.stack[i][3]['summary'].append(run)


# The names of a button that runs a program ("Run", "Build and run") and of
# one that only starts the runtime ("Start Linux").
RUNS = re.compile(r'\W*(run\b|.*\band run\b)', re.I)
STARTS = re.compile(r'\W*start\b(?! again)', re.I)


def start_link(reader):
    """Whether a page with a button that starts the runtime shows a "Source and licences" link to its
    block right after a row of buttons, one of which is a Run button. Without a Run button in main, a
    Start button counts. In doubt it refuses: any element with data-build is a run control, whatever its
    name or tag and also when it is hidden. Only a page with no such control and no Run or Start button
    needs no link. It starts nothing by itself, and has the closed line. Which Run button is the main
    one is for the browser tests."""
    def named(names, buttons):
        return [button for button in buttons
                if names.match(button['label'] or ' '.join(filter(None, button['text'])))]
    names = next((names for names in (RUNS, STARTS) if named(names, reader.buttons)), None)
    if names is None and not reader.run_controls:
        return True
    return any(
        link['href'] == '#source-and-licences' and ' '.join(filter(None, link['text'])) == 'Source and licences' and
        link['main'] and not link['sources'] and not link['panels'] and
        (named(names, link['after']) if names else link['after']) for link in reader.links)


# One static line at the start of the section's content. The shell's first-start
# introduction shows both in plain sight (contract section 5, "The two safety warnings").
WARNINGS = 'Use trusted code only. Keep secrets out of the guest.'


def runtime_links(pin, hrefs):
    """Links that name the runtime or its repository, and whether each
    names exactly the pinned version."""
    name = RUNTIMES[pin['repository']]['name']
    release = 'https://github.com/' + pin['repository'] + '/releases/'
    allowed = (release + 'tag/' + pin['tag'], release + 'download/' + pin['tag'] + '/')
    host = urllib.parse.urlsplit(pin['runtime_url'])
    for href in hrefs:
        url = urllib.parse.urlsplit(href)
        path = url.path
        if href.startswith('https://github.com/' + pin['repository']):
            yield href, href == allowed[0] or href.startswith(allowed[1])
        elif (url.netloc in ('', host.netloc)) and re.search(r'(^|/)' + re.escape(name) + r'(/|$)', path):
            yield href, href.startswith(pin['runtime_url']) or (not url.netloc and path.startswith(host.path))


def check_html(pin, rows, pages):
    """Check 5, the static HTML rules (contract section 5, "Its own HTML"),
    on each page that can start the runtime. The page is read as shared's
    pipeline.py Visible class reads it, so text in script, style, template
    or a hidden element does not count.

    - The block this script writes appears once, byte for byte, as a
      visible element inside the Source and licences section.
    - A visible "Source and licences" link to that section stands beside
      the Run button, on every page that has one.
    - One details element, closed by default, wraps the section from
      outside. Its summary reads "Source and licences" and shows without
      opening anything: the details is in no other details, dialog, menu
      or popover (contract decision 47).
    - The section's content starts with one line, "Use trusted code only.
      Keep secrets out of the guest.", in the same details as the block,
      and the page says neither anywhere else.
    - Every link on the page that names the runtime, hidden or not, names
      exactly the pinned version: the release page, a release download of
      the pinned tag, or a file under runtime_url. "latest" never passes.

    People still review what CSS can hide."""
    expected = block(pin, rows)
    for page in pages:
        text = Path(page).read_text()
        reader = Visible()
        reader.feed(text)
        reader.close()
        require(text.count(expected) == 1, f'{page}: the runtime block is missing, changed or repeated')
        blocks = [entry for entry in reader.blocks if entry['runtime'] == pin['tag']]
        require(len(reader.blocks) == len(blocks) == 1, f'{page}: expected one runtime block, for {pin["tag"]}')
        require(blocks[0]['sources'], f'{page}: the runtime block is hidden or outside the Source and licences section')
        panels = blocks[0]['panels']
        require(len(panels) == 1 and isinstance(panels[0], dict) and not panels[0]['inside'],
                f'{page}: the runtime block must be in one details, and in no other closed panel')
        require(not panels[0]['open'], f'{page}: the details around the runtime block must be closed by default')
        require(panels[0]['visible'] and ' '.join(filter(None, panels[0]['summary'])) == 'Source and licences',
                f'{page}: the details around the runtime block needs a visible summary, "Source and licences"')
        sources = [link for link in reader.links if link['sources']]
        for url, *_ in rows['sources']:
            require(any(link['href'] == url for link in sources), f'{page}: no visible link to {url} in the block')
        require(start_link(reader), f'{page}: no visible "Source and licences" link to the block beside a Run button')
        first = reader.source_text[0]
        require(first[0] == WARNINGS and first[1] == panels,
                f'{page}: the Source and licences section must start with "{WARNINGS}"')
        for warning in ('Use trusted code only', 'Keep secrets out of the guest'):
            require(sum(run.count(warning) for run in reader.text) == 1, f'{page}: "{warning}" must appear once')
        wrong = [href for href, ok in runtime_links(pin, reader.all_links) if not ok]
        require(not wrong, f'{page}: links that do not name the pinned runtime: ' + ', '.join(wrong))
    print('All', len(pages), 'pages pass the static HTML rules')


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
    elif command == 'fill' and len(args) == 1:
        fill(pin, rows_from(pin, args[0]), site_pages())
    elif command == 'html' and args:
        check_html(pin, rows_from(pin, args[0]), args[1:] or site_pages())
    else:
        raise SystemExit(__doc__)


def cli(argv):
    """main, with a plain message instead of a traceback when a check fails
    or a host does not answer."""
    try:
        main(argv)
    except urllib.error.HTTPError as error:
        raise SystemExit(f'Check failed: HTTP {error.code} {error.reason} from {error.url}')
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        raise SystemExit(f'Check failed: no answer ({getattr(error, "reason", error)}). This is transient; try again later.')
    except (ValueError, KeyError, TypeError) as error:
        raise SystemExit('Check failed: ' + str(error))


if __name__ == '__main__':
    cli(sys.argv[1:])
