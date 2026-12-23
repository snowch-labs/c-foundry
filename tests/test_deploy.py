"""deploy.py and deploy.yml: the course's own deployment."""
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from hashlib import sha256
from unittest import mock

import yaml

import build
import deploy

ROOT = Path(__file__).resolve().parents[1]
MAIN = 'a' * 40
FILES = {'index.html': b'<h1>C</h1>', 'chapters/a b/index.html': b'lesson', 'runtime.json': b'{}'}


class Deploy(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.output = Path(temp.name) / 'output'
        self.served = dict(FILES)
        self.head, self.conclusion, self.app = MAIN, 'success', 'github-actions'
        self.env = {'GITHUB_ACTIONS': 'true', 'GITHUB_REPOSITORY': deploy.REPO, 'GITHUB_REF': 'refs/heads/main',
                    'GITHUB_REF_PROTECTED': 'true', 'GITHUB_EVENT_NAME': 'workflow_run', 'GITHUB_SHA': MAIN,
                    'GITHUB_OUTPUT': str(self.output)}
        for target, name, value in (
                (deploy, 'get', self.get), (deploy, 'api', self.api), (deploy, 'git', lambda *a, **k: MAIN + '\n'),
                (deploy, 'expected', lambda: {name: sha256(data).hexdigest() for name, data in FILES.items()}),
                (deploy.time, 'sleep', lambda seconds: None)):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        printed = mock.patch('builtins.print')
        printed.start()
        self.addCleanup(printed.stop)

    def get(self, url, limit):
        self.assertTrue(url.startswith(deploy.ROOT))
        name = url.removeprefix(deploy.ROOT).split('?')[0].replace('%20', ' ')
        found = self.served.get(name)
        if isinstance(found, int):
            return found, b''
        return (404, b'') if found is None else (200, found)

    def api(self, path):
        if path.endswith('/git/ref/heads/main'):
            return {'object': {'sha': self.head}}
        self.assertIn(f'/commits/{MAIN}/check-runs?check_name=course', path)
        return {'check_runs': [{'name': 'course', 'conclusion': self.conclusion, 'app': {'slug': self.app}}]}

    def plan(self, **env):
        return deploy.plan({**self.env, **env})

    def test_a_changed_site_deploys_and_the_same_site_does_not(self):
        self.assertEqual(self.plan(), {'deploy': 'false', 'live': 'false'})
        for name, value in (('index.html', b'old'), ('runtime.json', None), ('release.json', b'{}')):
            with self.subTest(name=name):
                self.served = {**FILES, name: value}
                self.assertEqual(self.plan(), {'deploy': 'true', 'live': 'true'})
        self.assertIn('deploy=true\nlive=true\n', self.output.read_text())

    def test_no_answer_is_no_verdict(self):
        self.served['index.html'] = 503
        with self.assertRaisesRegex(ValueError, 'HTTP 503'):
            self.plan()

    def test_the_gates(self):
        deploy.gate(self.env)
        for key, value, message in (('GITHUB_REPOSITORY', 'fork/c-foundry', 'Deploy only from main'),
                                    ('GITHUB_REF', 'refs/heads/x', 'Deploy only from main'),
                                    ('GITHUB_REF_PROTECTED', 'false', 'Protect main'),
                                    ('GITHUB_EVENT_NAME', 'pull_request', 'Unexpected event'),
                                    ('GITHUB_EVENT_NAME', 'schedule', 'Unexpected event')):
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, message):
                deploy.gate({**self.env, key: value})
        self.head = 'b' * 40
        with self.assertRaisesRegex(ValueError, 'main is now at bbbbbbbbbbbb'):
            deploy.gate(self.env)
        self.head = None
        with self.assertRaisesRegex(ValueError, 'Cannot read the head of main'):
            deploy.gate(self.env)
        self.head = MAIN
        with mock.patch.object(deploy, 'git', lambda *args: 'c' * 40 + '\n'), \
                self.assertRaisesRegex(ValueError, 'Checkout is not the run commit'):
            deploy.gate(self.env)

    def test_the_course_check_must_have_passed_from_actions(self):
        for conclusion, app in (('failure', 'github-actions'), (None, 'github-actions'), ('skipped', 'github-actions'),
                                ('success', 'other-app')):
            self.conclusion, self.app = conclusion, app
            with self.subTest(conclusion=conclusion, app=app), self.assertRaisesRegex(ValueError, 'has not passed'):
                deploy.gate(self.env)

    def test_the_weekly_run_fails_on_a_difference_and_never_deploys(self):
        self.assertEqual(self.plan(GITHUB_EVENT_NAME='schedule'), {'deploy': 'false', 'live': 'true'})
        self.served['index.html'] = b'changed'
        with self.assertRaisesRegex(ValueError, 'does not serve main.s site: index.html'):
            self.plan(GITHUB_EVENT_NAME='schedule')

    def test_live_waits_for_pages(self):
        answers = [['index.html'], ['index.html'], []]
        with mock.patch.object(deploy, 'wrong', side_effect=lambda files: answers.pop(0)):
            deploy.live(self.env)
        self.served['index.html'] = b'old'
        with self.assertRaisesRegex(ValueError, 'does not serve main.s site: index.html'):
            deploy.live(self.env)
        self.assertGreaterEqual(sum(deploy.WAITS), 14 * 60)

    def test_tag(self):
        deploy.tag(self.env)
        self.assertRegex(self.output.read_text(), r'^tag=c-foundry-\d{4}-\d\d-\d\d-aaaaaaa\n$')


