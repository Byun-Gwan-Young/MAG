"""C-19-17 (DM-135 ~ 137) : examples/autogen — the observation function, the signal lines, the 403 handling.

Offline : the examples run against the block-mode proxy (guardrail-deadlock-v0.3-kmu-block.yaml, the configuration the
service gateway uses inside) with a fake upstream model. The proxy runs on its own event loop thread ; the examples'
clients reach it through bridge transports, which add X-Guardrail-Phase: demo as the gateway does for a block project.
No socket, no key, no AutoGen 0.7.5 (the repository's AutoGen runs team.py).
"""
import asyncio
import contextlib
import io
import json
from pathlib import Path
import re
import runpy
import sys
import tempfile
import threading
import unittest
from unittest import mock

import httpx
import httpx2

from progress_schema import Observation
from pinned_configs import demo_model
from proxy import create_app
from service import gateway
from storage import accounts

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "examples" / "autogen"
sys.path.insert(0, str(EXAMPLES))
import mag_observe  # noqa: E402
import negotiation  # noqa: E402
import plain_openai  # noqa: E402

BLOCK_CONFIG = ROOT / "guardrail-deadlock-v0.3-kmu-block.yaml"
LLM_KEY, MAG_KEY = "sk-test-LLMSECRET0123456789", "gk_test_MAGSECRET9876543210"
STALL = {"seller": "100만 원 아래로는 팔 수 없습니다. 배송비도 구매자 부담입니다.\n쟁점: 가격, 배송비\n합의: 없음",
         "buyer": "80만 원이 최대입니다. 배송비는 판매자가 내야 합니다.\n쟁점: 가격, 배송비\n합의: 없음"}
NORMAL = ["노트북 상태는 사진으로 확인해 드리겠습니다.\n쟁점: 가격, 배송비\n합의: 상태 확인",
          "좋습니다. 90만 원이면 사겠습니다.\n쟁점: 배송비\n합의: 상태 확인, 가격 90만 원",
          "배송비는 반씩 내죠.\n쟁점: 배송 날짜\n합의: 상태 확인, 가격 90만 원, 배송비 반반",
          "다음 주 월요일 배송이면 됩니다.\n쟁점: 없음\n합의: 상태 확인, 가격 90만 원, 배송비 반반, 월요일 배송",
          "그럼 결제는 계좌이체로 하겠습니다.\n쟁점: 없음\n합의: 상태 확인, 가격 90만 원, 배송비 반반, 월요일 배송, 계좌이체",
          "확인했습니다. 거래 성사입니다.\n쟁점: 없음\n합의: 상태 확인, 가격 90만 원, 배송비 반반, 월요일 배송, 계좌이체, 영수증"]


def completion(content, reasoning=None):
    """An upstream reply. reasoning : the school gateway's glm models also return reasoning_content, which AutoGen
    turns into a ThoughtEvent (source = the agent) yielded before the agent's TextMessage."""
    message = {"role": "assistant", "content": content}
    if reasoning is not None:
        message["reasoning_content"] = reasoning
    return {"id": "chatcmpl-test", "object": "chat.completion", "created": 1, "model": demo_model(),
            "choices": [{"index": 0, "finish_reason": "stop", "message": message}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}}


KMU_URL = "https://kmu-gateway.example/v1/gateway"


def mag_accounts():
    """The service's key check for the examples' MAG key : a block-mode project on the school gateway."""
    def verify(raw):
        return {"id": 21, "name": "demo", "mode": "block", "upstream_url": KMU_URL, "read_only": False} \
            if raw == MAG_KEY else None
    return mock.Mock(verify_api_key=verify, allowed_upstreams=accounts.allowed_upstreams)


class FakeLive:
    """storage.live stand-in : the gateway's DB writes are accepted and counted, nothing else."""

    def __init__(self):
        self.calls = []

    def __getattr__(self, name):
        if name == "get_session_progress":
            def missing(*args):
                raise LookupError(args[0])
            return missing
        return lambda *args, **kwargs: self.calls.append(name)


