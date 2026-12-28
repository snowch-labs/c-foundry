"""Unit tests for runtime_pin.py. No network: a local server stands in."""
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
from pathlib import Path
import re
import sys
import tempfile
import threading
import unittest
from unittest import mock
import urllib.error

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import runtime_pin  # noqa: E402

REPO = 'snowch-labs/runtime-linux'
TAG = 'runtime-linux-v0.2.0-rc.1'
COMMIT = 'e' * 40
DOWNLOAD = f'https://github.com/{REPO}/releases/download/{TAG}/'
FILES = {'frame.html': b'<!doctype html>frame', 'v86.wasm': b'\0asm-bytes', 'LICENSE': b'MIT licence text\n',
         'terms.html': b'<!doctype html>terms'}
# Each reviewed runtime's offline archive (size and SHA-256 of the release
# asset) and the size of its full save (the sum of offline-manifest.json).
# The save panel shows them, so a pin move needs a new row and new values there.
ARCHIVES = {
    'runtime-linux-v0.2.0-rc.1': (1_110_272_000, '3b02911da7f8a287733f2f6c4b8c77929fb674fe59f5724ca135772c91d39e3d',
                                  316_485_922),
    'runtime-linux-v0.2.0-rc.2': (1_110_814_720, '907988ee22e72b85f597dde73ba39aed1ca4e84a6a8f08c24bb2718ba8dda84d',
                                  316_943_937),
    'runtime-linux-v0.2.0-rc.3': (1_111_214_080, '307870b9c1890aa1fd05ab2aec5427c0eeed1c390766377578b742b1c29ccdd3',
                                  317_273_300),
    'runtime-linux-v0.2.0-rc.4': (1_119_682_560, '72d78cff08a714a92d7e680ca7efee3962346d18749ecde8ac5456b3cf0b8e09',
                                  317_304_549),
    'runtime-linux-v0.2.0-rc.5': (1_129_031_680, 'de5feed4ffce9c54723a6afe7f80fcee374415573846affcf3c9590d38fece06',
                                  323_352_455),
}
KINDS = {'LICENSE': 'licence', 'terms.html': 'notice'}
SOURCE = b'source bytes'


def sha(data):
    return sha256(data).hexdigest()


def inventory(**change):
    rows = [{'kind': KINDS.get(name, 'runtime'), 'path': 'runtime-linux/v0.2.0-rc.1/' + name,
             'size': len(data), 'sha256': sha(data)} for name, data in FILES.items()]
    rows.append({'kind': 'source', 'url': DOWNLOAD + 'source.tar.gz', 'size': len(SOURCE), 'sha256': sha(SOURCE)})
    data = {'runtime': 'runtime-linux', 'tag': TAG, 'version': 'v0.2.0-rc.1', 'commit': COMMIT, 'files': rows,
            'components': [], 'licences': {}}
    data.update(change)
    return json.dumps(data).encode()


def sums(text=None):
    if text is not None:
        return text
    lines = [f'{sha(data)}  runtime-linux/v0.2.0-rc.1/{name}' for name, data in FILES.items()]
    lines.append(f'{sha(SOURCE)}  source.tar.gz')
    return '\n'.join(lines) + '\n'


def pin(body=None, url='https://snowch-labs.github.io/runtime-linux/v0.2.0-rc.1/'):
    body = inventory() if body is None else body
    return {'repository': REPO, 'tag': TAG, 'commit': COMMIT, 'inventory_sha256': sha(body), 'runtime_url': url,
            'name': 'runtime-linux', 'version': 'v0.2.0-rc.1'}


def write_pin(directory, entry):
    path = Path(directory) / 'runtime.json'
    path.write_text(json.dumps(entry))
    return path


