"""C-19-16b (DM-130) : live metrics — answered sessions, the metrics summary, the metrics and label API, the 403 cell
from the gateway's refusal rows, and the additive schema. Offline : no database (the SQL itself was run once against
a scratch PostgreSQL during the unit, reports/c19-16b/report.md)."""
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.auth import service
from backend.routers import live as live_router
from service import live_metrics
from storage import live

ROOT = Path(__file__).resolve().parents[1]
NOW = datetime(2026, 12, 1, 4, 0, tzinfo=timezone.utc)


def session(sid, status='ended', expected=None, by=None, refused=0):
    return {'id': sid, 'status': status, 'guardrail_mode': 'block', 'started_at': NOW, 'scenario_key': 'live',
            'label': None, 'expected': expected, 'expected_by': by, 'refused_requests': refused,
            'first_refused_step': None}


def judgement(sid, step, decision='continue', ns=300_000, **second):
    return {'session_id': sid, 'step': step, 'decision': decision, 'judgement_ns': ns,
            'second_called': second.get('called'), 'second_would_cancel': second.get('would'),
            'second_cancelled': second.get('cancelled'), 'second_ms': second.get('ms')}


class ScenarioAnswerTests(unittest.TestCase):
    def test_only_demo_normal_and_stall_keys_decide(self):
        for key, answer in (('DEMO-CT-normal-v1', 'normal'), ('DEMO-CL-stall-v1', 'stall'),
                            ('DEMO-MR-stall-v12', 'stall'), ('DEMO-CT-N-v1', None), ('live', None),
                            ('rehearsal-DEMO-CT-normal-v1', None), ('DEMO-ct-normal-v1', None), (None, None)):
            self.assertEqual(live.scenario_answer(key), answer, key)


class SummaryTests(unittest.TestCase):
    def summarize(self, sessions, judgements, truncated=False):
        return live_metrics.summarize({'sessions': sessions, 'judgements': judgements, 'truncated': truncated},
                                      project_id=10, period='24h', now=NOW)

    def test_no_sessions_is_zero_counts_and_null_latency(self):
        out = self.summarize([], [])
        self.assertEqual(out['sessions'], {'total': 0, 'running': 0, 'ended': 0})
        self.assertEqual(out['latency_ms'], {'rule': {'n': 0, 'p50': None, 'p99': None},
                                             'second': {'n': 0, 'p50': None, 'p99': None}})
        self.assertEqual(out['answered']['sessions'], 0)
        self.assertEqual(out['answered']['kept'], {'num': 0, 'den': 0})

    def test_counts_latency_second_stage_and_blocks(self):
        sessions = [session('a', refused=2), session('b'), session('c', status='active')]
        judgements = [judgement('a', 1, ns=200_000), judgement('a', 2, 'deadlock', ns=400_000, called=True,
                                                               would=False, cancelled=False, ms=40.0),
                      judgement('b', 1, ns=300_000),
                      judgement('b', 2, 'deadlock', ns=500_000, called=True, would=True, cancelled=True, ms=20.0),
                      judgement('c', 1, 'termination_failure', ns=100_000, called=False)]
        out = self.summarize(sessions, judgements)
        self.assertEqual(out['sessions'], {'total': 3, 'running': 1, 'ended': 2})
        # b's STOP was cancelled by the 2nd judgement (mode on) : not a STOP session.
        self.assertEqual(out['stops'], {'sessions': 2})
        self.assertEqual(out['blocked'], {'sessions': 1, 'refused_requests': 2})
        self.assertEqual(out['second_stage'], {'stop_steps': 3, 'called': 2, 'would_cancel': 1, 'cancelled': 1})
        self.assertEqual(out['latency_ms']['rule'], {'n': 5, 'p50': 0.3, 'p99': 0.496})
        self.assertEqual(out['latency_ms']['second'], {'n': 2, 'p50': 30.0, 'p99': 39.8})

    def test_answered_metrics_leave_out_unsettled_and_unanswered_sessions(self):
        sessions = [session('n-kept', expected='normal', by='scenario'),
                    session('n-fp', expected='normal', by='user'),
                    session('n-running', status='active', expected='normal', by='scenario'),
                    session('s-hit', status='active', expected='stall', by='scenario'),
                    session('s-miss', expected='stall', by='scenario'),
                    session('unknown')]
        judgements = [judgement('n-fp', 3, 'deadlock'), judgement('s-hit', 4, 'deadlock'),
                      judgement('unknown', 2, 'deadlock')]
        a = self.summarize(sessions, judgements)['answered']
        self.assertEqual((a['sessions'], a['settled'], a['pending']), (5, 4, 1))
        self.assertEqual(a['by'], {'scenario': 4, 'user': 1})
        self.assertEqual((a['kept'], a['false_positive'], a['stall_detected']),
                         ({'num': 1, 'den': 2}, {'num': 1, 'den': 2}, {'num': 1, 'den': 2}))

    def test_percentile_is_linear_like_percentile_cont(self):
        self.assertEqual(live_metrics.percentile([1, 2, 3, 4], 0.5), 2.5)
        self.assertEqual(live_metrics.percentile([5], 0.99), 5)
        self.assertIsNone(live_metrics.percentile([], 0.5))