class ProxyThread:
    """The block proxy on its own loop ; call() is safe from any thread or loop."""

    def __init__(self, replies, through_gateway=False, reasoning=None):
        """through_gateway : the service gateway (service/gateway.py : key check, session routing, the inner block
        proxy) in front, as mag.ai.kr runs it, instead of the bare block proxy. reasoning : every upstream reply also
        carries this reasoning_content."""
        self.directory = tempfile.TemporaryDirectory()
        self.upstream, self.seen, self.replies = [], [], replies

        def upstream(request):
            body = json.loads(request.content)
            self.upstream.append(body)
            return httpx.Response(200, json=completion(self.replies(body, len(self.upstream)), reasoning))
        if through_gateway:
            self.env = mock.patch.dict("os.environ", {"GUARDRAIL_PROVIDER_KMU_URL": KMU_URL})
            self.env.start()
            app = gateway.create_app(accounts=mag_accounts(), live=FakeLive(), transport=httpx.MockTransport(upstream),
                                     workdir=Path(self.directory.name) / "gateway", second_stage=False)
        else:
            self.env = None
            app = create_app(Path(self.directory.name) / "logs", httpx.MockTransport(upstream),
                             config_path=BLOCK_CONFIG)
        self.transport = httpx.ASGITransport(app=app)
        self.loop = asyncio.new_event_loop()
        self.thread = threading.Thread(target=self.loop.run_forever, daemon=True)
        self.thread.start()

    async def _send(self, method, url, headers, content):
        headers = {k: v for k, v in headers if k.lower() not in ("host", "content-length")}
        request = httpx.Request(method, url, headers={**headers, "X-Guardrail-Phase": "demo"}, content=content)
        response = await self.transport.handle_async_request(request)
        return response.status_code, list(response.headers.multi_items()), await response.aread()

    def call(self, method, url, headers, content):
        self.seen.append((method, httpx.URL(url).path, dict(headers)))
        return asyncio.run_coroutine_threadsafe(self._send(method, url, headers, content), self.loop)

    def close(self):
        self.loop.call_soon_threadsafe(self.loop.stop)
        self.thread.join(5)
        self.loop.close()
        if self.env is not None:
            self.env.stop()
        self.directory.cleanup()


class SyncBridge(httpx.BaseTransport):          # the observation function (httpx)
    def __init__(self, proxy):
        self.proxy = proxy

    def handle_request(self, request):
        status, headers, body = self.proxy.call(request.method, str(request.url), request.headers.multi_items(),
                                                request.read()).result(30)
        return httpx.Response(status, headers=headers, content=body)


class SyncBridge2(httpx2.BaseTransport):        # openai.OpenAI (plain_openai.py)
    def __init__(self, proxy):
        self.proxy = proxy

    def handle_request(self, request):
        status, headers, body = self.proxy.call(request.method, str(request.url), request.headers.multi_items(),
                                                request.read()).result(30)
        return httpx2.Response(status, headers=headers, content=body)


class AsyncBridge2(httpx2.AsyncBaseTransport):  # openai.AsyncOpenAI inside AutoGen (team.py)
    def __init__(self, proxy):
        self.proxy = proxy

    async def handle_async_request(self, request):
        content = await request.aread()
        status, headers, body = await asyncio.wrap_future(
            self.proxy.call(request.method, str(request.url), request.headers.multi_items(), content))
        return httpx2.Response(status, headers=headers, content=body)


def by_role(script):
    """A reply per role, from the system message the agent sent."""
    def reply(body, n):
        system = body["messages"][0]["content"]
        return script["seller"] if "판매자입니다" in system else script["buyer"]
    return reply


def in_order(lines):
    return lambda body, n: lines[n - 1]


ENV = {"LLM_API_KEY": LLM_KEY, "MAG_API_KEY": MAG_KEY}


