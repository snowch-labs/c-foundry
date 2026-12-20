import json
import re
import shutil
import subprocess
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class PilotParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.lessons = []
        self.current = None
        self.capture = None
        self.buffer = []

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        classes = values.get('class', '').split()
        if tag == 'article' and 'pilot-lesson' in classes:
            self.current = {'id': values['data-lesson'], 'code': '', 'expected': '', 'choices': 0, 'answer': None}
            self.lessons.append(self.current)
        elif self.current is not None:
            if tag == 'textarea' and 'data-code' in values:
                self.capture = 'code'
                self.buffer = []
            elif tag == 'pre' and 'data-expected' in values:
                self.capture = 'expected'
                self.buffer = []
            elif tag == 'fieldset' and 'pilot-quiz' in classes:
                self.current['answer'] = int(values['data-answer'])
            elif tag == 'input' and values.get('type') == 'radio':
                self.current['choices'] += 1

    def handle_data(self, data):
        if self.capture:
            self.buffer.append(data)

    def handle_endtag(self, tag):
        if self.current is None:
            return
        if tag == 'textarea' and self.capture == 'code':
            self.current['code'] = ''.join(self.buffer)
            self.capture = None
        elif tag == 'pre' and self.capture == 'expected':
            self.current['expected'] = ''.join(self.buffer)
            self.capture = None
        elif tag == 'article':
            self.current = None
            self.capture = None


class LinkParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.links = []

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if 'id' in values:
            self.ids.add(values['id'])
        for name in ('href', 'src'):
            if name in values:
                self.links.append(values[name])


def parse_links(path):
    parser = LinkParser()
    parser.feed(path.read_text())
    return parser


def parse_chapter(name):
    path = ROOT/'site/chapters'/name/'index.html'
    raw = path.read_text()
    parser = PilotParser()
    parser.feed(raw)
    return raw, parser.lessons


