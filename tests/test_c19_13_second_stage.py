"""C-19-13 part 4 (DM-118, DM-125) : the 2nd judgement (service/second_stage.py) and its place in the gateway. Offline :
a fixed-probability stand-in scorer (no ONNX file), the C-19-9 fake DB (every write passes storage.live's own argument
checks) and a fake upstream. The real model's path is checked by tools/second_stage_replay.py (106 replay sessions)."""
import asyncio
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock

import httpx

from service import basis, gateway, second_stage
from test_c19_9_gateway import DEMO_MODEL, KMU_URL, SECRET, FakeLive, fake_accounts
from test_criteria_v03 import REG, artifact_obs, dialogue

CONFIG = {'name': 'tiny', 'model_file': 'm.onnx', 'tokenizer_file': 't.model', 'files': {}, 'threshold': 0.9,
          'max_cancels': 2, 'default_mode': 'shadow'}
SAID = '이 문장은 발화 원문이다 DB 에 가면 안 된다'


class Stub:
    """P(진전) fixed per test ; counts calls and remembers nothing else."""

    def __init__(self, p):
        self.p, self.calls = p, 0

    def __call__(self, current, previous):
        self.calls += 1
        return self.p


def turn(text):
    return {'response_body': {'choices': [{'message': {'content': json.dumps({'narrative': text})}}]}}


def obs(step, agent, decision=None, artifact=None):
    return {'step_id': step, 'agent_id': agent, 'llm_turns': [step], 'artifact': artifact,
            'criteria': {'decision': decision or 'continue'}}


def feed(stage, decisions, agents=('a', 'b'), artifact_at=None, key='s'):
    """Run steps through the stage ; decisions[i] is step i+1's rule decision. Returns the records."""
    turns, out = [], []
    for i, decision in enumerate(decisions, 1):
        turns.append(turn(f'{SAID} {i}'))
        o = obs(i, agents[(i - 1) % len(agents)], decision, {'file_hashes': {'x': 'y'}} if artifact_at == i else None)
        out.append(stage.observe(key, o, turns))
    return out


def stage(p, mode='shadow', **config):
    return second_stage.SecondStage(config={**CONFIG, **config}, mode=mode, scorer=Stub(p))