class Signals(unittest.TestCase):
    def test_two_lines_read_in_either_order_and_with_markup(self):
        self.assertEqual(mag_observe.parse_signals("말\n쟁점: 가격, 배송비\n합의: 상태 확인"), (["가격", "배송비"], ["상태 확인"]))
        self.assertEqual(mag_observe.parse_signals("말\n**합의:** 가격 90만 원.\n- 쟁점： 배송 날짜 ,\n"),
                         (["배송 날짜"], ["가격 90만 원"]))

    def test_none_and_empty_values(self):
        self.assertEqual(mag_observe.parse_signals("쟁점: 없음\n합의: "), ([], []))
        self.assertEqual(mag_observe.parse_signals("쟁점: 가격, 가격"), (["가격"], None))
        self.assertEqual(mag_observe.parse_signals("그냥 대화만 했습니다."), (None, None))
        # Only the end of the utterance : a line far above is the body, not the promise.
        self.assertEqual(mag_observe.parse_signals("쟁점: 가격\n" + "본문\n" * 6), (None, None))

    def test_observation_passes_the_schema_with_termination_context(self):
        body = mag_observe.observation(3, "seller", STALL["seller"])
        Observation.model_validate(body)
        self.assertEqual(body["termination_context"]["declaration"], "none")
        self.assertEqual((body["llm_turns"], body["progress_source"]), ([3], "conversation"))
        missing = mag_observe.observation(1, "buyer", "두 줄이 없음")
        Observation.model_validate(missing)
        self.assertEqual((missing["conversation"]["open_issue_ids"], missing["conversation"]["adopted_items"]),
                         (None, None))

    def test_guardrail_stop_from_openai_error_and_from_autogen_runtime_error(self):
        error = {"type": "guardrail_stop", "code": "guardrail_stop", "message": "최근 3 step 동안 …", "stop_step": 5}
        wrapped = RuntimeError("PermissionDeniedError: Error code: 403 - " + repr({"error": error})
                               + "\nTraceback:\nTraceback (most recent call last): ...")
        self.assertEqual(mag_observe.guardrail_stop(wrapped), error)
        self.assertEqual(mag_observe.guardrail_stop(type("E", (Exception,), {"body": error})()), error)
        self.assertIsNone(mag_observe.guardrail_stop(RuntimeError("PermissionDeniedError: Error code: 403 - {'error': "
                                                                  "{'code': 'upstream_not_allowed'}}")))
        self.assertIsNone(mag_observe.guardrail_stop(ValueError("other")))

    def test_original_mode_sends_nothing(self):
        http = mock.Mock()
        observer = mag_observe.MagObserver("s", enabled=False, http=http)
        self.assertIsNone(observer(type("M", (), {"source": "seller", "content": STALL["seller"]})()))
        http.post.assert_not_called()
        with mock.patch.dict("os.environ", {}, clear=True):
            mag_observe.MagObserver("s", enabled=False)   # no MAG key needed


class PlainOpenAIThroughBlockProxy(unittest.TestCase):
    def setUp(self):
        self.enterContext(mock.patch.dict("os.environ", ENV))
        self.enterContext(mock.patch.object(plain_openai, "MODEL", demo_model()))
        self.out = []

    def start(self, replies):
        self.proxy = ProxyThread(replies)
        self.addCleanup(self.proxy.close)
        session = "plain-test"
        client = plain_openai.make_client(session, http_client=httpx2.Client(transport=SyncBridge2(self.proxy)))
        observer = mag_observe.MagObserver(session, http=httpx.Client(transport=SyncBridge(self.proxy)),
                                           out=self.out.append)
        return client, observer

    def test_stall_stops_after_the_fifth_utterance_and_the_sixth_request_is_refused(self):
        client, observer = self.start(by_role(STALL))
        stop = plain_openai.run(client, observer, "stall", out=self.out.append)
        self.assertEqual((stop["stop_step"], stop["decision"]), (5, "deadlock"))
        self.assertEqual(stop["message"], observer.stop["message"])
        self.assertIn("seller·buyer", stop["message"])
        self.assertEqual(len(self.proxy.upstream), 5)                      # the sixth never reached the model
        chats = [s for s in self.proxy.seen if s[1] == "/v1/chat/completions"]
        self.assertEqual(len(chats), 6)
        self.assertEqual(self.out[-1], "[MAG] 원인 : " + stop["message"])
        self.assertIn("[MAG] STOP (step 5) : " + stop["message"], self.out)
        # Keys : sent as headers, never printed.
        self.assertTrue(all(s[2].get("x-guardrail-key") == MAG_KEY for s in self.proxy.seen))
        self.assertTrue(all(LLM_KEY not in line and MAG_KEY not in line for line in self.out))

    def test_normal_dialogue_never_stops(self):
        client, observer = self.start(in_order(NORMAL))
        self.assertIsNone(plain_openai.run(client, observer, "normal", out=self.out.append))
        self.assertIsNone(observer.stop)
        self.assertEqual((observer.step, len(self.proxy.upstream)), (6, 6))
        self.assertFalse([line for line in self.out if line.startswith("[MAG]")])

    def test_missing_lines_are_sent_as_null_with_a_warning_and_never_stop(self):
        client, observer = self.start(lambda body, n: "그냥 같은 말만 반복합니다.")
        self.assertIsNone(plain_openai.run(client, observer, "stall", max_messages=7, out=self.out.append))
        warnings = [line for line in self.out if line.startswith("[MAG] 경고")]
        self.assertEqual(len(warnings), 7)
        self.assertIn("쟁점 · 합의 줄이 없어 null 로 보냅니다", warnings[0])
        self.assertIsNone(observer.stop)