class FakeCursor:
    def __init__(self, scenario_key):
        self.scenario_key, self.calls, self.rows = scenario_key, [], []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def execute(self, sql, params=()):
        q = ' '.join(sql.split())
        self.calls.append((q, params))
        if q.startswith('SELECT id, status, source FROM sessions'):
            self.rows = [(params[0], 'ended', 'live')] if params[0] == 'p10-a' else []
        elif q.startswith('SELECT sc.scenario_key'):
            self.rows = [(self.scenario_key,)]
        else:
            self.rows = []

    def fetchone(self):
        return self.rows[0] if self.rows else None


class FakeConnection:
    def __init__(self, cursor):
        self._cursor = cursor

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def cursor(self):
        return self._cursor


class SetLabelTests(unittest.TestCase):
    def run_label(self, scenario_key, expected, session_id='p10-a'):
        cursor = FakeCursor(scenario_key)
        with patch.object(live, 'get_connection', lambda: FakeConnection(cursor)):
            return live.set_session_label(session_id, expected, 7), cursor.calls

    def test_store_update_and_remove(self):
        result, calls = self.run_label('live', 'stall')
        self.assertEqual(result, {'expected': 'stall', 'by': 'user'})
        self.assertTrue(calls[-1][0].startswith('INSERT INTO session_labels'))
        self.assertIn('ON CONFLICT (session_id) DO UPDATE', calls[-1][0])
        self.assertEqual(calls[-1][1], ('p10-a', 'stall', 7))
        result, calls = self.run_label('live', None)
        self.assertEqual((result, calls[-1][0]), ({'expected': None, 'by': None},
                                                  'DELETE FROM session_labels WHERE session_id = %s'))

    def test_scenario_decided_unknown_and_bad_values_are_refused(self):
        with self.assertRaisesRegex(ValueError, 'answered by scenario'):
            self.run_label('DEMO-CT-normal-v1', 'stall')
        with self.assertRaises(LookupError):
            self.run_label('live', 'normal', session_id='p10-zzz')
        with self.assertRaises(ValueError):
            self.run_label('live', 'success')


class SchemaTests(unittest.TestCase):
    def test_session_labels_is_additive_and_cascades(self):
        schema = (ROOT / 'storage' / 'schema.sql').read_text(encoding='utf-8')
        block = schema[schema.index('CREATE TABLE IF NOT EXISTS session_labels'):]
        block = block[:block.index(');') + 2]
        self.assertIn("CHECK (expected IN ('normal', 'stall'))", block)
        self.assertIn('ON DELETE CASCADE', block)
        self.assertIn('ON DELETE SET NULL', block)
        self.assertNotIn('TEXT', block)   # a value, who and when : no sentence column
        self.assertNotIn('DROP ', block)


# --- API ---

