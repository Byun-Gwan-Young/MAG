"""C-19-7 part 3 : the AWS deploy files (deploy/aws/), checked offline. No AWS call, no SSH, no network.

Checked : the Caddyfile template (sign-in first, only the API path list goes to 127.0.0.1:8020, the React screen as a
single-page app from site/ (C-19-10), no value filled in), the systemd unit, shell syntax under macOS /bin/bash 3.2, provision.sh with a fake AWS CLI and curl
on PATH (nothing is created without --apply and "yes" ; with them the target file holds no account ID), teardown.sh
(nothing is deleted without "delete"), no domain/IP/password/key value in the deploy files, the git-ignored target
file, the server package pins, the remote install order (check before the switch), and the server bundle built from
the committed HEAD (exclusion list, no excluded path, no key pattern, no model text, no large file, and the bundle
alone runs the loader check and builds every demo payload).
"""
import io
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tarfile
import tempfile
import textwrap
import unittest

from service.store import key_hits

ROOT = Path(__file__).resolve().parents[1]
AWS = ROOT / 'deploy' / 'aws'
sys.path.insert(0, str(AWS))
import bundle  # noqa: E402

MAC_SCRIPTS = ('provision.sh', 'teardown.sh', 'configure.sh', 'remote.sh', 'deploy.sh', 'lib.sh', 'set-google-client.sh',
               'ci-setup.sh')
SERVER_SCRIPTS = ('server-setup.sh', 'remote-install.sh', 'slots.sh', 'guardrail-deploy.sh', 'deploy-user-setup.sh',
                  'ci-runner-access.sh', 'ci-send.sh')   # C-19-11 : the last two run on the GitHub runner
ACCOUNT = '123456789012'
CREATE_VERBS = ('create-', 'run-instances', 'allocate-address', 'associate-address', 'authorize-', 'revoke-',
                'change-resource-record-sets', 'start-instances', 'terminate-', 'delete-', 'release-', 'disassociate-')

FAKE_AWS = textwrap.dedent('''\
    #!{python}
    import json, os, sys
    args = sys.argv[1:]
    with open(os.environ['FAKE_AWS_LOG'], 'a') as log:
        log.write(json.dumps(args) + '\\n')
    words = [a for a in args if not a.startswith('-')]
    op = ' '.join(words[2:4]) if args[:1] == ['--region'] else ' '.join(words[:2])
    out = {{
        'sts get-caller-identity': '{account}',
        'ec2 describe-vpcs': 'vpc-0aaa',
        'ec2 describe-security-groups': 'None',
        'ssm get-parameters': 'ami-0123456789abcdef0',
        'ec2 describe-key-pairs': 'None',
        'ec2 describe-instances': '',
        'ec2 describe-addresses': 'None',
        'route53 list-hosted-zones': '/hostedzone/ZFAKE\\texample.org.',
        'ec2 create-key-pair': 'fake-private-key-material',
        'ec2 create-security-group': 'sg-0fake',
        'ec2 run-instances': 'i-0fake',
        'ec2 allocate-address': 'eipalloc-0fake\\t203.0.113.10',
        'ec2 associate-address': 'eipassoc-0fake',
    }}.get(op, '')
    if os.environ.get('FAKE_AWS_NO_SSM') and op == 'ssm get-parameters':
        sys.stderr.write('An error occurred (AccessDeniedException) when calling the GetParameters operation\\n')
        sys.exit(254)
    if op == 'ec2 describe-images':
        out = 'ami-0fallback000000000'
    if os.environ.get('FAKE_AWS_TAGGED'):
        out = {{'ec2 describe-instances': 'i-0fake', 'ec2 describe-security-groups': 'sg-0fake',
                'ec2 describe-key-pairs': 'key-0fake',
                'ec2 describe-addresses': 'eipalloc-0fake\\t203.0.113.10\\teipassoc-0fake'}}.get(op, out)
    if out:
        print(out)
''')


def fake_bin(tmp):
    bin_dir = Path(tmp) / 'bin'
    bin_dir.mkdir()
    (bin_dir / 'aws').write_text(FAKE_AWS.format(python=sys.executable, account=ACCOUNT), encoding='utf-8')
    (bin_dir / 'curl').write_text('#!/bin/sh\necho 198.51.100.7\n', encoding='utf-8')
    for name in ('aws', 'curl'):
        (bin_dir / name).chmod(0o755)
    return bin_dir


def run_script(name, tmp, *args, stdin='', tagged=False, no_ssm=False):
    """Run a deploy/aws script under /bin/bash with the fake AWS CLI and curl first on PATH and HOME in `tmp`."""
    env = {'PATH': f"{fake_bin(tmp)}:/usr/bin:/bin", 'HOME': str(Path(tmp) / 'home'), 'LANG': 'C.UTF-8',
           'FAKE_AWS_LOG': str(Path(tmp) / 'aws.log'), **({'FAKE_AWS_TAGGED': '1'} if tagged else {}),
           **({'FAKE_AWS_NO_SSM': '1'} if no_ssm else {})}
    (Path(tmp) / 'home').mkdir()
    result = subprocess.run(['/bin/bash', str(AWS / name), *args], input=stdin, capture_output=True, text=True,
                            env=env, timeout=60)
    log = Path(tmp) / 'aws.log'
    calls = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
    return result, calls


def verbs(calls):
    return [next((a for a in c if not a.startswith('-') and a not in ('ap-northeast-2', 'text', 'ec2', 'sts', 'ssm',
                                                                       'route53')), '') for c in calls]