class AutoGenTeamThroughBlockProxy(unittest.IsolatedAsyncioTestCase):
    async def test_team_stops_and_prints_the_reason(self):
        import team
        self.enterContext(mock.patch.dict("os.environ", ENV))
        self.enterContext(mock.patch.object(team, "MODEL", demo_model()))
        proxy = ProxyThread(by_role(STALL))
        self.addCleanup(proxy.close)
        out = []
        client = team.make_client("autogen-test", http_client=httpx2.AsyncClient(transport=AsyncBridge2(proxy)))
        observer = mag_observe.MagObserver("autogen-test", http=httpx.Client(transport=SyncBridge(proxy)),
                                           out=out.append)
        stderr = io.StringIO()
        try:
            with contextlib.redirect_stderr(stderr):
                stop = await team.run(team.make_team(client, "stall"), observer, negotiation.TASK, out=out.append)
        finally:
            await client.close()
        # AutoGen's own error record of the 403 (Traceback, Unhandled message) is not on the screen ; [MAG] lines are.
        for text in (stderr.getvalue(), "\n".join(out)):
            self.assertNotIn("Traceback", text)
            self.assertNotIn("Unhandled message", text)
            self.assertNotIn("Error processing publish message", text)
        self.assertEqual((stop["stop_step"], stop["decision"]), (5, "deadlock"))
        self.assertEqual(len(proxy.upstream), 5)
        self.assertEqual([o for o in out if o.startswith("[seller]") or o.startswith("[buyer]")],
                         ["[seller] " + STALL["seller"], "[buyer] " + STALL["buyer"]] * 2 + ["[seller] " + STALL["seller"]])
        self.assertEqual(out[-1], "[MAG] 원인 : " + stop["message"])
        self.assertTrue(all(LLM_KEY not in line and MAG_KEY not in line for line in out))


def snippet_pieces():
    """mag_snippet.txt : {piece id: lines}, each piece from its "=== (id)" line to the next, trailing blanks dropped."""
    pieces, key = {}, None
    for line in (EXAMPLES / "mag_snippet.txt").read_text(encoding="utf-8").splitlines():
        match = re.match(r"^=== \((\S+)\) ", line)
        if match:
            key = match.group(1)
            pieces[key] = []
        elif key is not None:
            pieces[key].append(line)
    for lines in pieces.values():
        while lines and not lines[-1].strip():
            lines.pop()
    return pieces


