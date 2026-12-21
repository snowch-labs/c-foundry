"""Unit tests for runtime_pin.py. No network: a local server stands in."""
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import runtime_pin  # noqa: E402

REPO = 'snowch-labs/runtime-linux'
TAG = 'runtime-linux-v0.2.0-rc.1'
COMMIT = 'e' * 40
DOWNLOAD = f'https://github.com/{REPO}/releases/download/{TAG}/'
FILES = {'frame.html': b'<!doctype html>frame', 'v86.wasm': b'\0asm-bytes', 'LICENSE': b'MIT licence text\n'}
SOURCE = b'source bytes'


def sha(data):
    return sha256(data).hexdigest()


def inventory(**change):
    rows = [{'kind': 'licence' if name == 'LICENSE' else 'runtime', 'path': 'runtime-linux/v0.2.0-rc.1/' + name,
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
        self.assertEqual(loaded['version'], 'v0.2.0-rc.1')
        self.assertEqual(loaded['runtime_url'], 'https://snowch-labs.github.io/runtime-linux/v0.2.0-rc.1/')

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

    def test_rows_stay_in_the_version_folder(self):
        data = json.loads(inventory())
        data['files'][0]['path'] = 'runtime-linux/v0.2.0-rc.1/../escape'
        body = json.dumps(data).encode()
        with self.assertRaisesRegex(ValueError, 'outside the version folder'):
            runtime_pin.read_inventory(pin(body), body, sums())


class Server:
    """Serves FILES under /runtime-linux/v0.2.0-rc.1/ and SOURCE at /source.tar.gz."""
    def __init__(self, refuse_head=False):
        files = {'/runtime-linux/v0.2.0-rc.1/' + k: v for k, v in FILES.items()}
        files['/source.tar.gz'] = SOURCE
        self.files, self.overrides = files, {}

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
                override = outer.overrides.get(self.path)
                if override == 'redirect':
                    self.send_response(301)
                    self.send_header('Location', self.path + '/')
                    self.end_headers()
                    return
                data = override if isinstance(override, bytes) else outer.files.get(self.path)
                if data is None:
                    self.send_response(404)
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


class Network(unittest.TestCase):
    def setUp(self):
        runtime_pin.LOCAL_TEST_HOSTS.add('127.0.0.1')
        self.addCleanup(runtime_pin.LOCAL_TEST_HOSTS.discard, '127.0.0.1')
        self.old_tries = runtime_pin.TRIES
        runtime_pin.TRIES = 1
        self.addCleanup(setattr, runtime_pin, 'TRIES', self.old_tries)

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
        for override in (b'changed', 'redirect', None):
            server, entry, rows = self.serve()
            path = '/runtime-linux/v0.2.0-rc.1/frame.html'
            if override is None:
                del server.files[path]
            else:
                server.overrides[path] = override
            with self.subTest(override=override), self.assertRaisesRegex(ValueError, 'frame.html'):
                runtime_pin.check_pages(entry, rows, workers=2)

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


class Site(unittest.TestCase):
    def check(self, files):
        rows = runtime_pin.read_inventory(pin(), inventory(), sums())
        with tempfile.TemporaryDirectory() as temp:
            for name, data in files.items():
                (Path(temp) / name).parent.mkdir(parents=True, exist_ok=True)
                (Path(temp) / name).write_bytes(data)
            runtime_pin.check_site(rows, temp)

    def test_lessons_pass_and_a_shared_licence_text_is_allowed(self):
        self.check({'index.html': b'<p>lesson</p>', 'app.mjs': b'export {}', 'LICENSE.txt': FILES['LICENSE']})

    def test_refuses_runtime_files(self):
        tar = bytearray(512)
        tar[257:262] = b'ustar'
        bad = {'x/linux.bin': b'kernel', 'v86.mjs': b'x', 'a.txt': b'\x7fELF...', 'b.txt': b'\0asm..',
               'c.txt': b'\x1f\x8b..', 'd.txt': bytes(tar), 'e.txt': b'070701...', 'copy.html': FILES['frame.html']}
        for name, data in bad.items():
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'forbidden'):
                self.check({name: data})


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

    def page(self, inside):
        return ('<footer><section id="source-and-licences"><h2>Source and licences</h2>' + inside +
                '</section></footer>')

    def check(self, text):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'index.html'
            path.write_text(text)
            runtime_pin.check_html(self.pin, self.rows, [path])

    def test_html_check(self):
        self.check(self.page(self.block))
        for text in (self.page(''), self.page(self.block * 2), self.block + self.page(''),
                     self.page(self.block.replace('bytes', 'B'))):
            with self.subTest(text=text[:40]), self.assertRaises(ValueError):
                self.check(text)

    def test_block_fits_a_closed_disclosure(self):
        # The owner's decision of 2026-12-21: the section shows one line, a
        # <summary>, and opens without scripts. The page holds the wrapper.
        for tag in ('<details', '<summary', '<h2', ' hidden', ' open', '<script', '<section'):
            self.assertNotIn(tag, self.block)
        self.check('<footer><section id="source-and-licences" class="source-block"><details class="source-details">'
                   '<summary><h2>Source and licences</h2></summary>' + self.block +
                   '<div id="release-sources" data-release hidden></div></details></section></footer>')

    def test_megabytes(self):
        self.assertEqual(runtime_pin.megabytes(790303732), '790 MB')
        self.assertEqual(runtime_pin.megabytes(1925120), '1.9 MB')
        self.assertEqual(runtime_pin.megabytes(174164), '174 KB')
        self.assertEqual(runtime_pin.megabytes(9573), '9.6 KB')


if __name__ == '__main__':
    unittest.main()