class CaddyAndUnit(unittest.TestCase):
    def setUp(self):
        self.caddy = (AWS / 'Caddyfile.template').read_text(encoding='utf-8')
        self.lines = [l.split('#', 1)[0].strip() for l in self.caddy.splitlines()]
        self.code = '\n'.join(l for l in self.lines if l)

    def test_no_shared_site_password(self):
        # DM-109 : one site block and no basic auth ; accounts come from Google sign-in (backend).
        self.assertEqual(self.code.count('{$GUARDRAIL_DOMAIN} {'), 1)
        self.assertNotIn('basic_auth', self.code)
        self.assertNotIn('BASIC_AUTH', self.code)

    def test_only_the_api_paths_go_to_the_api(self):
        self.assertEqual(re.findall(r'^@api path (.+)$', self.code, re.M), ['/api/* /docs /redoc /openapi.json'])
        # C-19-11 : each upstream is the slot in use (caddy.env, written by slots.sh), slot a's port without it.
        self.assertEqual(re.findall(r'reverse_proxy (\S+)', self.code), ['{$GUARDRAIL_BACKEND_UPSTREAM:127.0.0.1:8030}', '{$GUARDRAIL_GATEWAY_UPSTREAM:127.0.0.1:8050}', '{$GUARDRAIL_API_UPSTREAM:127.0.0.1:8020}', '{$GUARDRAIL_GATEWAY_UPSTREAM:127.0.0.1:8050}'])
        self.assertIn('handle @api {\nreverse_proxy {$GUARDRAIL_API_UPSTREAM:127.0.0.1:8020}\n}', self.code)
        self.assertEqual(set(re.findall(r'127\.0\.0\.1:\d+', self.code)),
                         {'127.0.0.1:8020', '127.0.0.1:8030', '127.0.0.1:8050'})

    def test_gateway_paths_go_to_the_gateway_with_the_long_timeout(self):
        # C-19-9 : the key-protected gateway paths, before the catch-all screen ; Caddy waits longer than the proxy's
        # 600 s upstream read ; 8 MB body limit like the gateway's own.
        self.assertEqual(re.findall(r'^@gateway path (.+)$', self.code, re.M),
                         ['/v1/* /sessions /sessions/* /log /conditions'])
        block = self.code[self.code.index('handle @gateway {'):self.code.index('handle /assets/*')]
        self.assertIn('request_body {\nmax_size 8MB\n}', block)
        self.assertIn('request_header -X-Guardrail-Peer\nreverse_proxy {$GUARDRAIL_GATEWAY_UPSTREAM:127.0.0.1:8050} {\ntransport http {', block)
        timeouts = dict(re.findall(r'^(response_header_timeout|read_timeout|write_timeout) (\d+)s$', block, re.M))
        self.assertEqual(set(timeouts), {'response_header_timeout', 'read_timeout', 'write_timeout'})
        self.assertTrue(all(int(v) >= 600 for v in timeouts.values()), timeouts)
        self.assertNotRegex(self.code, r'(?m)^log\b')    # no access log : the key header never lands in a Caddy log
        self.assertLess(self.code.index('handle @gateway'), self.code.index('handle {\nroot'))

    def test_everything_but_sign_in_asks_the_backend_first(self):
        # DM-110 : forward_auth on every path except the sign-in page, the sign-in API and (C-19-10) the built JS · CSS
        # the React sign-in page loads. Data (/records.json, /reference.json, /api/frontend/reference) stays gated.
        self.assertEqual(re.findall(r'^@gated (.+)$', self.code, re.M), ['not path /login /api/auth/* /assets/* /v1/* /sessions /sessions/* /log /conditions'])
        self.assertIn('forward_auth @gated {$GUARDRAIL_BACKEND_UPSTREAM:127.0.0.1:8030} {\nuri /api/auth/check\n}', self.code)
        self.assertLess(self.code.index('forward_auth'), self.code.index('handle @backend'))

    def test_only_the_sign_in_paths_go_to_the_backend_before_the_api(self):
        # DM-108 : /api/auth/* and /api/projects* must not fall into the query API's /api/*.
        # C-19-10 : /login is the React screen now, not the backend template.
        self.assertEqual(re.findall(r'^@backend path (.+)$', self.code, re.M),
                         ['/api/auth/* /api/projects /api/projects/* /api/keys/* /api/providers /api/live/*'])   # C-19-8K, C-19-8P, C-19-9
        self.assertIn('handle @backend {\nreverse_proxy {$GUARDRAIL_BACKEND_UPSTREAM:127.0.0.1:8030}\n}', self.code)
        self.assertLess(self.code.index('handle @backend'), self.code.index('handle @api'))
        for header in ('Strict-Transport-Security', 'X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy'):
            self.assertIn(header, self.code)

    def test_react_screen_is_a_single_page_app_from_site(self):
        # C-19-10 : the React build under site/ ; unknown paths get index.html ; the page is never cached, the hashed
        # assets are ; a missing asset is a 404 (its own handle, no fallback).
        self.assertIn('handle /assets/* {\nroot * /opt/guardrail/app/site\n'
                      'header Cache-Control "public, max-age=31536000, immutable"\nfile_server\n}', self.code)
        self.assertIn('handle {\nroot * /opt/guardrail/app/site\nheader Cache-Control "no-cache"\n'
                      'try_files {path} {path}/index.html /index.html\nfile_server\n}', self.code)
        self.assertTrue(self.code.rstrip().endswith('file_server\n}\n}'))   # the catch-all handle is the last block
        self.assertLess(self.code.index('handle /assets/*'), self.code.index('handle {\nroot'))

    def test_frontend_reference_is_the_bundled_file(self):
        # C-19-10 : /api/frontend/reference (React) = site/reference.json from bundle.py, before the query API's /api/*.
        self.assertIn('handle /api/frontend/reference {\nroot * /opt/guardrail/app/site\nrewrite * /reference.json\n'
                      'header Cache-Control "no-store"\nfile_server\n}', self.code)
        self.assertLess(self.code.index('handle /api/frontend/reference'), self.code.index('handle @api'))

    def test_gateway_healthz_for_the_screen_only(self):
        # C-19-16 (PM 11/30) : one read-only path for the 2nd judgement mode, behind sign-in, before the query API's
        # /api/* ; GET only ; rewritten to the gateway's /healthz. No other gateway path is opened under /api/.
        block = ('handle /api/gateway/healthz {\n@notget not method GET\nrespond @notget 405\nrewrite * /healthz\n'
                 'reverse_proxy {$GUARDRAIL_GATEWAY_UPSTREAM:127.0.0.1:8050}\n}')
        self.assertIn(block, self.code)
        self.assertEqual(self.code.count('/api/gateway'), 1)
        self.assertEqual(self.code.count('rewrite * /healthz'), 1)
        self.assertLess(self.code.index('handle /api/gateway/healthz'), self.code.index('handle @api'))
        self.assertLess(self.code.index('forward_auth'), self.code.index('handle /api/gateway/healthz'))
        self.assertNotIn('/api/gateway', re.findall(r'^@gated (.+)$', self.code, re.M)[0])

    def test_api_unit(self):
        # C-19-11 : template units, one instance per slot ; the slot's release and ports come from slots.sh.
        unit = (AWS / 'guardrail-api@.service').read_text(encoding='utf-8')
        for line in ('User=guardrail', 'WorkingDirectory=/opt/guardrail/slots/%i', 'EnvironmentFile=/etc/guardrail/api.env',
                     'EnvironmentFile=/etc/guardrail/slot-%i.env', 'Restart=always',
                     'ExecStart=/opt/guardrail/venv/bin/python -B -m service.api --host 127.0.0.1 '
                     '--port ${GUARDRAIL_API_PORT}'):
            self.assertIn(line + '\n', unit)

    def test_backend_unit(self):
        unit = (AWS / 'guardrail-backend@.service').read_text(encoding='utf-8')
        for line in ('User=guardrail', 'WorkingDirectory=/opt/guardrail/slots/%i', 'EnvironmentFile=/etc/guardrail/backend.env',
                     'EnvironmentFile=/etc/guardrail/slot-%i.env', 'Restart=always', 'ProtectSystem=strict',
                     'ExecStart=/opt/guardrail/venv/bin/python -B -m uvicorn backend.main:app --host 127.0.0.1 '
                     '--port ${GUARDRAIL_BACKEND_PORT} --workers 1'):
            self.assertIn(line + '\n', unit)

    def test_gateway_unit(self):
        # C-19-9 : loopback, one worker, the backend's env file (same DB URL and provider settings).
        unit = (AWS / 'guardrail-gateway@.service').read_text(encoding='utf-8')
        for line in ('User=guardrail', 'WorkingDirectory=/opt/guardrail/slots/%i', 'EnvironmentFile=/etc/guardrail/backend.env',
                     'EnvironmentFile=/etc/guardrail/slot-%i.env', 'Restart=always', 'ProtectSystem=strict', 'PrivateTmp=true',
                     'ExecStart=/opt/guardrail/venv/bin/python -B -m service.gateway --host 127.0.0.1 '
                     '--port ${GUARDRAIL_GATEWAY_PORT}'):
            self.assertIn(line + '\n', unit)
        # C-19-11 : slots.sh installs the units, starts the idle slot and asks each service on its own port
        # (tests/test_c19_11_slots.py runs it). The single units of before are gone from the repository.
        slots = (AWS / 'slots.sh').read_text(encoding='utf-8')
        self.assertIn('install -m 644 "$SELF_DIR/guardrail-$service@.service" "$UNITS/guardrail-$service@.service"', slots)
        self.assertIn('wait_http "http://127.0.0.1:$GATEWAY_PORT/healthz"', slots)
        self.assertEqual(sorted(p.name for p in AWS.glob('*.service')),
                         ['guardrail-api@.service', 'guardrail-backend@.service', 'guardrail-gateway@.service'])

    def test_server_db_url_is_a_socket_without_password(self):
        url = 'postgresql:///guardrail_demo?host=/var/run/postgresql'
        for name in ('server-setup.sh', 'remote-install.sh', 'lib.sh'):
            self.assertIn(url, (AWS / name).read_text(encoding='utf-8'), name)