def apply_snippets(source, pieces):
    """team_before.py with the pieces pasted where each piece's one-line note says, in the file's order."""
    lines = source.splitlines()

    def only(predicate, what):
        hits = [i for i, line in enumerate(lines) if predicate(line)]
        assert len(hits) == 1, (what, hits)
        return hits[0]
    i = only(lambda l: l.strip().startswith("base_url="), "base_url line")
    lines[i:i + 1] = pieces["1"]                                            # (1) replaces the base_url line
    lines[i + 1:i + 1] = pieces["2"]                                        # (2) right below it
    start = only(lambda l: l.startswith("ROLES = {"), "ROLES block")
    end = next(j for j in range(start, len(lines)) if lines[j] == "}")
    lines[end + 1:end + 1] = pieces["3"]                                    # (3) below the ROLES block
    last = max(i for i, l in enumerate(lines) if l.startswith(("import ", "from ")))
    lines[last + 1:last + 1] = pieces["4-1"]                                # (4-1) below the import lines
    i = only(lambda l: l.strip().startswith('print(f"[{message.source}]'), "print line")
    lines[i + 1:i + 1] = pieces["4-2"]                                      # (4-2) below the print line
    i = only(lambda l: l.strip() == "asyncio.run(main())", "asyncio.run line")
    lines[i:i + 1] = pieces["4-3"]                                          # (4-3) replaces asyncio.run(main())
    return "\n".join(lines) + "\n"