class Helpers(unittest.TestCase):
    def test_the_api_answers_none_for_404_only(self):
        with mock.patch.object(deploy.subprocess, 'run') as run:
            run.return_value = subprocess.CompletedProcess([], 1, '', 'gh: Not Found (HTTP 404)')
            self.assertIsNone(deploy.api('repos/x'))
            run.return_value = subprocess.CompletedProcess([], 1, '', 'gh: Server Error (HTTP 502)')
            with self.assertRaises(subprocess.CalledProcessError):
                deploy.api('repos/x')
            run.return_value = subprocess.CompletedProcess([], 0, '{"a": 1}', '')
            self.assertEqual(deploy.api('repos/x'), {'a': 1})

    def test_fetches_retry_and_never_follow_a_redirect(self):
        with mock.patch.object(deploy.subprocess, 'run',
                               return_value=subprocess.CompletedProcess([], 0, b'body200')) as run:
            self.assertEqual(deploy.get(deploy.ROOT, 1000), (200, b'body'))
        command = run.call_args.args[0]
        self.assertIn('--retry-connrefused', command)
        self.assertNotIn('-L', command)

    def test_an_output_with_a_line_break_is_refused(self):
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / 'output'
            for value in ('a\nb=c', 'a\rb'):
                with self.assertRaisesRegex(ValueError, 'Unexpected line break'):
                    deploy.emit({'GITHUB_OUTPUT': str(output)}, {'tag': value})
            self.assertFalse(output.exists())


class Expected(unittest.TestCase):
    def test_the_site_is_the_reviewed_files_and_the_pin(self):
        files = deploy.expected()
        self.assertEqual(files.pop('runtime.json'), build.digest(ROOT / 'runtime.json'))
        self.assertEqual(files, build.files(build.COURSE))