class Pin(unittest.TestCase):
    def entry(self, **change):
        entry = {k: v for k, v in pin().items() if k in runtime_pin.KEYS}
        entry.update(change)
        return {'runtimes': [entry]}

    def load(self, data):
        with tempfile.TemporaryDirectory() as temp:
            return runtime_pin.load_pin(write_pin(temp, data))

    def test_repository_pin_is_valid(self):
        loaded = runtime_pin.load_pin(Path(__file__).resolve().parent.parent / 'runtime.json')
        self.assertEqual(loaded['version'], 'v0.2.0-rc.5')
        self.assertEqual(loaded['runtime_url'], 'https://snowch-labs.github.io/runtime-linux/v0.2.0-rc.5/')

    def test_accepts_a_good_pin(self):
        self.assertEqual(self.load(self.entry())['name'], 'runtime-linux')

    def test_refuses_bad_pins(self):
        bad = [
            {'runtimes': []},
            {'runtimes': [self.entry()['runtimes'][0]] * 2},
            {**self.entry(), 'extra': 1},
            self.entry(extra='x'),
            self.entry(repository='someone/else'),
            self.entry(tag='runtime-linux-latest'),
            self.entry(commit='abc'),
            self.entry(inventory_sha256='A' * 64),
            self.entry(runtime_url='http://snowch-labs.github.io/runtime-linux/v0.2.0-rc.1/'),
            self.entry(runtime_url='https://snowch-labs.github.io/runtime-linux/v0.2.0-rc.1'),
            self.entry(runtime_url='https://snowch-labs.github.io/runtime-linux/latest/'),
            self.entry(runtime_url='https://snowch-labs.github.io/runtime-linux/v0.2.0-rc.1/?x=1'),
        ]
        for data in bad:
            with self.subTest(data=data), self.assertRaises((ValueError, KeyError, TypeError)):
                self.load(data)

    def test_the_save_panel_offers_the_pinned_versions_archive(self):
        root = Path(__file__).resolve().parent.parent
        runtime = json.loads((root / 'runtime.json').read_text())['runtimes'][0]
        repo, tag = runtime['repository'], runtime['tag']
        self.assertIn(tag, ARCHIVES, 'Review this runtime\'s offline archive and save size, then add its row')
        size, digest, save = ARCHIVES[tag]
        app = (root / 'site/app.mjs').read_text()
        panel = app[app.index('const RUNTIME_OFFLINE = {'):]
        panel = panel[:panel.index('\n};')]

        def value(pattern):
            found = re.findall(pattern, panel, re.M)
            self.assertEqual(len(found), 1, pattern)
            return found[0]

        self.assertEqual(value(r"^    url: '([^']+)',$"),
                         f'https://github.com/{repo}/releases/download/{tag}/{tag}-offline.tar')
        self.assertEqual(int(value(r'^    size: ([\d_]+),$')), size)
        self.assertEqual(value(r"^    sha256: '([0-9a-f]{64})',$"), digest)
        self.assertEqual(int(value(r'^  bytes: ([\d_]+),$')), save)
        # CI runs the browser checks on the same archive.
        self.assertIn('SHA256: ' + digest + '\n', (root / '.github/workflows/verify.yml').read_text())
        # No other runtime version is named in the app.
        self.assertEqual(set(re.findall(r'runtime-linux-v\d[\w.-]*?(?=/|-offline)', app)), {tag})


class Inventory(unittest.TestCase):
    def test_reads_rows(self):
        rows = runtime_pin.read_inventory(pin(), inventory(), sums())
        self.assertEqual(sorted(r[0] for r in rows['pages']), sorted(FILES))
        self.assertEqual(rows['sources'][0][1], 'source.tar.gz')

    def test_refuses_another_digest(self):
        with self.assertRaisesRegex(ValueError, 'pinned SHA-256'):
            runtime_pin.read_inventory(pin(), inventory() + b' ', sums())

    def test_refuses_another_tag_or_commit(self):
        for change in ({'tag': 'runtime-linux-v0.2.0-rc.2'}, {'commit': 'f' * 40}, {'version': 'v9'}):
            body = inventory(**change)
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, 'names another'):
                runtime_pin.read_inventory(pin(body), body, sums())

    def test_sums_must_match(self):
        for text in (sums().replace(sha(SOURCE), 'a' * 64), sums() + f'{"b" * 64}  extra\n',
                     '\n'.join(sums().splitlines()[1:]) + '\n'):
            with self.subTest(text=text), self.assertRaisesRegex(ValueError, 'SHA256SUMS'):
                runtime_pin.read_inventory(pin(), inventory(), text)

    def test_source_must_be_on_the_release(self):
        data = json.loads(inventory())
        data['files'][-1]['url'] = 'https://example.org/source.tar.gz'
        body = json.dumps(data).encode()
        with self.assertRaisesRegex(ValueError, 'outside the release'):
            runtime_pin.read_inventory(pin(body), body, sums())

    def test_source_names_are_safe(self):
        data = json.loads(inventory())
        data['files'][-1]['url'] = DOWNLOAD + '..'
        body = json.dumps(data).encode()
        with self.assertRaisesRegex(ValueError, 'Unsafe source file name'):
            runtime_pin.read_inventory(pin(body), body, sums().replace('source.tar.gz', '..'))

    def test_lists_are_capped(self):
        with mock.patch.object(runtime_pin, 'MAX_LIST', 100), self.assertRaisesRegex(ValueError, 'too large'):
            runtime_pin.read_inventory(pin(), inventory(), sums())

    def test_rows_stay_in_the_version_folder(self):
        data = json.loads(inventory())
        data['files'][0]['path'] = 'runtime-linux/v0.2.0-rc.1/../escape'
        body = json.dumps(data).encode()
        with self.assertRaisesRegex(ValueError, 'outside the version folder'):
            runtime_pin.read_inventory(pin(body), body, sums())