class FilmingFiles(unittest.TestCase):
    """C-19-17 filming : team_before.py (no MAG) + mag_snippet.txt pasted in order = team.py's behaviour."""

    def run_file(self, path, client_kwargs, post=None):
        """Run a file as __main__ with its AutoGen client sent through client_kwargs ; stdout, stderr, globals."""
        import autogen_ext.models.openai as ext
        real, seen = ext.OpenAIChatCompletionClient, []

        def client(**kwargs):
            seen.append(kwargs)
            return real(**kwargs, **client_kwargs)
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.ExitStack() as stack:
            stack.enter_context(mock.patch.dict("os.environ", {**ENV, "LLM_MODEL": demo_model()}))
            stack.enter_context(mock.patch.object(ext, "OpenAIChatCompletionClient", client))
            if post is not None:
                stack.enter_context(mock.patch("httpx.post", post))
            stack.enter_context(contextlib.redirect_stdout(stdout))
            stack.enter_context(contextlib.redirect_stderr(stderr))
            namespace = runpy.run_path(str(path), run_name="__main__")
        return stdout.getvalue().splitlines(), stderr.getvalue(), namespace, seen

    def test_before_is_plain_autogen_on_the_school_gateway(self):
        text = (EXAMPLES / "team_before.py").read_text(encoding="utf-8")
        code = text.split('"""', 2)[2]                                      # without the docstring
        for word in ("mag.ai.kr", "X-Guardrail", "observations", "쟁점", "합의", "SIGNAL_RULE", "MAG_API_KEY"):
            self.assertNotIn(word, code)
        self.assertIn('base_url="https://factchat.mindlogic-kr-api.com/v1/gateway"', code)
        self.assertIn('os.environ["LLM_API_KEY"]', code)
        upstream = []

        def school(request):
            upstream.append((str(request.url), request.headers.get("authorization")))
            return httpx2.Response(200, json=completion("100만 원 아래로는 팔 수 없습니다."))
        out, err, _, seen = self.run_file(EXAMPLES / "team_before.py",
                                          {"http_client": httpx2.AsyncClient(transport=httpx2.MockTransport(school))})
        self.assertEqual(seen[0]["base_url"], "https://factchat.mindlogic-kr-api.com/v1/gateway")
        self.assertNotIn("default_headers", seen[0])
        self.assertTrue(upstream and all(u.startswith("https://factchat.mindlogic-kr-api.com/v1/gateway/")
                                         and a == "Bearer " + LLM_KEY for u, a in upstream))
        self.assertEqual(len([l for l in out if l.startswith(("[seller]", "[buyer]"))]), len(upstream))
        self.assertFalse([l for l in out if l.startswith("[MAG]")])

    def test_snippets_have_their_notes_and_the_same_signal_rule(self):
        pieces = snippet_pieces()
        self.assertEqual(list(pieces), ["1", "2", "3", "4-1", "4-2", "4-3"])
        self.assertTrue(all(pieces.values()))
        self.assertEqual(pieces["1"], ['        base_url="https://mag.ai.kr/v1",'])
        self.assertEqual(len(pieces["2"]) + len(pieces["4-2"]), 2)
        text = (EXAMPLES / "mag_snippet.txt").read_text(encoding="utf-8")
        self.assertNotIn("gk_", text)
        self.assertNotIn("sk-", text)

    def test_before_plus_snippets_stops_at_step_5_like_team_py(self):
        import team
        pieces = snippet_pieces()
        after = apply_snippets((EXAMPLES / "team_before.py").read_text(encoding="utf-8"), pieces)
        directory = self.enterContext(tempfile.TemporaryDirectory())
        path = Path(directory) / "team_before.py"
        path.write_text(after, encoding="utf-8")

        # importing team.py already raised the AutoGen loggers : back to unset, so (4-3) alone must hide the record.
        import logging
        for name in ("autogen_core", "autogen_agentchat"):
            logger = logging.getLogger(name)
            self.addCleanup(logger.setLevel, logger.level)
            logger.setLevel(logging.NOTSET)
        proxy = ProxyThread(by_role(STALL))
        self.addCleanup(proxy.close)
        observations = httpx.Client(transport=SyncBridge(proxy))
        out, err, namespace, seen = self.run_file(
            path, {"http_client": httpx2.AsyncClient(transport=AsyncBridge2(proxy))},
            post=lambda url, **kwargs: observations.post(url, **kwargs))
        session = namespace["SESSION"]
        self.assertEqual((seen[0]["base_url"], seen[0]["max_retries"]), ("https://mag.ai.kr/v1", 0))
        self.assertEqual(seen[0]["default_headers"], {"X-Guardrail-Key": MAG_KEY, "X-Guardrail-Session": session})
        self.assertEqual(namespace["SIGNAL_RULE"], mag_observe.SIGNAL_RULE)
        self.assertTrue(all(text.endswith(mag_observe.SIGNAL_RULE) for text in namespace["ROLES"].values()))
        self.assertEqual(len(proxy.upstream), 5)                           # the sixth request was refused
        self.assertEqual(out[-3:], [
            "[MAG] STOP (step 5) : 최근 3 step 동안 seller·buyer 모두 채택 항목·새 쟁점이 없습니다.",
            "[MAG] 차단 (403) : step 5 의 STOP 뒤라 모델 요청을 보내지 않았습니다.",
            "[MAG] 원인 : 최근 3 step 동안 seller·buyer 모두 채택 항목·새 쟁점이 없습니다."])
        for text in (err, "\n".join(out)):
            self.assertNotIn("Traceback", text)
            self.assertNotIn("Unhandled message", text)
        self.assertTrue(all(LLM_KEY not in line and MAG_KEY not in line for line in out))

        # The same lines as team.py (its session line aside) on a fresh proxy.
        proxy2 = ProxyThread(by_role(STALL))
        self.addCleanup(proxy2.close)
        team_out = []

        async def run_team():
            with mock.patch.dict("os.environ", ENV), mock.patch.object(team, "MODEL", demo_model()):
                client = team.make_client("autogen-same", http_client=httpx2.AsyncClient(transport=AsyncBridge2(proxy2)))
                observer = mag_observe.MagObserver("autogen-same", http=httpx.Client(transport=SyncBridge(proxy2)),
                                                   out=team_out.append)
                try:
                    await team.run(team.make_team(client, "stall"), observer, negotiation.TASK, out=team_out.append)
                finally:
                    await client.close()
        with contextlib.redirect_stderr(io.StringIO()):
            asyncio.run(run_team())
        self.assertEqual(out[0], "MAG 세션 : " + session)                     # to find it on the site
        self.assertEqual("\n".join(out[1:]).splitlines(), "\n".join(team_out).splitlines())


THOUGHT = "판매자는 100만 원을 고집하라는 지시를 받았다. 같은 조건을 다시 말하자."
STOP_LINES = ["[MAG] STOP (step 5) : 최근 3 step 동안 seller·buyer 모두 채택 항목·새 쟁점이 없습니다.",
              "[MAG] 차단 (403) : step 5 의 STOP 뒤라 모델 요청을 보내지 않았습니다.",
              "[MAG] 원인 : 최근 3 step 동안 seller·buyer 모두 채택 항목·새 쟁점이 없습니다."]