class PilotContent(unittest.TestCase):
    def test_structure_links_and_quizzes(self):
        expected = {
            'first-program': ['first-program-1', 'first-program-2', 'first-program-3', 'first-program-4', 'first-program-6'],
            'values': ['values-1', 'values-2', 'values-3', 'values-4', 'values-5']
        }
        expected_answers = {'first-program': [1, 2, 0, 3, 2], 'values': [0, 1, 2, 0, 2]}
        for chapter, ids in expected.items():
            with self.subTest(chapter=chapter):
                raw, lessons = parse_chapter(chapter)
                self.assertEqual([lesson['id'] for lesson in lessons], ids)
                self.assertEqual([lesson['answer'] for lesson in lessons], expected_answers[chapter])
                self.assertNotIn('snowch.github.io', raw)
                self.assertNotIn('href="#/', raw)
                self.assertNotIn('Console', raw)
                self.assertNotIn('Run code', raw)
                self.assertNotIn('Editor tools', raw)
                self.assertIn('data-source', raw)
                self.assertIn('download>RC.4 base source (gzip, 790 MB)</a>', raw)
                self.assertIn('<p>Use trusted code only. Keep secrets out of the guest.</p>', raw)
                self.assertIn('href="../../LICENSE.txt"', raw)
                self.assertIn('../pilot.mjs', raw)
                for lesson in lessons:
                    self.assertIn('int main', lesson['code'])
                    self.assertTrue(lesson['expected'])
                    self.assertGreater(lesson['choices'], 1)
                    self.assertIsNotNone(lesson['answer'])
                    self.assertLess(lesson['answer'], lesson['choices'])
        index = (ROOT/'site/index.html').read_text()
        self.assertIn('chapters/first-program/', index)
        self.assertIn('href="LICENSE.txt"', index)

    def test_corrected_claims(self):
        first, _ = parse_chapter('first-program')
        values, lessons = parse_chapter('values')
        # GCC 12.2 in the guest names the printf line, not the next one.
        self.assertNotIn('error on the following line', first)
        self.assertIn("main.c:4:22: error: expected ';' before 'return'", first)
        # 0 - 1 is int arithmetic. Only unsigned operands wrap, and there is no UINT_MIN.
        self.assertNotIn('0 − 1 gives UINT_MAX', values)
        self.assertIn('there is no <code>UINT_MIN</code>', values)
        unsigned = lessons[4]['code']
        self.assertIn('%u', unsigned)
        for operator in ('-=', '=='):
            self.assertNotIn(operator, unsigned)

    def test_local_links_and_anchors(self):
        pages = [ROOT/'site/index.html', ROOT/'site/chapters/first-program/index.html', ROOT/'site/chapters/values/index.html']
        for page in pages:
            with self.subTest(page=page.relative_to(ROOT).as_posix()):
                parser = parse_links(page)
                for link in parser.links:
                    if link.startswith(('https://', 'http://', '/', 'data:', 'blob:')):
                        continue
                    target, _, fragment = link.partition('#')
                    if not target:
                        if fragment:
                            self.assertIn(fragment, parser.ids)
                        continue
                    resolved = (page.parent/target).resolve()
                    relative = resolved.relative_to(ROOT/'site').as_posix()
                    # The runtime assembler adds linux/. A shared release adds review/. See RELEASE.md.
                    if relative.startswith(('linux/', 'review/')):
                        continue
                    if target.endswith('/'):
                        resolved = resolved/'index.html'
                    self.assertTrue(resolved.exists(), link)
                    if fragment and resolved.suffix == '.html':
                        self.assertIn(fragment, parse_links(resolved).ids)

    def test_text_contrast_ratios(self):
        css = (ROOT/'site/course.css').read_text()
        blocks = re.findall(r':root\s*\{(.*?)\}', css, re.S)
        self.assertEqual(len(blocks), 2)

        def luminance(colour):
            channels = [int(colour[i:i+2], 16)/255 for i in (1, 3, 5)]
            linear = [value/12.92 if value <= 0.04045 else ((value+0.055)/1.055)**2.4 for value in channels]
            return sum(value*weight for value, weight in zip(linear, (0.2126, 0.7152, 0.0722)))

        for theme, block in zip(('light', 'dark'), blocks):
            colours = dict(re.findall(r'--([\w-]+):(#[0-9a-fA-F]{6})', block))
            for foreground, background in (('ink', 'bg'), ('ink', 'card'), ('accent', 'bg'), ('accent', 'card'), ('card', 'accent')):
                with self.subTest(theme=theme, foreground=foreground, background=background):
                    lighter, darker = sorted((luminance(colours[foreground]), luminance(colours[background])), reverse=True)
                    self.assertGreaterEqual((lighter+0.05)/(darker+0.05), 4.5)

    def test_javascript_syntax(self):
        node = shutil.which('node')
        self.assertIsNotNone(node)
        for name in ('pilot.mjs', 'messages.mjs'):
            result = subprocess.run([node, '--check', str(ROOT/'site/chapters'/name)], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)

    def test_runner_messages(self):
        node = shutil.which('node')
        self.assertIsNotNone(node)
        script = '''
const m = await import(process.argv[1]);
console.log(JSON.stringify({
  fits: m.sizeMessage('x'.repeat(48 * 1024 - 1)),
  over: m.sizeMessage('x'.repeat(48 * 1024)),
  wide: m.sizeMessage('\u00e9'.repeat(25000)),
  three: m.exitMessage(3),
  segv: m.exitMessage(139),
  fpe: m.exitMessage(136),
  fsize: m.exitMessage(153),
  curly: m.CURLY_QUOTES.test('printf(\u201cHi\u201d);'),
  straight: m.CURLY_QUOTES.test('printf("Hi");')
}));
'''
        url = (ROOT/'site/chapters/messages.mjs').as_uri()
        result = subprocess.run([node, '--input-type=module', '-e', script, url], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        values = json.loads(result.stdout)
        # main.c plus the newline the page adds must fit in the guest's 48 KB file limit.
        self.assertEqual(values['fits'], '')
        self.assertEqual(values['over'], 'main.c is 49 KB. This page builds files up to 48 KB. Make it shorter, then build again.')
        self.assertTrue(values['wide'].startswith('main.c is 49 KB.'))
        self.assertEqual(values['three'], 'Program exited with status 3.')
        self.assertTrue(values['segv'].startswith('Program exited with status 139: segmentation fault'))
        self.assertTrue(values['fpe'].startswith('Program exited with status 136: arithmetic error'))
        self.assertTrue(values['fsize'].startswith('Program exited with status 153: output limit reached'))
        self.assertTrue(values['curly'])
        self.assertFalse(values['straight'])
        # The editor must not cut long files short.
        for chapter in ('first-program', 'values'):
            raw, _ = parse_chapter(chapter)
            self.assertNotIn('maxlength', raw)

    def test_all_examples_compile_and_match_expected_output(self):
        gcc = shutil.which('gcc')
        if gcc is None:
            self.skipTest('GCC is unavailable')
        for chapter in ('first-program', 'values'):
            _, lessons = parse_chapter(chapter)
            for lesson in lessons:
                with self.subTest(lesson=lesson['id']), tempfile.TemporaryDirectory() as temp:
                    root = Path(temp)
                    source = root/'main.c'
                    executable = root/'program'
                    source.write_text(lesson['code'])
                    compiled = subprocess.run([gcc, '-std=c17', '-Wall', '-Wextra', '-Werror', str(source), '-o', str(executable)], capture_output=True, text=True, timeout=30)
                    self.assertEqual(compiled.returncode, 0, compiled.stderr)
                    executed = subprocess.run([str(executable)], capture_output=True, text=True, timeout=10)
                    self.assertEqual(executed.returncode, 0, executed.stderr)
                    self.assertEqual(executed.stdout.rstrip('\n'), lesson['expected'].rstrip('\n'))


if __name__ == '__main__':
    unittest.main()