class Server:
    """Serves FILES under /runtime-linux/v0.2.0-rc.1/ and SOURCE at /source.tar.gz.

    overrides[path] may be other bytes, ('redirect', location) or
    ('fail', times, status, retry_after): fail that many times, then serve."""
    def __init__(self, refuse_head=False):
        files = {'/runtime-linux/v0.2.0-rc.1/' + k: v for k, v in FILES.items()}
        files['/source.tar.gz'] = SOURCE
        self.files, self.overrides, self.seen = files, {}, []

        outer = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_HEAD(self):
                if refuse_head:
                    self.send_response(403)
                    self.end_headers()
                    return
                self.answer(body=False)

            def do_GET(self):
                self.answer(body=True)

            def answer(self, body):
                outer.seen.append((self.path, dict(self.headers)))
                override = outer.overrides.get(self.path)
                if isinstance(override, tuple) and override[0] == 'redirect':
                    self.send_response(301)
                    self.send_header('Location', override[1])
                    self.send_header('Content-Length', '0')
                    self.end_headers()
                    return
                if isinstance(override, tuple) and override[0] == 'fail' and override[1] > 0:
                    outer.overrides[self.path] = ('fail', override[1] - 1) + override[2:]
                    self.send_response(override[2])
                    if override[3] is not None:
                        self.send_header('Retry-After', override[3])
                    self.send_header('Content-Length', '0')
                    self.end_headers()
                    return
                data = override if isinstance(override, bytes) else outer.files.get(self.path)
                if data is None:
                    self.send_response(404)
                    self.send_header('Content-Length', '0')
                    self.end_headers()
                    return
                if self.headers.get('Range') == 'bytes=0-0':
                    self.send_response(206)
                    self.send_header('Content-Range', f'bytes 0-0/{len(data)}')
                    data = data[:1]
                else:
                    self.send_response(200)
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                if body:
                    self.wfile.write(data)

        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.base = f'http://127.0.0.1:{self.server.server_address[1]}'
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


FRAME = '/runtime-linux/v0.2.0-rc.1/frame.html'