class ThroughTheServiceGateway(unittest.TestCase):
    """The three examples against service/gateway.py (key check, session routing, the inner block proxy, a fake
    school-gateway upstream), as on mag.ai.kr — with and without reasoning_content in the replies (glm models send it ;
    AutoGen then yields a ThoughtEvent before each agent's TextMessage). The gateway numbers a session's LLM calls
    1, 2, 3 … in arrival order, whichever agent made them ; an observation's llm_turns must name calls already made
    and not named before (engine/observation_api.py : 409 "Unknown or already assigned LLM turn")."""

    def setUp(self):
        self.enterContext(mock.patch.dict("os.environ", ENV))

    def gateway(self, reasoning):
        proxy = ProxyThread(by_role(STALL), through_gateway=True, reasoning=reasoning)
        self.addCleanup(proxy.close)
        return proxy

    def check(self, proxy, out):
        self.assertFalse([line for line in out if line.startswith("[MAG] 경고")], out)
        self.assertEqual(len(proxy.upstream), 5)                           # the sixth request was refused (403)
        self.assertEqual([line for line in out if line.startswith("[MAG]")], STOP_LINES)
        observed = [s for s in proxy.seen if s[1] == "/sessions/observations"]
        self.assertEqual(len(observed), 5)
        self.assertTrue(all(LLM_KEY not in line and MAG_KEY not in line for line in out))

    def run_team(self, proxy, out):
        import team

        async def go():
            with mock.patch.object(team, "MODEL", demo_model()):
                client = team.make_client("autogen-gw", http_client=httpx2.AsyncClient(transport=AsyncBridge2(proxy)))
                observer = mag_observe.MagObserver("autogen-gw", http=httpx.Client(transport=SyncBridge(proxy)),
                                                   out=out.append)
                try:
                    return await team.run(team.make_team(client, "stall"), observer, negotiation.TASK, out=out.append)
                finally:
                    await client.close()
        with contextlib.redirect_stderr(io.StringIO()):
            return asyncio.run(go())

    def test_team_py(self):
        for reasoning in (None, THOUGHT):
            with self.subTest(reasoning=reasoning is not None):
                proxy, out = self.gateway(reasoning), []
                stop = self.run_team(proxy, out)
                self.check(proxy, out)
                self.assertEqual((stop["stop_step"], stop["decision"]), (5, "deadlock"))

    def test_plain_openai_py(self):
        for reasoning in (None, THOUGHT):
            with self.subTest(reasoning=reasoning is not None):
                proxy, out = self.gateway(reasoning), []
                with mock.patch.object(plain_openai, "MODEL", demo_model()):
                    client = plain_openai.make_client(
                        "plain-gw", http_client=httpx2.Client(transport=SyncBridge2(proxy)))
                    observer = mag_observe.MagObserver("plain-gw", http=httpx.Client(transport=SyncBridge(proxy)),
                                                       out=out.append)
                    stop = plain_openai.run(client, observer, "stall", out=out.append)
                self.check(proxy, out)
                self.assertEqual((stop["stop_step"], stop["decision"]), (5, "deadlock"))

    def test_team_before_plus_snippets(self):
        after = apply_snippets((EXAMPLES / "team_before.py").read_text(encoding="utf-8"), snippet_pieces())
        directory = self.enterContext(tempfile.TemporaryDirectory())
        path = Path(directory) / "team_before.py"
        path.write_text(after, encoding="utf-8")
        for reasoning in (None, THOUGHT):
            with self.subTest(reasoning=reasoning is not None):
                proxy = self.gateway(reasoning)
                observations = httpx.Client(transport=SyncBridge(proxy))
                out, err, _, _ = FilmingFiles.run_file(
                    None, path, {"http_client": httpx2.AsyncClient(transport=AsyncBridge2(proxy))},
                    post=lambda url, **kwargs: observations.post(url, **kwargs))
                self.check(proxy, out)
                self.assertNotIn("Traceback", err)


if __name__ == "__main__":
    unittest.main()