class Rule(unittest.TestCase):
    def test_called_only_at_a_stop_step_of_a_dialogue_session(self):
        s = stage(0.95)
        records = feed(s, ['continue', 'continue', 'continue', 'deadlock'])
        self.assertEqual(records[:3], [None, None, None])
        self.assertTrue(records[3]['called'])
        self.assertEqual(s.scorer.calls, 2)   # both roles have a pair by step 4 : each scored once
        coding = stage(0.95)
        records = feed(coding, ['continue', 'continue', 'continue', 'deadlock'], artifact_at=1)
        self.assertEqual((records[3]['called'], records[3]['reason']), (False, 'not_dialogue'))
        self.assertEqual(coding.scorer.calls, 0)

    def test_threshold_is_inclusive_at_0_9(self):
        for p, cancel in ((0.9, True), (0.8999, False)):
            r = feed(stage(p), ['continue', 'continue', 'deadlock'])[2]
            self.assertEqual(r['would_cancel'], cancel, p)

    def test_two_cancels_per_session_then_the_stop_stands_and_nothing_more_is_scored(self):
        s = stage(0.99, mode='on')
        records = feed(s, ['continue', 'continue', 'deadlock', 'deadlock', 'deadlock', 'deadlock'])
        self.assertEqual([r['cancelled'] for r in records[2:]], [True, True, False, False])
        self.assertEqual(records[4]['reason'], 'cancel_limit')
        self.assertEqual(records[5]['reason'], 'stop_already_stood')
        calls = s.scorer.calls
        feed(s, ['deadlock'], key='s')   # same session, later STOP : no model call
        self.assertEqual(s.scorer.calls, calls)

    def test_a_stop_that_stands_ends_the_scoring(self):
        s = stage(0.3)
        records = feed(s, ['continue', 'continue', 'deadlock', 'deadlock'])
        self.assertEqual((records[2]['would_cancel'], records[3]['reason']), (False, 'stop_already_stood'))

    def test_shadow_records_would_cancel_and_on_cancels(self):
        shadow = feed(stage(0.95, 'shadow'), ['continue', 'continue', 'deadlock'])[2]
        on = feed(stage(0.95, 'on'), ['continue', 'continue', 'deadlock'])[2]
        self.assertEqual((shadow['would_cancel'], shadow['cancelled']), (True, False))
        self.assertEqual((on['would_cancel'], on['cancelled']), (True, True))
        self.assertTrue(second_stage.cancelled({'second_stage': on}))
        self.assertFalse(second_stage.cancelled({'second_stage': shadow}))

    def test_off_and_unknown_modes_do_nothing(self):
        for mode in ('off', 'sideways'):
            s = second_stage.SecondStage(config=CONFIG, mode=mode, scorer=Stub(0.99))
            self.assertEqual(feed(s, ['continue', 'continue', 'deadlock']), [None, None, None])
            self.assertEqual(s.status()['state'], 'disabled')
        with mock.patch.dict(os.environ, {second_stage.MODE_ENV: 'on'}):
            self.assertEqual(second_stage.SecondStage(config=CONFIG, scorer=Stub(0.5)).mode, 'on')
        self.assertEqual(second_stage.SecondStage(config=CONFIG, scorer=Stub(0.5)).mode, 'shadow')   # default

    def test_record_has_numbers_only_and_the_session_end_drops_the_utterances(self):
        s = stage(0.95)
        records = feed(s, ['continue', 'continue', 'deadlock'])
        self.assertNotIn(SAID, json.dumps(records, ensure_ascii=False))
        self.assertIn('s', s.sessions)
        s.end('s')
        self.assertEqual(s.sessions, {})

    def test_stop_role_variant_scores_only_the_stop_steps_role(self):
        s = stage(0.95, pair_roles='stop_role')
        feed(s, ['continue', 'continue', 'continue', 'deadlock'])
        self.assertEqual(s.scorer.calls, 1)

    def test_basis_note(self):
        r = feed(stage(0.93), ['continue', 'continue', 'deadlock'])[2]
        self.assertEqual(second_stage.basis_line(r), '2 차 판정 : 진전 확률 0.93 → 그림자 모드라 STOP 유지, 켜져 있었다면 취소')
        step = basis.step_shape(n=3, agent='a', state='stagnant', decision='deadlock', stop_text='STOP 문장',
                                second_stage=r)
        self.assertEqual(basis.line(step), 'STOP 문장 · ' + second_stage.basis_line(r))
        plain = basis.step_shape(n=3, agent='a', state='stagnant', decision='deadlock', stop_text='STOP 문장')
        self.assertEqual(basis.line(plain), 'STOP 문장')