class Network(unittest.TestCase):
    def setUp(self):
        runtime_pin.LOCAL_TEST_HOSTS.add('127.0.0.1')
        self.addCleanup(runtime_pin.LOCAL_TEST_HOSTS.discard, '127.0.0.1')
        self.default_tries = runtime_pin.TRIES
        runtime_pin.TRIES = 1
        self.addCleanup(setattr, runtime_pin, 'TRIES', self.default_tries)
        sleep = mock.patch.object(runtime_pin.time, 'sleep')
        self.sleep = sleep.start()
        self.addCleanup(sleep.stop)

    def serve(self, **options):
        server = Server(**options)
        self.addCleanup(server.close)
        entry = pin(url=server.base + '/runtime-linux/v0.2.0-rc.1/')
        rows = runtime_pin.read_inventory(pin(), inventory(), sums())
        rows['sources'] = [(server.base + '/source.tar.gz', 'source.tar.gz', len(SOURCE), sha(SOURCE))]
        return server, entry, rows

    def test_pages_pass(self):
        _, entry, rows = self.serve()
        runtime_pin.check_pages(entry, rows, workers=2)

    def test_pages_refuse_changed_bytes_redirects_and_missing_files(self):
        same_length = bytes([FILES['frame.html'][0] ^ 1]) + FILES['frame.html'][1:]
        cases = {
            'other length': b'changed',
            'same length': same_length,
            # The address it leads to serves the listed bytes, so only the
            # redirect itself is wrong.
            'redirect to good bytes': ('redirect', '/elsewhere/frame.html'),
            'missing': None,
        }
        for case, override in cases.items():
            server, entry, rows = self.serve()
            server.files['/elsewhere/frame.html'] = FILES['frame.html']
            if override is None:
                del server.files[FRAME]
            else:
                server.overrides[FRAME] = override
            with self.subTest(case=case), self.assertRaisesRegex(ValueError, 'frame.html'):
                runtime_pin.check_pages(entry, rows, workers=2)

    def test_retries_then_succeeds(self):
        runtime_pin.TRIES = self.default_tries
        server, entry, rows = self.serve()
        server.overrides[FRAME] = ('fail', 2, 503, '3')
        self.assertEqual(runtime_pin.request(server.base + FRAME).read(), FILES['frame.html'])
        self.assertEqual([c.args[0] for c in self.sleep.call_args_list], [3, 3])
        server.overrides['/source.tar.gz'] = ('fail', 1, 429, None)
        runtime_pin.check_sources(rows)

    def test_gives_up_and_does_not_retry_a_definite_answer(self):
        runtime_pin.TRIES = self.default_tries
        server, _, _ = self.serve()
        server.overrides[FRAME] = ('fail', 100, 503, None)
        with self.assertRaises(urllib.error.HTTPError):
            runtime_pin.request(server.base + FRAME)
        self.assertEqual(len([s for s in server.seen if s[0] == FRAME]), runtime_pin.TRIES)
        server.seen.clear()
        with self.assertRaises(urllib.error.HTTPError):
            runtime_pin.request(server.base + '/missing')
        self.assertEqual(len(server.seen), 1)

    def test_retry_wait(self):
        def wait(value, attempt=1):
            headers = {} if value is None else {'Retry-After': value}
            return runtime_pin.retry_wait(urllib.error.HTTPError('u', 503, 'x', headers, None), attempt)
        self.assertEqual(wait('3'), 3)
        self.assertEqual(wait('86400'), runtime_pin.MAX_WAIT)
        self.assertEqual(wait('Wed, 21 Oct 2026 07:28:00 GMT', 2), 10)
        self.assertEqual(wait('-1', 3), 15)
        self.assertEqual(wait(None, 1), 5)
        self.assertEqual(wait('0'), 1)

    def test_token_only_to_the_api_host(self):
        server, _, _ = self.serve()
        runtime_pin.request(server.base + FRAME, token='secret').read()
        self.assertNotIn('Authorization', server.seen[-1][1])

        calls = []

        class Opener:
            def open(self, req, timeout):
                calls.append(req)
                response = io.BytesIO(b'{}')
                response.geturl = lambda: req.full_url
                return response

        with mock.patch.object(runtime_pin, 'opener', side_effect=lambda follow: calls.append(follow) or Opener()):
            runtime_pin.request('https://api.github.com/repos/x/y', token='secret')
            runtime_pin.request('https://github.com/x/y/releases/download/t/a', token='secret')
        self.assertEqual(calls[0], False)
        self.assertEqual(calls[1].get_header('Authorization'), 'Bearer secret')
        self.assertEqual(calls[2], True)
        self.assertIsNone(calls[3].get_header('Authorization'))

    def test_sources_by_size_with_head(self):
        _, _, rows = self.serve()
        runtime_pin.check_sources(rows)

    def test_sources_by_size_when_head_is_refused(self):
        _, _, rows = self.serve(refuse_head=True)
        runtime_pin.check_sources(rows)

    def test_sources_wrong_size(self):
        server, _, rows = self.serve()
        server.overrides['/source.tar.gz'] = SOURCE + b'!'
        with self.assertRaisesRegex(ValueError, 'source.tar.gz'):
            runtime_pin.check_sources(rows)

    def test_sources_in_full(self):
        server, _, rows = self.serve()
        runtime_pin.check_sources(rows, full=True)
        server.overrides['/source.tar.gz'] = b'x' * len(SOURCE)
        with self.assertRaisesRegex(ValueError, 'not the listed bytes'):
            runtime_pin.check_sources(rows, full=True)


class Response(io.BytesIO):
    def __init__(self, url, data):
        super().__init__(data)
        self.url, self.headers = url, {'Content-Length': str(len(data))}

    def geturl(self):
        return self.url