class Workflow(unittest.TestCase):
    def setUp(self):
        self.flow = yaml.safe_load((ROOT / '.github/workflows/deploy.yml').read_text())
        self.jobs = self.flow['jobs']

    def test_it_follows_a_passed_verify_run_of_main(self):
        self.assertEqual(self.flow[True]['workflow_run'],
                         {'workflows': ['Verify C Foundry'], 'types': ['completed'], 'branches': ['main']})
        self.assertNotIn('push', self.flow[True])
        self.assertNotIn('pull_request', self.flow[True])
        condition = ' '.join(self.jobs['plan']['if'].split())
        for part in ("conclusion == 'success'", "workflow_run.event == 'push'", 'workflow_run.head_sha == github.sha',
                     "github.ref == 'refs/heads/main'"):
            self.assertIn(part, condition)

    def test_order_and_full_source_download(self):
        self.assertEqual(self.jobs['runtime']['if'], "needs.plan.outputs.deploy == 'true'")
        self.assertEqual(self.jobs['runtime']['uses'], './.github/workflows/runtime.yml')
        self.assertEqual(self.jobs['runtime']['with'], {'full': True})
        self.assertEqual(self.jobs['stage']['needs'], 'runtime')
        self.assertEqual(self.jobs['pages']['needs'], 'stage')
        for name in ('stage', 'pages', 'tag'):
            self.assertNotRegex(self.jobs[name].get('if', ''), r'always\(|failure\(|cancelled\(')
        self.assertEqual(self.jobs['tag']['needs'], ['pages', 'live'])
        self.assertIn('sha256sum --check pages.sha256', self.jobs['stage']['steps'][2]['run'])

    def test_pages_shares_the_queue_and_checks_the_gates_last(self):
        pages = self.jobs['pages']
        self.assertEqual(pages['concurrency'], {'group': 'c-foundry-pages', 'cancel-in-progress': False})
        self.assertEqual(pages['environment']['name'], 'github-pages')
        names = [step.get('uses', '').split('@')[0] or step.get('run') for step in pages['steps']]
        self.assertEqual(names, ['actions/checkout', 'python3 -B deploy.py gate', 'actions/deploy-pages'])

    def test_permissions(self):
        read = {'contents': 'read'}
        self.assertEqual(self.flow['permissions'], read)
        self.assertEqual({name: job.get('permissions') for name, job in self.jobs.items()}, {
            'plan': {**read, 'checks': 'read'}, 'runtime': {**read, 'attestations': 'read'}, 'stage': None, 'live': None,
            'pages': {**read, 'checks': 'read', 'pages': 'write', 'id-token': 'write'}, 'tag': {'contents': 'write'}})
        # The job that can write runs only deploy.py tag and gh, never a build, a test or npm.
        runs = ' '.join(step.get('run', '') for step in self.jobs['tag']['steps'])
        self.assertNotRegex(runs, r'\b(node|npm|npx|build\.py|tests/)')
        for job in self.jobs.values():
            for step in job.get('steps', []):
                if 'uses' in step:
                    self.assertRegex(step['uses'], r'^[\w.-]+/[\w./-]+@[0-9a-f]{40}$')
                    if step['uses'].startswith('actions/checkout@'):
                        self.assertIs(step['with']['persist-credentials'], False)
                self.assertNotIn('${{', step.get('run', ''))

    def test_no_other_workflow_can_deploy(self):
        writers = [path.name for path in sorted((ROOT / '.github/workflows').glob('*.yml'))
                   if 'deploy-pages@' in path.read_text() or 'pages: write' in path.read_text()]
        self.assertEqual(writers, ['deploy.yml'])

    def test_course_job_runs_the_browser_checks_on_the_pinned_runtime(self):
        flow = yaml.safe_load((ROOT / '.github/workflows/verify.yml').read_text())
        steps = flow['jobs']['course']['steps']
        names = [step.get('name') for step in steps]
        download = steps[names.index("Download the pinned runtime's offline archive")]
        browser = steps[names.index('Exercise the course over HTTP with real Linux and GCC')]
        self.assertLess(names.index('Build the course site (lessons, shell copies and runtime.json)'), names.index(browser['name']))
        self.assertLess(names.index(download['name']), names.index(browser['name']))
        tag = json.loads((ROOT / 'runtime.json').read_text())['runtimes'][0]['tag']
        self.assertTrue(download['env']['ARCHIVE'].endswith('/releases/download/' + tag + '/' + tag + '-offline.tar'))
        self.assertRegex(download['env']['SHA256'], r'^[0-9a-f]{64}$')
        self.assertIn('sha256sum --strict -c -', download['run'])
        self.assertIn('RUNTIME_ROOT="$PWD/.work/runtime/' + tag + '"', browser['run'])
        self.assertEqual(browser['run'].splitlines()[-1], 'bash tests/check-browser.sh')
        script = (ROOT / 'tests/check-browser.sh').read_text()
        self.assertIn('node tests/serve-runtime.cjs "$RUNTIME_ROOT" .work/web/c-foundry', script)
        self.assertIn('node tests/runtime-browser.cjs "$RUNTIME_ROOT"', script)
        self.assertIn('node tests/browser.cjs', script.splitlines())
        self.assertIn('node tests/repeat-browser.cjs', script.splitlines())
        self.assertIn('node tests/stay-browser.cjs', script.splitlines())


if __name__ == '__main__':
    unittest.main()