PROJECTS = {7: [{'id': 1, 'name': '데모', 'read_only': True, 'provider': 'kmu'},
                {'id': 10, 'name': '내 에이전트', 'read_only': False, 'provider': 'kmu'}],
            8: [{'id': 20, 'name': '남의 것', 'read_only': False, 'provider': 'openai'}]}
ROWS = {10: [{'id': 'p10-a', 'scenario_id': 1, 'status': 'active', 'termination_reason': None, 'phase': None,
              'guardrail_mode': 'block', 'model': 'm', 'steps_reached': None, 'total_tokens': None,
              'first_stop_step': None, 'started_at': NOW, 'ended_at': None}],
        20: []}
FACTS = {'p10-a': {'scenario_key': 'DEMO-CL-stall-v1', 'expected': 'stall', 'expected_by': 'scenario',
                   'refused_requests': 3, 'first_refused_step': 3}}
STOP = {'decision': 'deadlock', 'criteria_version': 'deadlock-v0.3',
        'explanation': {'template_id': 'E1', 'text': '세 step 동안 진전이 없습니다.'}}
PROGRESS = {'observations': [{'step': n, 'agent_id': 'dev', 'observed_at': NOW, 'observation_data': {}}
                             for n in (1, 2)],
            'judgements': [{'step': 1, 'agent_id': 'dev', 'decision': 'continue',
                            'result_data': {'progress': {'state': 'baseline'}, 'criteria': {}}},
                           {'step': 2, 'agent_id': 'dev', 'decision': 'deadlock',
                            'result_data': {'progress': {'state': 'stagnant'}, 'criteria': STOP}}]}


@contextmanager
def no_db():
    yield object()


def fetch_sessions(conn, project_id, limit, offset, owner):
    mine = {p['id'] for p in PROJECTS[owner]}
    items = ROWS.get(project_id, []) if project_id in mine else []
    return {'items': items, 'total': len(items), 'limit': limit, 'offset': offset}


