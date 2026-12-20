"""Run the offline preview tool on a small inventory and check what it serves."""
import hashlib
import http.client
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

PREVIEW = Path(__file__).resolve().parent.parent/'experiments/rc6/static/preview.py'
LISTED = {
    'c-foundry/index.html': b'home',
    'c-foundry/course.css': b'css',
    'c-foundry/chapters/first-program/index.html': b'chapter',
    'c-foundry/linux/site/index.html': b'linux',
}


class Preview(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for name, data in LISTED.items():
            (self.root/'web'/name).parent.mkdir(parents=True, exist_ok=True)
            (self.root/'web'/name).write_bytes(data)
        # Present on disk but not listed, so never served.
        (self.root/'web/c-foundry/chapters/draft').mkdir(parents=True)
        (self.root/'web/c-foundry/chapters/draft/index.html').write_bytes(b'draft')
        (self.root/'secret').mkdir()
        (self.root/'secret/index.html').write_bytes(b'secret')
        rows = ''.join(f'{hashlib.sha256(d).hexdigest()}  {n}\n' for n, d in sorted(LISTED.items()))
        (self.root/'SHA256SUMS').write_text(rows)
        self.pin = hashlib.sha256(rows.encode()).hexdigest()

    def start(self, pin=None):
        server = subprocess.Popen([sys.executable, '-I', '-B', str(PREVIEW), pin or self.pin],
                                  cwd=self.root, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        self.addCleanup(server.stderr.close)
        self.addCleanup(server.stdout.close)
        self.addCleanup(server.wait, 10)
        self.addCleanup(server.terminate)
        line = server.stdout.readline()
        self.assertRegex(line, r'^http://127\.0\.0\.1:[0-9]+/c-foundry/\n$')
        self.port = int(line.split(':')[2].split('/')[0])

    def get(self, path, method='GET', headers=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=10)
        self.addCleanup(conn.close)
        conn.request(method, path, headers=headers or {})
        response = conn.getresponse()
        return response, response.read()

    def test_file_and_home(self):
        self.start()
        for path, body in (('/c-foundry/course.css', b'css'), ('/c-foundry/', b'home'),
                           ('/c-foundry/chapters/first-program/index.html', b'chapter')):
            response, data = self.get(path)
            self.assertEqual((response.status, data), (200, body), path)
            self.assertEqual(response.getheader('Cache-Control'), 'no-store')
            self.assertEqual(response.getheader('X-Frame-Options'), 'DENY')
            self.assertEqual(response.getheader('Cross-Origin-Resource-Policy'), 'same-origin')

    def test_folder_with_slash(self):
        self.start()
        response, data = self.get('/c-foundry/chapters/first-program/')
        self.assertEqual((response.status, data), (200, b'chapter'))
        self.assertEqual(response.getheader('Content-Type'), 'text/html')
        response, data = self.get('/c-foundry/chapters/first-program/', 'HEAD')
        self.assertEqual((response.status, data, response.getheader('Content-Length')), (200, b'', '7'))

    def test_nested_folder(self):
        self.start()
        response, data = self.get('/c-foundry/linux/site/')
        self.assertEqual((response.status, data), (200, b'linux'))

    def test_folder_without_slash_redirects(self):
        self.start()
        for path in ('/c-foundry/chapters/first-program', '/c-foundry/linux/site', '/c-foundry'):
            response, data = self.get(path)
            self.assertEqual((response.status, data), (301, b''), path)
            self.assertEqual(response.getheader('Location'), path+'/')
            self.assertEqual(response.getheader('Cache-Control'), 'no-store')
            self.assertEqual(response.getheader('X-Frame-Options'), 'DENY')

    def test_missing_folder(self):
        self.start()
        for path in ('/c-foundry/chapters/', '/c-foundry/chapters', '/c-foundry/chapters/draft/',
                     '/c-foundry/chapters/draft', '/c-foundry/nothing/', '/', '/c-foundry/course.css/',
                     '/c-foundry/chapters/first-program/?x=1'):
            response, _ = self.get(path)
            self.assertEqual(response.status, 404, path)
            self.assertIsNone(response.getheader('Location'), path)

    def test_traversal_refused(self):
        self.start()
        for path in ('/secret/', '/secret', '/c-foundry/../secret/', '/c-foundry/../secret',
                     '/c-foundry/chapters/../../secret/', '/c-foundry/%2e%2e/secret/',
                     '/c-foundry/chapters/first-program/..', '/c-foundry/chapters/first-program/../',
                     '/c-foundry/./', '/../SHA256SUMS'):
            response, data = self.get(path)
            self.assertEqual(response.status, 404, path)
            self.assertNotIn(b'secret', data, path)
            self.assertIsNone(response.getheader('Location'), path)

    def test_no_redirect_to_another_host(self):
        self.start()
        for path in ('//c-foundry', '//c-foundry/chapters/first-program', '///c-foundry'):
            response, _ = self.get(path)
            self.assertFalse((response.getheader('Location') or '/').startswith('//'), path)

    def test_other_host_or_site_refused(self):
        self.start()
        response, _ = self.get('/c-foundry/chapters/first-program/', headers={'Host': 'localhost:%d' % self.port})
        self.assertEqual(response.status, 403)
        response, _ = self.get('/c-foundry/chapters/first-program', headers={'Sec-Fetch-Site': 'cross-site'})
        self.assertEqual(response.status, 403)

    def test_inventory_mismatch(self):
        result = subprocess.run([sys.executable, '-I', '-B', str(PREVIEW), '0'*64],
                                cwd=self.root, capture_output=True, text=True, timeout=30)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Inventory mismatch', result.stderr)
        (self.root/'web/c-foundry/course.css').write_bytes(b'changed')
        result = subprocess.run([sys.executable, '-I', '-B', str(PREVIEW), self.pin],
                                cwd=self.root, capture_output=True, text=True, timeout=30)
        self.assertIn('File mismatch', result.stderr)


if __name__ == '__main__':
    unittest.main()