class Release(unittest.TestCase):
    """fetch_release with request stubbed: checks 1 and 2 and the reporting route."""
    API = f'https://api.github.com/repos/{REPO}'

    def routes(self, **change):
        tag_object = {'type': 'tag', 'sha': 't' * 40, 'url': f'{self.API}/git/tags/{"t" * 40}'}
        routes = {
            f'{self.API}/releases/tags/{TAG}': {'prerelease': True, 'draft': False},
            f'{self.API}/git/ref/tags/{TAG}': {'object': {'type': 'commit', 'sha': COMMIT}},
            f'{self.API}/git/tags/{"t" * 40}': {'object': {'type': 'commit', 'sha': COMMIT}},
            f'https://raw.githubusercontent.com/{REPO}/{COMMIT}/release/site.json':
                {'report': runtime_pin.RUNTIMES[REPO]['report']},
            DOWNLOAD + 'inventory.json': inventory(),
            DOWNLOAD + 'SHA256SUMS': sums().encode(),
        }
        if change.pop('annotated', False):
            routes[f'{self.API}/git/ref/tags/{TAG}'] = {'object': tag_object}
        routes.update(change)
        return routes

    def fetch(self, routes):
        def request(url, **options):
            body = routes[url]
            return Response(url, body if isinstance(body, bytes) else json.dumps(body).encode())
        with mock.patch.object(runtime_pin, 'request', side_effect=request), tempfile.TemporaryDirectory() as temp:
            rows = runtime_pin.fetch_release(pin(), temp)
            self.assertEqual((Path(temp) / 'inventory.json').read_bytes(), inventory())
            return rows

    def test_passes(self):
        self.assertEqual(len(self.fetch(self.routes())['pages']), len(FILES))

    def test_annotated_tag_resolving_to_the_pin_passes(self):
        self.fetch(self.routes(annotated=True))

    def test_refuses(self):
        api, other = self.API, {'object': {'type': 'commit', 'sha': 'f' * 40}}
        cases = {
            'draft': ({f'{api}/releases/tags/{TAG}': {'prerelease': True, 'draft': True}}, 'published prerelease'),
            'full release': ({f'{api}/releases/tags/{TAG}': {'prerelease': False, 'draft': False}},
                             'published prerelease'),
            'tag at another commit': ({f'{api}/git/ref/tags/{TAG}': other}, 'pinned commit'),
            'annotated tag at another commit': ({'annotated': True, f'{api}/git/tags/{"t" * 40}': other},
                                                'pinned commit'),
            'another reporting route': ({f'https://raw.githubusercontent.com/{REPO}/{COMMIT}/release/site.json':
                                         {'report': 'https://example.org/report'}}, 'reporting route'),
            'another inventory': ({DOWNLOAD + 'inventory.json': inventory() + b' '}, 'pinned SHA-256'),
        }
        for case, (change, message) in cases.items():
            with self.subTest(case=case), self.assertRaisesRegex(ValueError, message):
                self.fetch(self.routes(**change))

    def test_annotated_tag_must_point_into_the_api(self):
        routes = self.routes(annotated=True)
        routes[f'{self.API}/git/ref/tags/{TAG}']['object']['url'] = 'https://example.org/tag'
        with self.assertRaisesRegex(ValueError, 'tag object'):
            self.fetch(routes)

    def test_read_limited(self):
        response = Response('https://x/inventory.json', b'x' * 101)
        response.headers = {}
        with mock.patch.object(runtime_pin, 'MAX_LIST', 100), self.assertRaisesRegex(ValueError, 'too large'):
            runtime_pin.read_limited(response)
        self.assertEqual(runtime_pin.read_limited(Response('https://x/a', b'x' * 100), 100), b'x' * 100)

    def test_refuses_a_large_inventory(self):
        with mock.patch.object(runtime_pin, 'MAX_LIST', 100), self.assertRaisesRegex(ValueError, 'too large'):
            self.fetch(self.routes())