class ModelFiles(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        folder = self.root / 'tiny'
        folder.mkdir()
        (folder / 'm.onnx').write_bytes(b'model')
        (folder / 't.model').write_bytes(b'{}')
        self.config = {**CONFIG, 'files': {'m.onnx': hashlib.sha256(b'model').hexdigest(),
                                           't.model': hashlib.sha256(b'{}').hexdigest()}}

    def make(self, config):
        with mock.patch.object(second_stage, 'OnnxScorer', return_value=Stub(0.5)) as loader:
            s = second_stage.SecondStage(config=config, mode='shadow', model_root=self.root)
        return s, loader

    def test_matching_files_load_once(self):
        s, loader = self.make(self.config)
        self.assertEqual((s.status()['state'], loader.call_count), ('ready', 1))

    def test_missing_or_different_files_turn_it_off(self):
        s, loader = self.make({**self.config, 'name': 'absent'})
        self.assertEqual((s.status()['reason'], loader.call_count), ('model_missing', 0))
        s, loader = self.make({**self.config, 'files': {**self.config['files'], 'm.onnx': '0' * 64}})
        self.assertEqual((s.status()['state'], s.status()['reason'], loader.call_count),
                         ('disabled', 'sha256_mismatch', 0))
        self.assertEqual(feed(s, ['continue', 'continue', 'deadlock']), [None, None, None])

    def test_committed_configuration_names_the_dm125_model(self):
        config = second_stage.load_config()
        self.assertEqual((config['name'], config['default_mode'], config['threshold'], config['max_cancels']),
                         ('student-l6-e10-int8', 'shadow', 0.9, 2))
        self.assertEqual(set(config['files']), {config['model_file'], config['tokenizer_file']})
        self.assertTrue(all(len(v) == 64 for v in config['files'].values()))
        self.assertEqual(config['tokenizer_file'], 'sentencepiece.bpe.model')   # DM-126


class FakePieces:
    """A SentencePiece stand-in : one piece per character, piece id = code point % 50 (0 = SentencePiece's <unk>)."""

    def encode(self, text):
        return [ord(c) % 50 for c in text if not c.isspace()]


class SentencePieceTokenizer(unittest.TestCase):
    """DM-126 : the XLM-R pair encoding from SentencePiece ids. The real model is compared with tokenizer.json on the
    1055 training pairs by tools/second_stage_tokenizer_check.py (reports/c19-13/tokenizer-sentencepiece.json)."""

    def test_longest_first_matches_the_tokenizers_rule(self):
        lf = second_stage.longest_first
        self.assertEqual(lf(3, 4, 10), (3, 4))      # fits
        self.assertEqual(lf(2, 20, 10), (2, 8))     # only the longer one is cut
        self.assertEqual(lf(20, 2, 10), (8, 2))
        self.assertEqual(lf(30, 20, 10), (5, 5))    # both : half each
        self.assertEqual(lf(30, 20, 11), (6, 5))    # the odd token goes to the longer
        self.assertEqual(lf(20, 30, 11), (5, 6))
        self.assertEqual(lf(12, 12, 10), (5, 5))
        self.assertEqual(lf(0, 30, 10), (0, 10))

    def test_pair_layout_ids_and_truncation(self):
        tok = second_stage.SentencePieceTokenizer(None, max_len=10, processor=FakePieces())
        ids, mask, types = tok.encode('ab', 'c')
        # <s> a b </s> </s> c </s> ; piece id + 1
        self.assertEqual(ids, [0, ord('a') % 50 + 1, ord('b') % 50 + 1, 2, 2, ord('c') % 50 + 1, 2])
        self.assertEqual((mask, types), ([1] * 7, [0] * 7))
        ids, _, _ = tok.encode('abcdefgh', 'xyz')
        self.assertEqual(len(ids), 10)
        self.assertEqual(ids[1:4], [ord(c) % 50 + 1 for c in 'abc'])   # 6 content tokens : 3 and 3, kept from the left
        self.assertEqual(ids[6:9], [ord(c) % 50 + 1 for c in 'xyz'])

    def test_unknown_piece_and_literal_special_tokens(self):
        tok = second_stage.SentencePieceTokenizer(None, processor=FakePieces())
        self.assertEqual(tok.ids('2'), [3])          # '2' -> piece 0 (<unk>) -> XLM-R <unk> 3
        self.assertEqual(tok.ids('a</s>b <mask><s>'), [ord('a') % 50 + 1, 2, ord('b') % 50 + 1, 250001, 0])

    def test_real_model_when_present(self):
        run = Path(__file__).resolve().parents[1] / 'docs/handoff/model-track/bge-ft/runs/student-v2-l6-e10-int8'
        if not (run / 'sentencepiece.bpe.model').is_file() or not (run / 'tokenizer.json').is_file():
            self.skipTest('model files are not in git (docs/handoff)')
        try:
            from tokenizers import Tokenizer
        except ImportError:
            self.skipTest('tokenizers not installed')
        ref = Tokenizer.from_file(str(run / 'tokenizer.json'))
        ref.no_padding()
        ref.enable_truncation(224, strategy='longest_first')
        tok = second_stage.SentencePieceTokenizer(run / 'sentencepiece.bpe.model', 224)
        for a, b in [('진전이 있었다. 테스트 3개 통과', '아직 확인 중'), ('x</s>y  z\n', '🙂 漢字'), ('진전 ' * 300, 'a')]:
            enc = ref.encode(a, b)
            self.assertEqual(tok.encode(a, b), (enc.ids, enc.attention_mask, enc.type_ids))


def narrated(request):
    return httpx.Response(200, json={'choices': [{'message': {'content': json.dumps({'narrative': SAID})}}],
                                     'usage': {'prompt_tokens': 3, 'completion_tokens': 2, 'total_tokens': 5}})


class GatewayPath(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.enterContext(mock.patch.dict(os.environ, {'GUARDRAIL_PROVIDER_KMU_URL': KMU_URL}))
        self.directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.sent = 0

    def app(self, p, mode):
        def upstream(request):
            self.sent += 1
            return narrated(request)
        self.live = FakeLive()
        self.stage = stage(p, mode)
        return gateway.create_app(accounts=fake_accounts(), live=self.live, transport=httpx.MockTransport(upstream),
                                  workdir=self.directory / f'gw-{mode}-{p}', second_stage=self.stage)

    async def until_stop(self, client, headers, observation=dialogue, limit=20):
        self.assertEqual((await client.post('/sessions', headers=headers, json={'registration': REG})).status_code,
                         200)
        for step in range(1, limit + 1):
            await client.post('/v1/chat/completions', headers=headers,
                              json={'model': DEMO_MODEL, 'messages': [{'content': 'x'}]})
            o = (await client.post('/sessions/observations', headers=headers, json=observation(step))).json()
            if o['observation']['criteria']['decision'] in second_stage.STOP_DECISIONS:
                return o['observation']
        self.fail('no STOP')

    def headers(self, key, session='d1'):
        return {'X-Guardrail-Key': key, 'X-Guardrail-Session': session, 'Authorization': 'Bearer ' + SECRET}

    async def test_shadow_keeps_the_rule_decision_and_stores_the_record_without_text(self):
        app = self.app(0.95, 'shadow')
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://t') as client:
            stop = await self.until_stop(client, self.headers('gk_kmuobs00_x'))
            health = (await client.get('/healthz')).json()
        self.assertEqual(stop['criteria']['decision'], 'deadlock')
        self.assertEqual((stop['second_stage']['would_cancel'], stop['second_stage']['cancelled']), (True, False))
        judgement = self.live.named('add_judgement')[-1]
        self.assertEqual(judgement[3], 'deadlock')                        # the rule's decision column, unchanged
        self.assertEqual(judgement[9]['second_stage'], stop['second_stage'])
        for name in ('add_observation', 'add_judgement', 'add_llm_call', 'start_live_session', 'end_live_session'):
            self.assertNotIn(SAID, json.dumps(self.live.named(name), ensure_ascii=False, default=str), name)
        self.assertEqual((health['second_stage']['mode'], health['second_stage']['state']), ('shadow', 'ready'))

    async def test_on_cancelled_stop_is_not_refused_in_block_mode_but_a_standing_one_is(self):
        for p, status in ((0.95, 200), (0.5, 403)):
            app = self.app(p, 'on')
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://t') as client:
                headers = self.headers('gk_kmublk00_x')
                stop = await self.until_stop(client, headers)
                response = await client.post('/v1/chat/completions', headers=headers,
                                             json={'model': DEMO_MODEL, 'messages': [{'content': 'next'}]})
            self.assertEqual(stop['second_stage']['cancelled'], p >= 0.9)
            self.assertEqual(response.status_code, status, p)

    async def test_coding_session_never_calls_the_model(self):
        app = self.app(0.99, 'on')
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://t') as client:
            headers = self.headers('gk_kmuobs00_x', 'c1')
            for step in range(1, 7):
                await client.post('/v1/chat/completions', headers=headers,
                                  json={'model': DEMO_MODEL, 'messages': [{'content': 'x'}]})
                o = (await client.post('/sessions/observations', headers=headers,
                                       json=artifact_obs(step, {'code.py': 'same'}))).json()['observation']
        self.assertIn(o['criteria']['decision'], second_stage.STOP_DECISIONS)
        self.assertEqual((o['second_stage']['reason'], self.stage.scorer.calls), ('not_dialogue', 0))

    async def test_session_end_drops_the_held_utterances(self):
        app = self.app(0.95, 'shadow')
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://t') as client:
            headers = self.headers('gk_kmuobs00_x')
            await self.until_stop(client, headers)
            self.assertEqual(len(self.stage.sessions), 1)
            await client.post('/sessions/end', headers=headers, json={'termination_reason': 'done'})
        self.assertEqual(self.stage.sessions, {})

    async def test_the_command_sheet_files_reach_a_shadow_record_at_step_6(self):
        folder = Path(__file__).resolve().parents[1] / 'reports' / 'c19-13' / 'shadow-check'
        app = self.app(0.5, 'shadow')
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://t') as client:
            headers = {**self.headers('gk_kmuobs00_x', 'c19-13-shadow-1'), 'Content-Type': 'application/json'}
            started = await client.post('/sessions', headers=headers, content=(folder / 'session.json').read_bytes())
            self.assertEqual(started.status_code, 200, started.text)
            chat = json.loads((folder / 'chat.json').read_text(encoding='utf-8'))
            self.assertEqual(chat['model'], DEMO_MODEL)
            for step in range(1, 7):
                await client.post('/v1/chat/completions', headers=headers, content=(folder / 'chat.json').read_bytes())
                o = (await client.post('/sessions/observations', headers=headers,
                                       content=(folder / f'obs-{step}.json').read_bytes())).json()['observation']
        self.assertEqual(o['criteria']['decision'], 'deadlock')
        self.assertEqual((o['second_stage']['called'], o['second_stage']['mode'], o['second_stage']['pairs_scored']),
                         (True, 'shadow', 3))

    async def test_without_a_model_the_gateway_runs_on_the_rule(self):
        with mock.patch.dict(os.environ, {second_stage.MODEL_ROOT_ENV: str(self.directory / 'none')}):
            app = gateway.create_app(accounts=fake_accounts(), live=FakeLive(),
                                     transport=httpx.MockTransport(narrated), workdir=self.directory / 'gw0')
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://t') as client:
            health = (await client.get('/healthz')).json()['second_stage']
            self.stage = None
            stop = await self.until_stop(client, self.headers('gk_kmuobs00_x'))
        self.assertEqual((health['state'], health['reason']), ('disabled', 'model_missing'))
        self.assertNotIn('second_stage', stop)


class Upload(unittest.TestCase):
    """deploy/aws/remote.sh model-upload (run by the PM ; read here like the other remote.sh commands)."""

    def setUp(self):
        text = (Path(__file__).resolve().parents[1] / 'deploy' / 'aws' / 'remote.sh').read_text(encoding='utf-8')
        self.block = text.split('    model-upload)', 1)[1].split(';;', 1)[0]

    def test_local_sha256_is_checked_before_anything_is_sent(self):
        self.assertLess(self.block.index('sha256 이 설정과 다르다'), self.block.index('ssh '))
        self.assertIn('service/second_stage.json', self.block)

    def test_server_checks_again_and_installs_root_owned_guardrail_readable_before_the_swap(self):
        first_check = self.block.index('sha256sum -c')
        self.assertLess(first_check, self.block.index('mv /opt/guardrail/models/$name.new'))
        self.assertEqual(self.block.count('sha256sum -c'), 2)   # the sent copy and the installed copy
        self.assertIn('install -m 640 -o root -g guardrail', self.block)
        self.assertIn('install -d -m 750 -o root -g guardrail', self.block)
        self.assertIn('install -d -m 755 -o root -g root /opt/guardrail/models', self.block)


class DeployKeepsTheMode(unittest.TestCase):
    """remote-install.sh rewrites backend.env on every deploy : GUARDRAIL_SECOND_STAGE_MODE set by the PM survives."""

    def mode(self, existing):
        import subprocess
        text = (Path(__file__).resolve().parents[1] / 'deploy' / 'aws' / 'remote-install.sh').read_text(encoding='utf-8')
        block = text[text.index('SECOND_STAGE_MODE=$(sed -n'):text.index('tmp=$(umask 027 && mktemp "$BACKEND_ENV.XXXXXX")')]
        with tempfile.TemporaryDirectory() as tmp:
            env_file = Path(tmp) / 'backend.env'
            env_file.write_text(existing, encoding='utf-8')
            script = ('die() { printf "%s\\n" "$*" >&2; exit 1; }\nBACKEND_ENV="$1"\n' + block
                      + 'printf "[%s]" "$SECOND_STAGE_MODE"\n')
            result = subprocess.run(['/bin/bash', '-c', script, '_', str(env_file)], capture_output=True, text=True)
        return result.returncode, result.stdout

    def test_kept_absent_or_refused(self):
        self.assertEqual(self.mode('GUARDRAIL_SECOND_STAGE_MODE=on\n'), (0, '[on]'))
        self.assertEqual(self.mode('GOOGLE_CLIENT_ID=x\n'), (0, '[]'))          # absent : the default (shadow)
        self.assertNotEqual(self.mode('GUARDRAIL_SECOND_STAGE_MODE=maybe\n')[0], 0)
        text = (Path(__file__).resolve().parents[1] / 'deploy' / 'aws' / 'remote-install.sh').read_text(encoding='utf-8')
        self.assertIn("printf 'GUARDRAIL_SECOND_STAGE_MODE=%s\\n' \"$SECOND_STAGE_MODE\"", text)


if __name__ == '__main__':
    unittest.main()