class Scripts(unittest.TestCase):
    def test_syntax_under_macos_bash(self):
        for name in MAC_SCRIPTS + SERVER_SCRIPTS:
            result = subprocess.run(['/bin/bash', '-n', str(AWS / name)], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, (name, result.stderr))
        for name in MAC_SCRIPTS:   # no bash 4 builtins on the Mac side (comments aside)
            code = '\n'.join(l.split('#', 1)[0] for l in (AWS / name).read_text(encoding='utf-8').splitlines())
            self.assertNotRegex(code, r'\b(mapfile|readarray|declare -A)\b', name)

    def test_executable_bits(self):
        for name in MAC_SCRIPTS + SERVER_SCRIPTS:
            if name != 'lib.sh':
                self.assertTrue((AWS / name).stat().st_mode & stat.S_IXUSR, name)

    def test_no_target_value_or_secret_in_deploy_files(self):
        allowed_ips = {'0.0.0.0', '127.0.0.1'}
        # C-19-8K : the school gateway is the demo's public upstream (guardrail-deadlock-v0.3-kmu.yaml), not a target value.
        allowed_hosts = {'checkip.amazonaws.com', 'dl.cloudsmith.io', 'demo.example.com', 'factchat.mindlogic-kr-api.com',
                         'token.actions.githubusercontent.com', 'sts.amazonaws.com'}   # C-19-11 : GitHub OIDC names
        for path in sorted(AWS.iterdir()):
            if path.name == 'target.env' or not path.is_file():
                continue
            text = path.read_text(encoding='utf-8')
            self.assertEqual(key_hits(text), [], path.name)
            self.assertEqual(set(re.findall(r'\b\d{1,3}(?:\.\d{1,3}){3}\b', text)) - allowed_ips, set(), path.name)
            hosts = set(re.findall(r'\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|kr|dev|app)\b', text))
            hosts = {h for h in hosts if not h.endswith(('.py', '.sh'))}
            self.assertEqual(hosts - allowed_hosts, set(), path.name)
            self.assertNotRegex(text, r'\$2[aby]\$\d\d\$[./A-Za-z0-9]{20,}', path.name)    # no bcrypt hash
            self.assertNotRegex(text, r'AKIA[0-9A-Z]{16}|aws_secret_access_key\s*=', path.name)
            self.assertNotRegex(text, r'(?i)password\s*=\s*\S', path.name)
            self.assertNotIn(ACCOUNT, text)

    def test_target_env_is_git_ignored(self):
        result = subprocess.run(['git', '-C', str(ROOT), 'check-ignore', 'deploy/aws/target.env'],
                                capture_output=True, text=True)
        self.assertEqual(result.stdout.strip(), 'deploy/aws/target.env')

    def test_remote_install_checks_before_it_switches(self):
        text = (AWS / 'remote-install.sh').read_text(encoding='utf-8')
        order = [text.index(s) for s in ('-m storage init', '-m storage demo-all', '-m service.load_demo check',
                                         'die "check 가 같지 않다', "printf 'GUARDRAIL_DB_URL=%s\\n'",
                                         'bash "$release/deploy/aws/slots.sh" deploy "$release" "$DOMAIN"')]
        self.assertEqual(order, sorted(order))
        # C-19-11 : the switch itself is slots.sh (the release's own copy) ; nothing here restarts a service or Caddy.
        self.assertNotRegex(text, r'systemctl (restart|reload|stop)|ln -sfn|/etc/caddy')
        self.assertIn('|| die "새 버전으로 바꾸지 못했다', text)
        slots = (AWS / 'slots.sh').read_text(encoding='utf-8')
        # C-19-10 : the new Caddyfile is checked before it replaces the one in use.
        self.assertLess(slots.index('validate --config "$SELF_DIR/Caddyfile.template"'),
                        slots.index('install -m 644 "$SELF_DIR/Caddyfile.template" "$CADDYFILE"'))

    def test_backend_env_keeps_the_client_id_and_never_a_secret(self):
        text = (AWS / 'remote-install.sh').read_text(encoding='utf-8')
        self.assertIn("printf 'GUARDRAIL_OPEN_SIGNUP=true\\n'", text)            # DM-109
        self.assertNotIn('remote.sh password', text)                           # no site password precondition
        self.assertIn("-e '^GUARDRAIL_BASIC_AUTH_'", (AWS / 'slots.sh').read_text(encoding='utf-8'))   # old password lines dropped
        self.assertIn("printf 'GOOGLE_LOGIN_URI=https://%s/api/auth/google\\n' \"$DOMAIN\"", text)
        self.assertIn("printf 'AUTH_COOKIE_SECURE=true\\n'", text)
        self.assertIn('[[ -n "$CLIENT_ID" ]] || CLIENT_ID=$(sed -n', text)   # an empty argument keeps the server's
        self.assertIn('chown root:guardrail "$tmp" && chmod 640 "$tmp"', text)
        self.assertNotRegex(text, r'(?i)client_secret|GOOGLE_CLIENT_SECRET')

    def _provider_lines(self, existing):
        """Run the C-19-8K provider block of remote-install.sh against a fake backend.env ; return what it would write."""
        text = (AWS / 'remote-install.sh').read_text(encoding='utf-8')
        start = text.index('DEFAULT_PROVIDER=$(sed -n')
        end = text.index('tmp=$(umask 027 && mktemp "$BACKEND_ENV.XXXXXX")')
        with tempfile.TemporaryDirectory() as tmp:
            env_file = Path(tmp) / 'backend.env'
            if existing is not None:
                env_file.write_text(existing, encoding='utf-8')
            script = ('die() { printf "%s\\n" "$*" >&2; exit 1; }\nBACKEND_ENV="$1"\n' + text[start:end]
                      + 'printf "%s\\n%s\\n" "$DEFAULT_PROVIDER" "$KMU_URL"\n')
            result = subprocess.run(['/bin/bash', '-c', script, '_', str(env_file)], capture_output=True, text=True)
        return result.returncode, result.stdout.split()

    def test_backend_env_default_provider_is_kmu_and_kept(self):
        import yaml
        frozen = yaml.safe_load((ROOT / 'guardrail-deadlock-v0.3-kmu.yaml').read_text(encoding='utf-8'))
        kmu_url = frozen['upstream']['base_url']
        self.assertEqual(self._provider_lines(None), (0, ['kmu', kmu_url]))        # first install : PM decision kmu
        self.assertEqual(self._provider_lines('GOOGLE_CLIENT_ID=x\n'), (0, ['kmu', kmu_url]))
        kept = 'GUARDRAIL_DEFAULT_PROVIDER=groq\nGUARDRAIL_PROVIDER_KMU_URL=https://gw.example.test/v1\n'
        self.assertEqual(self._provider_lines(kept), (0, ['groq', 'https://gw.example.test/v1']))   # already there : kept
        self.assertNotEqual(self._provider_lines('GUARDRAIL_DEFAULT_PROVIDER=bad value\n')[0], 0)
        self.assertNotEqual(self._provider_lines('GUARDRAIL_PROVIDER_KMU_URL=http://x.test/?key=1\n')[0], 0)
        text = (AWS / 'remote-install.sh').read_text(encoding='utf-8')
        self.assertIn("printf 'GUARDRAIL_DEFAULT_PROVIDER=%s\\n' \"$DEFAULT_PROVIDER\"", text)
        self.assertIn("printf 'GUARDRAIL_PROVIDER_KMU_URL=%s\\n' \"$KMU_URL\"", text)

    def test_default_provider_lines_let_a_project_be_created(self):
        from unittest import mock
        from storage import accounts
        with mock.patch.dict(os.environ, {'GUARDRAIL_DEFAULT_PROVIDER': 'kmu',
                                          'GUARDRAIL_PROVIDER_KMU_URL': self._provider_lines(None)[1][1]}):
            self.assertEqual(accounts._get_default_provider_config(),
                             ('kmu', 'https://factchat.mindlogic-kr-api.com/v1/gateway'))

    def test_client_id_and_email_shapes(self):
        lib = str(AWS / 'lib.sh')
        def ok(fn, value):
            return subprocess.run(['/bin/bash', '-c', f'. "{lib}"; {fn} "$1"', '_', value]).returncode == 0
        good_id = '1234567890-abcdefghij0123456789' + '.apps.' + 'googleusercontent' + '.com'
        self.assertTrue(ok('valid_google_client_id', good_id))
        for bad in ('', 'abc', good_id + ' x', good_id.replace('.apps.', '.app.'), "1-a'.apps.x"):
            self.assertFalse(ok('valid_google_client_id', bad), bad)
        self.assertTrue(ok('valid_email', 'pm.name+tag@example.org'))
        for bad in ('', 'no-at.example.org', "a'b@example.org", 'a b@example.org', 'a@b', 'a@example.org;rm'):
            self.assertFalse(ok('valid_email', bad), bad)

    def test_write_target_keeps_the_client_id(self):
        lib = str(AWS / 'lib.sh')
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / 'target.env'
            target.write_text('GUARDRAIL_DOMAIN=old.example.org\nGUARDRAIL_GOOGLE_CLIENT_ID=1-abc\n', encoding='utf-8')
            result = subprocess.run(['/bin/bash', '-c', f'. "{lib}"; write_target "$1" demo.example.org 10.0.0.1 k ubuntu',
                                     '_', str(target)], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            text = target.read_text(encoding='utf-8')
            self.assertIn('GUARDRAIL_DOMAIN=demo.example.org\n', text)
            self.assertIn('GUARDRAIL_GOOGLE_CLIENT_ID=1-abc\n', text)

    def test_set_google_client_asks_and_replaces_one_line(self):
        text = (AWS / 'set-google-client.sh').read_text(encoding='utf-8')
        self.assertIn('read -r -p', text)
        self.assertIn('valid_google_client_id "$cid" || die', text)
        self.assertIn("grep -v '^GUARDRAIL_GOOGLE_CLIENT_ID='", text)
        self.assertNotRegex(text, r'(?i)secret\s*[:=]|read -r -s')    # the client secret is never asked

    def test_remote_email_commands_check_the_email_first(self):
        text = (AWS / 'remote.sh').read_text(encoding='utf-8')
        block = text.split('allow-email|remove-email)', 1)[1].split(';;', 1)[0]
        self.assertLess(block.index('valid_email'), block.index('storage_cli'))
        self.assertIn('-m storage $*', text)


class Provision(unittest.TestCase):
    def test_dry_run_makes_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / 'target.env'
            result, calls = run_script('provision.sh', tmp, '--domain', 'demo.example.org', '--target-env', str(target))
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn('dry-run : 아무것도 만들지 않았다', result.stdout)
            self.assertIn('Route 53 호스팅 영역 ZFAKE', result.stdout)
            self.assertTrue(calls)
            self.assertEqual([v for v in verbs(calls) if v.startswith(CREATE_VERBS)], [])
            self.assertTrue(all(v.startswith(('get-caller-identity', 'describe-', 'get-parameters', 'list-hosted-zones'))
                                for v in verbs(calls)), verbs(calls))
            self.assertFalse(target.exists())
            self.assertEqual(list((Path(tmp) / 'home').iterdir()), [])

    def test_ami_falls_back_to_canonical_images_without_ssm_permission(self):
        with tempfile.TemporaryDirectory() as tmp:
            result, calls = run_script('provision.sh', tmp, '--domain', 'demo.example.org', '--target-env',
                                       str(Path(tmp) / 'target.env'), no_ssm=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            images = next(c for c in calls if 'describe-images' in c)
            self.assertIn('099720109477', images)
            self.assertIn('ami-0fallback000000000', result.stdout)
            self.assertEqual([v for v in verbs(calls) if v.startswith(CREATE_VERBS)], [])

    def test_apply_needs_yes(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / 'target.env'
            result, calls = run_script('provision.sh', tmp, '--apply', '--domain', 'demo.example.org',
                                       '--target-env', str(target), stdin='no\n')
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual([v for v in verbs(calls) if v.startswith(CREATE_VERBS)], [])
            self.assertFalse(target.exists())

    def test_apply_creates_and_writes_target_without_account_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / 'target.env'
            result, calls = run_script('provision.sh', tmp, '--apply', '--domain', 'demo.example.org',
                                       '--target-env', str(target), stdin='yes\n')
            self.assertEqual(result.returncode, 0, result.stderr)
            made = [v for v in verbs(calls) if v.startswith(CREATE_VERBS)]
            for verb in ('create-key-pair', 'create-security-group', 'authorize-security-group-ingress',
                         'run-instances', 'allocate-address', 'associate-address', 'change-resource-record-sets'):
                self.assertIn(verb, made)
            ssh_rules = [c for c in calls if 'authorize-security-group-ingress' in c and 'FromPort=22' in ' '.join(c)]
            self.assertEqual(len(ssh_rules), 1)
            self.assertIn('IpRanges=[{CidrIp=198.51.100.7/32}]', ' '.join(ssh_rules[0]))
            run = next(c for c in calls if 'run-instances' in c)
            for value in ('t3.small', 'ami-0123456789abcdef0', 'HttpTokens=required,HttpEndpoint=enabled'):
                self.assertIn(value, run)
            self.assertIn('VolumeSize=20,VolumeType=gp3', ' '.join(run))
            body = target.read_text(encoding='utf-8')
            self.assertIn('GUARDRAIL_DOMAIN=demo.example.org\n', body)
            self.assertIn('GUARDRAIL_SERVER_IP=203.0.113.10\n', body)
            self.assertNotIn(ACCOUNT, body)
            self.assertEqual(stat.S_IMODE(target.stat().st_mode), 0o600)
            key = Path(tmp) / 'home' / '.ssh' / 'guardrail-demo.pem'
            self.assertEqual(stat.S_IMODE(key.stat().st_mode), 0o400)
            self.assertNotIn(ACCOUNT, key.read_text())

    def test_teardown_with_nothing_tagged_stops(self):
        with tempfile.TemporaryDirectory() as tmp:
            result, calls = run_script('teardown.sh', tmp, stdin='delete\n')
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn('지울 것이 없다', result.stdout)
            self.assertEqual([v for v in verbs(calls) if v.startswith(CREATE_VERBS)], [])

    def test_teardown_needs_delete(self):
        with tempfile.TemporaryDirectory() as tmp:
            result, calls = run_script('teardown.sh', tmp, stdin='no\n', tagged=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('i-0fake', result.stdout)
            self.assertEqual([v for v in verbs(calls) if v.startswith(CREATE_VERBS)], [])

    def test_teardown_deletes_after_delete(self):
        with tempfile.TemporaryDirectory() as tmp:
            result, calls = run_script('teardown.sh', tmp, stdin='delete\n', tagged=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual([v for v in verbs(calls) if v.startswith(CREATE_VERBS)],
                             ['disassociate-address', 'release-address', 'terminate-instances',
                              'delete-security-group', 'delete-key-pair'])
            self.assertNotIn(ACCOUNT, result.stdout.split('\n', 1)[1])   # the account ID only on the first line


class ServerPackages(unittest.TestCase):
    def test_pinned_to_this_venv(self):
        import importlib.metadata as md
        lines = [l for l in (ROOT / 'service' / 'requirements-server.txt').read_text(encoding='utf-8').splitlines()
                 if l and not l.startswith('#')]
        for line in lines:
            name, version = re.fullmatch(r'([A-Za-z0-9_.-]+)(?:\[binary\])?==([\w.]+)', line).groups()
            self.assertEqual(md.version(name), version, name)
        names = {re.split(r'[\[=]', l)[0].lower().replace('_', '-') for l in lines}
        self.assertTrue({'fastapi', 'uvicorn', 'psycopg', 'python-dotenv', 'pyyaml'} <= names)
        self.assertIn('psycopg[binary]==', '\n'.join(lines))


FAKE_INDEX = b'<!doctype html><div id="root"></div><script type="module" src="/assets/app.js"></script>'


def fake_dist(folder, extra=None):
    """A stand-in React build (the offline suite does not run npm) ; the real one is checked by bundle.py itself."""
    dist = Path(folder)
    (dist / 'assets').mkdir(parents=True)
    (dist / 'index.html').write_bytes(FAKE_INDEX)
    (dist / 'assets' / 'app.js').write_bytes(b'console.log("guardrail");\n')
    for path, body in (extra or {}).items():
        (dist / path).parent.mkdir(parents=True, exist_ok=True)
        (dist / path).write_bytes(body)
    return dist


class Bundle(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        dist = fake_dist(Path(cls.tmp.name) / 'dist')
        cls.summary, cls.files = bundle.build('HEAD', Path(cls.tmp.name) / 'out', dist=dist, check_sources=False)

    def test_exclusion_list_names_what_must_not_go(self):
        for pattern in ('logs/*', 'docs/handoff/*', '.env', '.env.*', '*.pem', 'venv/*', 'deploy/aws/target.env',
                        'runs/*/session.json', 'experiments/run_scenario.py', 'tools/run_batch.py'):
            self.assertIn(pattern, bundle.EXCLUDE)
        self.assertIn(':(exclude)logs/*', bundle.pathspecs())

    def test_bundle_is_clean(self):
        self.assertEqual(self.summary['problems'], [])
        head = subprocess.run(['git', '-C', str(ROOT), 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip()
        self.assertEqual(self.summary['commit'], head)
        self.assertEqual(self.summary['screen'], {'sessions': 67, 'api': True, 'replay_missing': [],
                                                  'path': '/legacy/'})
        self.assertEqual(self.summary['bundle_version'], 'guardrail-server-bundle-v2')
        self.assertEqual((self.summary['frontend']['files'], self.summary['frontend']['reference_sessions']), (2, 67))
        paths = set(self.files)
        for path in paths:
            self.assertFalse(bundle.excluded(path), path)
            self.assertFalse(path.startswith(('logs/', 'docs/handoff', 'venv/', '.env')), path)
            self.assertNotRegex(path, r'(session|steps)\.json$|\.pem$|target\.env$')
            self.assertLessEqual(len(self.files[path]), bundle.MAX_FILE_BYTES, path)
        for absent in ('experiments/run_scenario.py', 'tools/run_batch.py', 'requirements.txt',
                       'backend/test_auth.py'):
            self.assertNotIn(absent, paths)
        for present in ('site/index.html', 'DEPLOY_INFO.json', 'service/api.py', 'storage/__main__.py',
                        'service/requirements-server.txt', 'deploy/aws/remote-install.sh', 'scenarios/README.md',
                        'reports/c19/aggregate-main.json', 'docs/criteria/demo-final-freeze.json',
                        'backend/main.py', 'backend/templates/login.html', 'deploy/aws/guardrail-backend@.service',
                        'service/gateway.py', 'proxy.py', 'deploy/aws/guardrail-gateway@.service', 'deploy/aws/slots.sh',
                        'guardrail-deadlock-v0.3-kmu-block.yaml', 'demo-conditions.yaml'):
            self.assertIn(present, paths)
        self.assertEqual(len([p for p in paths if p.endswith('/record/replay.json')]), 115)
        # C-19-10 : site/ is the React build ; the frozen reference beside it ; the old screen under /legacy/.
        self.assertEqual(self.files['site/index.html'], FAKE_INDEX)
        self.assertIn('site/assets/app.js', paths)
        self.assertEqual(len(json.loads(self.files['site/reference.json'])['sessions']), 67)
        self.assertEqual(json.loads(self.files['site/reference.json']),
                         json.loads((ROOT / 'frontend' / 'public' / 'records.json').read_text(encoding='utf-8')))
        self.assertIn(b'apiLoad', self.files['site/legacy/index.html'])
        self.assertNotIn('frontend/src/App.jsx', paths)      # sources stay on the PM's computer
        listing = (Path(self.tmp.name) / 'out' / 'bundle-files.txt').read_text(encoding='utf-8').splitlines()
        self.assertEqual(len(listing), len(paths))

    def test_the_bundle_alone_runs_the_gateway(self):
        # C-19-9 : the bundled files (nothing else of this repository on the path) start the gateway and judge one
        # block-mode turn against a fake upstream ; the key check and the DB are stand-ins.
        script = '''
import asyncio, json, os, sys
from unittest import mock
import httpx
from service import gateway
from storage import accounts as real_accounts
def leaked():
    files = [getattr(m, '__file__', None) or '' for m in list(sys.modules.values())]
    return [f for f in files if f.startswith(sys.argv[2]) and not f.startswith(sys.argv[2] + 'venv' + os.sep)]
assert not leaked(), leaked()
project = {'id': 5, 'mode': 'block', 'read_only': False, 'name': 'p', 'upstream_url': os.environ['GUARDRAIL_PROVIDER_KMU_URL']}
accounts = mock.Mock(verify_api_key=lambda raw: project if raw == 'gk_bundle00_x' else None,
                     allowed_upstreams=real_accounts.allowed_upstreams)
live = mock.Mock()
live.get_session_progress.side_effect = LookupError
reply = {'choices': [{'message': {'content': 'ok'}}], 'usage': {'prompt_tokens': 1, 'completion_tokens': 1, 'total_tokens': 2}}
upstream = httpx.MockTransport(lambda request: httpx.Response(200, json=reply))
async def main():
    app = gateway.create_app(accounts=accounts, live=live, transport=upstream)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='https://mag.test') as client:
        body = {'model': gateway.demo_model(), 'messages': [{'role': 'user', 'content': 'hi'}]}
        no_key = await client.post('/v1/chat/completions', json=body)
        ok = await client.post('/v1/chat/completions', json=body,
                               headers={'X-Guardrail-Key': 'gk_bundle00_x', 'X-Guardrail-Session': 'bundle-1'})
        print(json.dumps([no_key.status_code, ok.status_code, live.add_llm_call.call_count]))
asyncio.run(main())
assert not leaked(), leaked()
'''
        with tempfile.TemporaryDirectory() as tmp:
            for path, body in self.files.items():
                (Path(tmp) / path).parent.mkdir(parents=True, exist_ok=True)
                (Path(tmp) / path).write_bytes(body)
            env = {k: v for k, v in os.environ.items() if not k.startswith(('PYTHON', 'GUARDRAIL_'))}
            env.update(PYTHONPATH=tmp, GUARDRAIL_PROVIDER_KMU_URL='https://kmu-gateway.example/v1/gateway')
            result = subprocess.run([sys.executable, '-B', '-c', script, tmp, str(ROOT) + os.sep], cwd=tmp, env=env,
                                    capture_output=True, text=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stderr[-2000:])
        self.assertEqual(json.loads(result.stdout.strip().splitlines()[-1]), [401, 200, 1])

    def test_check_catches_what_must_not_go(self):
        self.assertTrue(bundle.check({'logs/A-1-x.json': b'{}'}))
        self.assertTrue(bundle.check({'runs/demo/x/record/replay.json': json.dumps({'narrative': 'said'}).encode()}))
        self.assertTrue(bundle.check({'service/x.py': b"KEY = 'gsk_" + b'a' * 40 + b"'"}))
        self.assertTrue(bundle.check({'reports/big.json': b'0' * (bundle.MAX_FILE_BYTES + 1)}))
        self.assertEqual(bundle.check({'service/x.py': b'print(1)\n'}), [])
        # C-19-10 : the built JS and CSS are scanned for keys too.
        self.assertTrue(bundle.check({'site/assets/x.js': b"const k='gsk_" + b'a' * 40 + b"'"}))
        self.assertTrue(bundle.check({'site/assets/x.css': b"/* gsk_" + b'a' * 40 + b" */"}))


    def test_bundle_alone_runs_the_loader_check_and_builds_every_payload(self):
        # The server runs from the bundle only : the offline loader check (same SQL on SQLite) and the storage payloads.
        with tempfile.TemporaryDirectory() as tmp:
            with tarfile.open(Path(self.tmp.name) / 'out' / 'bundle.tar.gz') as tar:
                tar.extractall(tmp, filter='data')
            env = {**os.environ, 'HOME': tmp}   # -E ignores PYTHON* ; the rest (e.g. where libpq is) stays
            check = subprocess.run([sys.executable, '-B', '-E', '-s', '-m', 'service.load_demo', 'check', '--offline'],
                                   cwd=tmp, capture_output=True, text=True, env=env, timeout=300)
            self.assertEqual(check.returncode, 0, check.stdout[-800:] + check.stderr[-800:])
            self.assertTrue(json.loads(check.stdout)['ok'])
            code = ('from storage.import_demo import demo_folders, demo_session_payload, load_demo_metadata\n'
                    'm = load_demo_metadata()\n'
                    'print(sum(1 for f in demo_folders() if demo_session_payload(f, metadata=m)["session"]["id"]))\n'
                    'import service.api\n')
            payloads = subprocess.run([sys.executable, '-B', '-E', '-s', '-c', code], cwd=tmp, capture_output=True,
                                      text=True, env=env, timeout=300)
            self.assertEqual(payloads.returncode, 0, payloads.stderr[-800:])
            self.assertEqual(payloads.stdout.strip(), '115')


class ReactBuild(unittest.TestCase):
    """C-19-10 part 1 : frontend/dist goes into the bundle ; no build stops, a stale or foreign build is a problem."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.head = subprocess.run(['git', '-C', str(ROOT), 'rev-parse', 'HEAD'], capture_output=True,
                                   text=True).stdout.strip()

    def test_missing_build_stops_with_npm_run_build(self):
        with self.assertRaises(SystemExit) as stop:
            bundle.frontend_build(self.head, Path(self.tmp.name) / 'nothing', check_sources=False)
        self.assertIn('npm run build', str(stop.exception))
        with self.assertRaises(SystemExit):
            bundle.build('HEAD', Path(self.tmp.name) / 'out', dist=Path(self.tmp.name) / 'nothing')
        self.assertFalse((Path(self.tmp.name) / 'out').exists())

    def test_build_files_go_under_site(self):
        files, problems = bundle.frontend_build(self.head, fake_dist(Path(self.tmp.name) / 'd'), check_sources=False)
        self.assertEqual(sorted(files), ['site/assets/app.js', 'site/index.html'])
        self.assertEqual(problems, [])

    def test_reserved_paths_are_a_problem(self):
        dist = fake_dist(Path(self.tmp.name) / 'd', {'reference.json': b'{}', 'legacy/index.html': b'x'})
        _, problems = bundle.frontend_build(self.head, dist, check_sources=False)
        self.assertEqual(len(problems), 2, problems)

    def test_build_older_than_the_sources_is_a_problem(self):
        problems = bundle.source_problems(self.head, built_at=0)
        self.assertTrue(any('npm run build again' in p for p in problems), problems)

    def test_sources_of_another_commit_are_a_problem(self):
        first = subprocess.run(['git', '-C', str(ROOT), 'rev-list', '--max-parents=0', 'HEAD'], capture_output=True,
                               text=True).stdout.split()[-1]
        problems = bundle.source_problems(first, built_at=float('inf'))
        self.assertIn(f'frontend source differs from {first[:12]}: frontend/src/App.jsx', problems)

    def test_build_output_is_git_ignored(self):
        result = subprocess.run(['git', '-C', str(ROOT), 'check-ignore', 'frontend/dist/index.html',
                                 'frontend/node_modules/x'], capture_output=True, text=True)
        self.assertEqual(result.stdout.split(), ['frontend/dist/index.html', 'frontend/node_modules/x'])


if __name__ == '__main__':
    unittest.main()