class Site(unittest.TestCase):
    def check(self, files):
        rows = runtime_pin.read_inventory(pin(), inventory(), sums())
        with tempfile.TemporaryDirectory() as temp:
            for name, data in files.items():
                (Path(temp) / name).parent.mkdir(parents=True, exist_ok=True)
                (Path(temp) / name).write_bytes(data)
            runtime_pin.check_site(rows, temp)

    def test_lessons_pass_and_the_course_licence_is_allowed_and_printed(self):
        with mock.patch('sys.stdout', new_callable=io.StringIO) as out:
            self.check({'index.html': b'<p>lesson</p>', 'app.mjs': b'export {}', 'LICENSE.txt': FILES['LICENSE']})
        self.assertIn("Allowed: site/LICENSE.txt has the same bytes as the runtime's licence row LICENSE", out.getvalue())

    def test_refuses_runtime_files(self):
        tar = bytearray(512)
        tar[257:262] = b'ustar'
        bad = {'x/linux.bin': b'kernel', 'v86.mjs': b'x', 'a.txt': b'\x7fELF...', 'b.txt': b'\0asm..',
               'c.txt': b'\x1f\x8b..', 'd.txt': bytes(tar), 'e.txt': b'070701...', 'copy.html': FILES['frame.html'],
               # A match on a notice row alone is never allowed, and a licence text only under its named course file.
               'terms.html': FILES['terms.html'], 'LICENSE.txt': FILES['terms.html'],
               'COPYING.txt': FILES['LICENSE'], 'docs/LICENSE.txt': FILES['LICENSE']}
        for name, data in bad.items():
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'forbidden'):
                self.check({name: data})

    def test_a_licence_that_the_runtime_repeats_as_a_notice_is_allowed(self):
        row = ('LICENSE', 3, sha(b'MIT'), 'licence')
        with tempfile.TemporaryDirectory() as temp:
            (Path(temp) / 'LICENSE.txt').write_bytes(b'MIT')

            def check(*rows):
                runtime_pin.check_site({'pages': list(rows), 'sources': []}, temp)

            def again(kind):
                return ('licences/x/MIT.txt', 3, sha(b'MIT'), kind)
            with mock.patch('sys.stdout', new_callable=io.StringIO) as out:
                check(row, again('notice'))
            self.assertIn('licence row LICENSE, notice row licences/x/MIT.txt', out.getvalue())
            for rows in ((row, again('runtime')), (row, again('source')), (again('notice'),)):
                with self.subTest(rows=rows), self.assertRaisesRegex(ValueError, 'forbidden'):
                    check(*rows)

    def test_licence_must_match_the_named_row(self):
        with mock.patch.dict(runtime_pin.COURSE_LICENCES, {'LICENSE.txt': 'terms.html'}), \
                self.assertRaisesRegex(ValueError, 'licence row'):
            self.check({'LICENSE.txt': FILES['LICENSE']})


class Cli(unittest.TestCase):
    def test_plain_messages(self):
        cases = {
            urllib.error.URLError('connection refused'): 'no answer',
            urllib.error.HTTPError('https://x/y', 404, 'Not Found', {}, None): 'HTTP 404',
            ValueError('The tag is not a published prerelease'): 'Check failed: The tag',
        }
        for error, message in cases.items():
            with self.subTest(error=error), mock.patch.object(runtime_pin, 'main', side_effect=error), \
                    self.assertRaises(SystemExit) as raised:
                runtime_pin.cli(['release', 'x'])
            self.assertIn(message, str(raised.exception.code))