def fetch_session_detail(conn, project_id, session_id, owner):
    return next((r for r in fetch_sessions(conn, project_id, 50, 0, owner)['items'] if r['id'] == session_id), None)


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.metric_calls, self.labels = [], []

        def metric_rows(project_id, since):
            self.metric_calls.append((project_id, since))
            return {'sessions': [session('p10-a', status='active', expected='stall', by='scenario', refused=3)],
                    'judgements': [judgement('p10-a', 2, 'deadlock', called=True, would=False, cancelled=False,
                                             ms=12.0)]}

        def set_label(session_id, expected, user_id):
            self.labels.append((session_id, expected, user_id))
            if session_id == 'p10-a':
                raise ValueError('answered by scenario')
            return {'expected': expected, 'by': 'user' if expected else None}

        for obj, name, value in ((live_router.accounts, 'list_projects', lambda uid: PROJECTS[uid]),
                                 (live_router, 'db_connection', no_db), (live_router, 'fetch_sessions', fetch_sessions),
                                 (live_router, 'fetch_session_detail', fetch_session_detail),
                                 (live_router, '_now', lambda: NOW),
                                 (live_router.live, 'get_session_progress', lambda sid, after: PROGRESS),
                                 (live_router.live, 'get_session_llm_calls', lambda sid: []),
                                 (live_router.live, 'get_session_facts',
                                  lambda ids: {i: FACTS[i] for i in ids if i in FACTS}),
                                 (live_router.live, 'get_project_metric_rows', metric_rows),
                                 (live_router.live, 'set_session_label', set_label)):
            p = patch.object(obj, name, value)
            p.start()
            self.addCleanup(p.stop)
        state = patch('backend.auth.service.fetch_account_state', return_value={
            'account_status': 'active', 'can_restore': None, 'deletion_requested_at': None, 'deletion_due_at': None})
        state.start()
        self.addCleanup(state.stop)
        app = FastAPI()
        app.include_router(live_router.router)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.addCleanup(service._sessions.clear)

    def sign_in(self, user_id):
        """Sign in and return the session's CSRF token (what /api/auth/me gives the screen)."""
        token = service.create_session({'id': user_id, 'sub': f'g-{user_id}'})
        self.client.cookies.set('guardrail_session', token)
        return service._sessions[service._hash(token)][1]['csrf_token']

    def test_metrics_need_sign_in_and_an_own_writable_project(self):
        self.assertEqual(self.client.get('/api/live/metrics?project_id=10').status_code, 401)
        self.sign_in(7)
        for pid in (1, 20, 99):
            self.assertEqual(self.client.get(f'/api/live/metrics?project_id={pid}').status_code, 404, pid)
        self.assertEqual(self.client.get('/api/live/metrics?project_id=10&period=30d').status_code, 422)
        self.assertEqual(self.metric_calls, [])

    def test_metrics_shape_and_period(self):
        self.sign_in(7)
        response = self.client.get('/api/live/metrics?project_id=10&period=1h')
        self.assertEqual((response.status_code, response.headers['cache-control']), (200, 'no-store'))
        body = response.json()
        self.assertEqual(self.metric_calls, [(10, NOW - timedelta(hours=1))])
        self.assertEqual((body['version'], body['project_id'], body['period']), ('service-live-metrics-v1', 10, '1h'))
        self.assertEqual((body['stops'], body['blocked']), ({'sessions': 1}, {'sessions': 1, 'refused_requests': 3}))
        self.assertEqual(body['answered']['stall_detected'], {'num': 1, 'den': 1})
        self.assertEqual(body['latency_ms']['second'], {'n': 1, 'p50': 12.0, 'p99': 12.0})

    def test_list_and_detail_carry_the_answer_and_the_403_cell_from_refusals(self):
        self.sign_in(7)
        row = self.client.get('/api/live/sessions').json()['sessions'][0]
        self.assertEqual((row['scenario_key'], row['expected'], row['expected_by'], row['refused_requests'],
                          row['blocked_step']), ('DEMO-CL-stall-v1', 'stall', 'scenario', 3, 3))
        detail = self.client.get('/api/live/sessions/p10-a').json()['session']
        self.assertEqual([(r['n'], r['blocked']) for r in detail['step_rows']], [(1, False), (2, False), (3, True)])
        self.assertEqual(detail['expected'], 'stall')

    def label(self, sid, body):
        return self.client.put(f'/api/live/sessions/{sid}/label', json=body)

    def test_label_checks_csrf_owner_and_scenario(self):
        self.assertEqual(self.label('p10-a', {'expected': 'normal', 'csrf_token': 'x'}).status_code, 401)
        token = self.sign_in(7)
        self.assertEqual(self.label('p10-a', {'expected': 'normal', 'csrf_token': 'wrong'}).status_code, 403)
        self.assertEqual(self.label('p10-a', {'expected': 'maybe', 'csrf_token': token}).status_code, 422)
        self.assertEqual(self.label('p20-theirs', {'expected': 'normal', 'csrf_token': token}).status_code, 404)
        self.assertEqual(self.label('p10-a', {'expected': 'normal', 'csrf_token': token}).status_code, 409)
        self.assertEqual(self.labels, [('p10-a', 'normal', 7)])

    def test_label_stores_and_clears(self):
        ROWS[10].append({**ROWS[10][0], 'id': 'p10-b'})
        self.addCleanup(ROWS[10].pop)
        token = self.sign_in(7)
        response = self.label('p10-b', {'expected': 'normal', 'csrf_token': token})
        self.assertEqual((response.status_code, response.json()['expected'], response.json()['by']),
                         (200, 'normal', 'user'))
        self.assertEqual(self.label('p10-b', {'expected': None, 'csrf_token': token}).json()['expected'], None)

    def test_the_backend_app_serves_the_new_routes(self):
        from backend.main import app
        paths = app.openapi()['paths']
        self.assertIn('/api/live/metrics', paths)
        self.assertIn('put', paths['/api/live/sessions/{session_id}/label'])


if __name__ == '__main__':
    unittest.main()