class Block(unittest.TestCase):
    def setUp(self):
        self.pin = pin()
        self.rows = runtime_pin.read_inventory(self.pin, inventory(), sums())
        self.block = runtime_pin.block(self.pin, self.rows)

    def test_block_holds_every_item(self):
        for text in ('runtime-linux v0.2.0-rc.1', self.pin['runtime_url'] + 'index.html',
                     'Complete corresponding source for exactly this version', DOWNLOAD + 'source.tar.gz',
                     f'{len(SOURCE):,} bytes', sha(SOURCE), f'https://github.com/{REPO}/releases/tag/{TAG}',
                     runtime_pin.RUNTIMES[REPO]['report']):
            self.assertIn(text, self.block)
        self.assertNotIn('latest', self.block)

    HEADER = '<header><a href="./">C Foundry</a><div class="header-actions"></div></header>'
    WARN = '<p>Use trusted code only. Keep secrets out of the guest.</p>'
    OPEN = ('<details class="source-details"><summary><h2>Source and licences</h2></summary>'
            '<section id="source-and-licences" class="source-block">')

    def page(self, inside, header=None, warnings=None, extra=''):
        return ((self.HEADER if header is None else header) + '<main>' + extra + '</main><footer>' + self.OPEN +
                (self.WARN if warnings is None else warnings) + inside + '</section></details></footer>')

    def check(self, text):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'index.html'
            path.write_text(text)
            runtime_pin.check_html(self.pin, self.rows, [path])

    def refused(self, text, message):
        with self.subTest(message=message, text=text[:400]), self.assertRaisesRegex(ValueError, message):
            self.check(text)

    def test_html_check(self):
        self.check(self.page(self.block))
        self.refused(self.page(''), 'block is missing')
        self.refused(self.page(self.block * 2), 'block is missing, changed or repeated')
        self.refused(self.block + self.page(''), 'outside the Source and licences section')
        self.refused(self.page(self.block.replace('bytes', 'B')), 'block is missing')

    def test_the_block_must_be_visible(self):
        # As pipeline.py's Visible class reads a page: script, style, template,
        # hidden elements and comments do not count. A closed <details> does
        # (the owner's decision of 2026-12-21).
        for before, after in (('<div hidden>', '</div>'), ('<template>', '</template>'), ('<!--', '-->'),
                              ('<script type="text/plain">', '</script>'), ('<div hidden/>', '')):
            self.refused(self.page(before + self.block + after), 'one runtime block|hidden or outside')

    LINK = '<a href="#source-and-licences" data-source-link>Source and licences</a>'

    def test_the_link_beside_run(self):
        none = 'no visible "Source and licences" link'
        run = '<button disabled data-build>Build and run</button>'
        bare = '<header><a href="./">C Foundry</a></header>'
        def page(extra):
            return self.page(self.block, header=bare, extra=extra)
        self.check(page('<p>' + run + self.LINK + '<span>GCC</span></p>'))
        # A page with no Run or Start button starts nothing by itself, and needs no link.
        self.check(page(''))
        self.check(page('<p><button>Check answer</button><button>Start again</button></p>'))
        # In doubt it refuses: whatever a run control is called, and also when it is hidden.
        for control in ('<button data-build>Try it</button>', '<a href="#" data-build>Build and run</a>',
                        '<input type="submit" data-build>', '<button data-build hidden>Build and run</button>'):
            self.refused(page('<p>' + control + '</p>'), none)
        for buttons in ('<button>Run</button><button>Step</button><button hidden>Stop</button>',
                        '<button>Step</button> <button><svg></svg> Run</button>', '<button aria-label="Run">&#9654;</button>',
                        '<button>Compile and run</button><button>Run last build</button>', '<button>Start Linux and run it</button>'):
            with self.subTest(buttons=buttons):
                self.check(page('<div>' + buttons + self.LINK + '</div><p><button>Reset</button></p>'))
                self.refused(page('<div>' + buttons + '</div><p><button>Reset</button>' + self.LINK + '</p>'), none)
        # Without a Run button, beside Start.
        start = '<p><button>Start Linux</button>'
        self.check(page(start + self.LINK + '</p>'))
        self.refused(page(start + '</p>' + self.LINK), none)
        self.refused(page(start + self.LINK + '</p><p>' + run + '</p>'), none)
        # Loose at the end of main, with Run directly in main, or after other text.
        self.refused(page(run + '<p>Text</p>' + self.LINK), none)
        self.refused(page(run + 'Text' + self.LINK), none)
        self.refused(page(run + '<button>Stop run</button><br><button>Stop run</button>' + self.LINK), none)
        # Never neither, and never one the reader cannot see or that is not beside Run.
        self.refused(page('<p>' + run + '</p>'), none)
        self.refused(page('<p>' + run + '</p><p>' + self.LINK + '</p>'), none)
        self.refused(page('<p hidden>' + run + self.LINK + '</p>'), none)
        self.refused(page('<p>' + run + self.LINK.replace('<a ', '<a hidden ') + '</p>'), none)
        self.refused(page('<p>' + run + self.LINK.replace('#source-and-licences', '#top') + '</p>'), none)
        self.refused(page('<p>' + run + self.LINK.replace('>Source and licences<', '>Sources<') + '</p>'), none)
        for tag in ('details', 'dialog', 'menu'):
            self.refused(page(f'<{tag}><p>' + run + self.LINK + f'</p></{tag}>'), none)
        # A link inside the block leads nowhere new.
        self.refused(self.page(self.block + '<p>' + run + self.LINK + '</p>', header=bare), none)

    def test_the_warnings(self):
        start = 'must start with'
        self.refused(self.page(self.block, warnings=''), start)
        self.refused(self.page('<p>Linux.</p>' + self.WARN + self.block, warnings=''), start)
        self.refused(self.page(self.block + self.WARN, warnings=''), start)
        self.refused(self.page(self.block, warnings='<p>Use trusted <b>code</b> only. Keep secrets out of the guest.</p>'), start)
        self.refused(self.page(self.block, warnings='<p hidden>Use trusted code only. Keep secrets out of the guest.</p>'), start)
        self.refused(self.page(self.block, extra=self.WARN), 'must appear once')
        self.refused(self.page(self.WARN + self.block), 'must appear once')
        self.refused(self.page(self.block, extra='<p>Keep secrets out of the guest.</p>'), 'must appear once')

    def test_every_runtime_link_names_the_pin(self):
        url = self.pin['runtime_url']
        for good in (url + 'terms.html', '/runtime-linux/v0.2.0-rc.1/index.html', DOWNLOAD + 'offline.tar',
                     f'https://github.com/{REPO}/releases/tag/{TAG}', 'https://github.com/snowch-labs/c-foundry'):
            with self.subTest(good=good):
                self.check(self.page(self.block, extra=f'<a href="{good}">x</a>'))
        for bad in (url.replace('rc.1', 'rc.2') + 'index.html', '/runtime-linux/v0.1.0/index.html',
                    'https://snowch-labs.github.io/runtime-linux/', f'https://github.com/{REPO}/releases/latest',
                    f'https://github.com/{REPO}/releases/download/runtime-linux-v0.2.0-rc.2/source.tar.gz',
                    f'https://github.com/{REPO}'):
            # A hidden link counts too: a script could show it.
            for wrap in ('{}', '<div hidden>{}</div>'):
                self.refused(self.page(self.block, extra=wrap.format(f'<a href="{bad}">x</a>')), 'do not name the pinned runtime')

    def test_block_fits_a_closed_disclosure(self):
        # The owner's decision of 2026-12-21: the section shows one line, a
        # <summary>, and opens without scripts. The page holds the wrapper.
        for tag in ('<details', '<summary', '<h2', ' hidden', ' open', '<script', '<section'):
            self.assertNotIn(tag, self.block)
        self.check(self.page(self.block + '<div id="release-sources" data-release hidden></div>'))

    def test_the_block_is_in_one_closed_details(self):
        page, SECTION = self.page(self.block), '<section id="source-and-licences" class="source-block">'
        one = 'must be in one details, and in no other closed panel'
        self.refused(page.replace(self.OPEN, SECTION).replace('</details>', ''), one)
        for before, after in (('<details open><summary>More</summary>', '</details>'), ('<dialog>', '</dialog>'),
                              ('<menu>', '</menu>'), ('<div popover>', '</div>')):
            self.refused(page.replace('<footer>', '<footer>' + before).replace('</footer>', after + '</footer>'), one)
            self.refused(page.replace(SECTION, SECTION + before).replace('</section>', after + '</section>'), one)
        self.refused(page.replace('<details class', '<details open class'), 'closed by default')
        for bad in ('', '<summary>Details</summary>', '<summary hidden>Source and licences</summary>'):
            self.refused(page.replace('<summary><h2>Source and licences</h2></summary>', bad), 'needs a visible summary')
        for hidden in ('hidden', 'hidden="until-found"'):
            self.refused(page.replace('<details class', f'<details {hidden} class'), 'one runtime block|hidden or outside')

    def test_the_warnings_are_in_no_other_closed_panel(self):
        for before, after in (('<details>', '</details>'), ('<details open><summary>Safety</summary>', '</details>'),
                              ('<dialog>', '</dialog>'), ('<menu>', '</menu>'), ('<div popover="manual">', '</div>')):
            self.refused(self.page(self.block, warnings=before + self.WARN + after), 'must start with')
        # In plain sight beside Build and run, they are not in the section.
        self.refused(self.page(self.block, warnings='', extra=self.WARN), 'must start with')

    def test_fill_replaces_only_the_block(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'index.html'
            old = self.block.replace('v0.2.0-rc.1', 'v0.1.0').replace(sha(SOURCE), 'f' * 64)
            path.write_text(self.page(old + '<p>This course</p>'))
            runtime_pin.fill(self.pin, self.rows, [path])
            self.assertEqual(path.read_text(), self.page(self.block + '<p>This course</p>'))
            path.write_text(self.page(''))
            with self.assertRaisesRegex(ValueError, 'expected one runtime block'):
                runtime_pin.fill(self.pin, self.rows, [path])

    def test_megabytes(self):
        self.assertEqual(runtime_pin.megabytes(790303732), '790 MB')
        self.assertEqual(runtime_pin.megabytes(1925120), '1.9 MB')
        self.assertEqual(runtime_pin.megabytes(174164), '174 KB')
        self.assertEqual(runtime_pin.megabytes(9573), '9.6 KB')


if __name__ == '__main__':
    unittest.main()
