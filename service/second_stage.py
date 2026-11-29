"""C-19-13 (DM-118, DM-125) : the 2nd judgement for dialogue sessions — a small cross-encoder that may cancel a STOP.

The rule (deadlock-v0.3) and its STOP sentences (explain-v1) are not touched : this layer reads the rule's judgement of
each new step and adds its own record next to it (`second_stage`), the way tools/ce_replay.py replays it :

- only at a step whose rule decision is a STOP (deadlock · termination_failure),
- only in a dialogue session : no observation of the session so far carried an artifact (tests · files) — the
  gateway is not told the task type, and the coding tasks observe artifacts from their first step,
- for every role, its latest pair of consecutive utterances up to that step (previous, current) is scored by the
  student ; P(진전) >= 0.9 for any of them cancels the STOP (the rule's consecutive count goes on unchanged),
- at most 2 cancels per session ; once a STOP stands, the session's guardrail has fired and no later STOP is scored.

Modes (GUARDRAIL_SECOND_STAGE_MODE, else the configuration's default, `shadow`) : `off` = not loaded, not called ;
`shadow` = scored and recorded ("would have cancelled"), the STOP stays ; `on` = the STOP is cancelled (the record says
so, block mode does not refuse on it and it is not the session's first STOP).

The model lives outside the release and git (/opt/guardrail/models/<name>/, GUARDRAIL_MODEL_ROOT) ; the repository keeps
only its name and the sha256 of each file (service/second_stage.json). It is checked once at start : missing or
different = the 2nd judgement is off and the gateway runs on the rule alone (/healthz says why).

Utterances : per session and role only what the pair needs (the latest utterance, and the one before it until that
pair is scored) is held in this process's memory — never written to the DB, a log or a file, and dropped when the
session ends or the process restarts. The record keeps numbers only (probability, cancel, mode, model name, ms).
"""
import hashlib
import json
import logging
import math
import os
import re
import time
from pathlib import Path

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = ROOT / 'service' / 'second_stage.json'
MODE_ENV = 'GUARDRAIL_SECOND_STAGE_MODE'
MODEL_ROOT_ENV = 'GUARDRAIL_MODEL_ROOT'
DEFAULT_MODEL_ROOT = '/opt/guardrail/models'
MODES = ('off', 'shadow', 'on')
STOP_DECISIONS = ('deadlock', 'termination_failure')
FENCE = re.compile(r'```(?:json)?\s*(\{.*\})\s*```', re.S)


def narrative(text):
    """The utterance of one step : its final report's narrative (tools/extract_pairs.py, the training pairs' rule)."""
    if not isinstance(text, str):
        return None
    m = FENCE.search(text)
    try:
        value = json.loads(m.group(1) if m else text.strip())
    except ValueError:
        return None
    n = value.get('narrative') if isinstance(value, dict) else None
    return n.strip() if isinstance(n, str) and n.strip() else None


def step_text(observation, turns):
    """The final report text of an observed step : the assistant content of the step's last LLM turn."""
    llm_turns = observation.get('llm_turns') or []
    if not llm_turns:
        return None
    index = llm_turns[-1] - 1
    if not 0 <= index < len(turns):
        return None
    body = turns[index].get('response_body')
    choices = body.get('choices') if isinstance(body, dict) else None
    if not (isinstance(choices, list) and choices and isinstance(choices[0], dict)):
        return None
    message = choices[0].get('message')
    return message.get('content') if isinstance(message, dict) else None


def has_artifact(observation):
    return observation.get('artifact') not in (None, {}, [])


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


# XLM-R ids from SentencePiece ids (transformers' XLMRobertaTokenizer) : <s> 0, <pad> 1, </s> 2, <unk> 3, the piece ids
# shifted by one (SentencePiece's own <unk>, id 0, is 3), <mask> 250001. Literal special tokens in the text are split
# out first, as tokenizer.json does (its added tokens are not normalized).
SPECIAL_IDS = {'<s>': 0, '<pad>': 1, '</s>': 2, '<unk>': 3, '<mask>': 250001}
SPECIAL_SPLIT = re.compile('(' + '|'.join(re.escape(t) for t in SPECIAL_IDS) + ')')
PAIR_ADDED = 4   # <s> A </s> </s> B </s>


def longest_first(n1, n2, max_len):
    """The kept lengths of a pair under tokenizers' LongestFirst truncation (tokenizers/src/utils/truncation.rs),
    max_len counted without the added tokens : the longer side is cut first ; when both are too long, half each."""
    if n1 + n2 <= max_len:
        return n1, n2
    swap = n1 > n2
    a, b = (n2, n1) if swap else (n1, n2)
    b = a if a > max_len else max(a, max_len - a)
    if a + b > max_len:
        a = max_len // 2
        b = a + max_len % 2
    return (b, a) if swap else (a, b)


class SentencePieceTokenizer:
    """XLM-R pair encoding from sentencepiece.bpe.model (C-19-13, DM-126) : the same ids, attention mask and type ids
    as the run's tokenizer.json with tokenizers (checked on the 1055 training pairs, reports/c19-13/tokenizer-
    sentencepiece.json) in about a fifth of its memory (the 250002-piece tokenizer.json stays resident at ~280 MB)."""

    def __init__(self, model_path, max_len=224, processor=None):
        if processor is None:
            import sentencepiece
            processor = sentencepiece.SentencePieceProcessor(model_file=str(model_path))
        self.sp = processor
        self.max_len = max_len

    def ids(self, text):
        out = []
        for part in SPECIAL_SPLIT.split(text):
            if part in SPECIAL_IDS:
                out.append(SPECIAL_IDS[part])
            elif part:
                out.extend(i + 1 if i else 3 for i in self.sp.encode(part))
        return out

    def encode(self, first, second):
        """(input_ids, attention_mask, token_type_ids) of <s> first </s></s> second </s>, at most max_len tokens."""
        a, b = self.ids(first), self.ids(second)
        n1, n2 = longest_first(len(a), len(b), self.max_len - PAIR_ADDED)
        ids = [0] + a[:n1] + [2, 2] + b[:n2] + [2]
        return ids, [1] * len(ids), [0] * len(ids)


class OnnxScorer:
    """P(진전) of (current, previous) with ONNX Runtime and SentencePiece (no transformers, no tokenizers) : 2 threads,
    batch 1, truncated to max_len tokens (longest first), as in training (tools/ce_train.py encode)."""

    def __init__(self, model_path, tokenizer_path, max_len=224, threads=2):
        import numpy as np
        import onnxruntime as ort
        self.np = np
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = threads
        opts.inter_op_num_threads = 1
        self.session = ort.InferenceSession(str(model_path), opts, providers=['CPUExecutionProvider'])
        self.inputs = {i.name for i in self.session.get_inputs()}
        self.tok = SentencePieceTokenizer(tokenizer_path, max_len)

    def __call__(self, current, previous):
        np = self.np
        ids, mask, types = self.tok.encode(current, previous)
        feed = {'input_ids': np.array([ids], dtype=np.int64),
                'attention_mask': np.array([mask], dtype=np.int64),
                'token_type_ids': np.array([types], dtype=np.int64)}
        logits = self.session.run(None, {k: v for k, v in feed.items() if k in self.inputs})[0][0]
        z = float(logits[0]) if len(logits) == 1 else float(logits[1] - logits[0])
        return 1 / (1 + math.exp(-z))


def load_config(path=CONFIG_PATH):
    return json.loads(Path(path).read_text(encoding='utf-8'))


class SecondStage:
    """One per gateway process : the configured model (checked and loaded once) and the per-session state."""

    def __init__(self, config=None, mode=None, model_root=None, scorer=None, clock=time.perf_counter):
        self.config = config if config is not None else load_config()
        self.name = self.config['name']
        self.threshold = float(self.config.get('threshold', 0.9))
        self.max_cancels = int(self.config.get('max_cancels', 2))
        # 'all' : every role's latest pair (tools/ce_replay.py) ; 'stop_role' : only the STOP step's own role.
        self.pair_roles = self.config.get('pair_roles', 'all')
        self.clock = clock
        requested = mode if mode is not None else os.environ.get(MODE_ENV) or self.config.get('default_mode', 'shadow')
        self.sessions = {}
        self.scorer, self.reason = None, None
        if requested not in MODES:
            self.mode, self.reason = 'off', 'unknown_mode'
            logger.warning('2nd judgement off : unknown mode %r', requested)
            return
        self.mode = requested
        if self.mode == 'off':
            self.reason = 'mode_off'
            return
        if scorer is not None:   # tests : a stand-in scorer, no files
            self.scorer = scorer
            return
        folder = Path(model_root or os.environ.get(MODEL_ROOT_ENV) or DEFAULT_MODEL_ROOT) / self.name
        self.reason = self._check(folder)
        if self.reason is None:
            try:
                self.scorer = OnnxScorer(folder / self.config['model_file'], folder / self.config['tokenizer_file'],
                                         int(self.config.get('max_len', 224)), int(self.config.get('threads', 2)))
            except Exception as exc:   # no path or value in the log line
                self.reason = 'load_failed'
                logger.warning('2nd judgement off : model did not load (%s)', type(exc).__name__)
        if self.scorer is None:
            logger.warning('2nd judgement off (%s) : the gateway judges with the rule alone', self.reason)

    def _check(self, folder):
        files = self.config.get('files') or {}
        if not files or self.config.get('model_file') not in files or self.config.get('tokenizer_file') not in files:
            return 'config_incomplete'
        for name, digest in files.items():
            path = folder / name
            if not path.is_file():
                return 'model_missing'
            if sha256_file(path) != digest:
                return 'sha256_mismatch'
        return None

    @property
    def active(self):
        return self.scorer is not None and self.mode in ('shadow', 'on')

    def status(self):
        """For /healthz : no path, address or text."""
        return {'mode': self.mode if self.active else 'off', 'configured_mode': self.mode, 'model': self.name,
                'state': 'ready' if self.active else 'disabled', 'reason': None if self.active else self.reason,
                'threshold': self.threshold, 'max_cancels': self.max_cancels, 'sessions_held': len(self.sessions)}

    # --- per session ---

    def end(self, key):
        self.sessions.pop(key, None)

    def observe(self, key, observation, turns):
        """Judge one new observation (the rule's record, criteria already set). Returns the `second_stage` record to
        add to it, or None when there is nothing to record (off, not a STOP step, or no model)."""
        if not self.active:
            return None
        state = self.sessions.setdefault(key, {'roles': {}, 'artifact': False, 'cancels': 0, 'stood': False})
        state['artifact'] = state['artifact'] or has_artifact(observation)
        role = observation.get('agent_id')
        text = narrative(step_text(observation, turns))
        if text is not None and role is not None:
            held = state['roles'].get(role)
            # The previous utterance is kept only until this role's newest pair is scored.
            state['roles'][role] = {'prev': held['cur'] if held else None, 'cur': text,
                                    'step': observation.get('step_id'), 'prob': None}
        criteria = observation.get('criteria') or {}
        if criteria.get('decision') not in STOP_DECISIONS:
            return None
        base = {'version': 'second-stage-v1', 'mode': self.mode, 'model': self.name, 'threshold': self.threshold}
        if state['artifact']:
            return {**base, 'called': False, 'reason': 'not_dialogue', 'cancelled': False, 'would_cancel': False}
        if state['stood']:
            return {**base, 'called': False, 'reason': 'stop_already_stood', 'cancelled': False, 'would_cancel': False}
        if state['cancels'] >= self.max_cancels:
            state['stood'] = True
            return {**base, 'called': False, 'reason': 'cancel_limit', 'cancelled': False, 'would_cancel': False,
                    'cancels_used': state['cancels']}
        started, scored, best = self.clock(), 0, None
        roles = state['roles'] if self.pair_roles == 'all' else (
            {role: state['roles'][role]} if role in state['roles'] else {})
        for held in roles.values():
            if held['prob'] is None and held['prev'] is None:
                continue   # this role has no pair yet (one utterance only)
            if held['prob'] is None:
                held['prob'] = self.scorer(held['cur'], held['prev'])
                scored += 1
                held['prev'] = None   # the pair is scored : its earlier utterance is no longer needed
            best = held['prob'] if best is None else max(best, held['prob'])
        ms = round((self.clock() - started) * 1000, 2)
        hit = best is not None and best >= self.threshold
        if hit:
            state['cancels'] += 1
        else:
            state['stood'] = True
        return {**base, 'called': True, 'reason': None if best is not None else 'no_pair',
                'probability': None if best is None else round(best, 4), 'pairs_scored': scored,
                'would_cancel': hit, 'cancelled': hit and self.mode == 'on', 'cancels_used': state['cancels'],
                'ms': ms}


def cancelled(observation):
    """Whether the 2nd judgement cancelled this step's STOP (mode on)."""
    return bool((observation.get('second_stage') or {}).get('cancelled'))


def basis_line(record):
    """The one-line note for the monitor / replay basis column, or None."""
    if not isinstance(record, dict) or not record.get('called'):
        return None
    p = record.get('probability')
    if p is None:
        return '2 차 판정 : 비교할 발화 쌍이 없어 STOP 유지'
    if record.get('cancelled'):
        return f'2 차 판정 : 진전 확률 {p:.2f} → STOP 취소 (세션 {record.get("cancels_used")}회째)'
    if record.get('would_cancel'):
        return f'2 차 판정 : 진전 확률 {p:.2f} → 그림자 모드라 STOP 유지, 켜져 있었다면 취소'
    return f'2 차 판정 : 진전 확률 {p:.2f} → 기준 {record.get("threshold", 0.9)} 미만이라 STOP 유지'


def main(argv=None):
    """On the server (PM command sheet) :
      python -B -m service.second_stage status        the model check as the gateway does it (no model load if off)
      python -B -m service.second_stage bench [--runs N]
                                                      load once, score a 224-token pair N times (2 threads, batch 1) :
                                                      p50 · p99 ms and the process's resident memory before / after
    """
    import argparse
    import statistics
    ap = argparse.ArgumentParser(description='C-19-13 2nd judgement : status · bench')
    ap.add_argument('command', choices=['status', 'bench'])
    ap.add_argument('--runs', type=int, default=200)
    a = ap.parse_args(argv)

    def rss_mb():
        try:
            return round(int(Path('/proc/self/status').read_text().split('VmRSS:')[1].split()[0]) / 1024, 1)
        except (OSError, IndexError, ValueError):
            return None
    before = rss_mb()
    stage = SecondStage(mode='shadow' if a.command == 'bench' else None)
    out = {'status': stage.status(), 'rss_mb_before_load': before, 'rss_mb_after_load': rss_mb()}
    if a.command == 'bench' and stage.active:
        text = '진전 ' * 150
        times = []
        for k in range(a.runs + 10):
            t = time.perf_counter()
            stage.scorer(text, text)
            if k >= 10:
                times.append((time.perf_counter() - t) * 1000)
        times.sort()
        out['score_ms'] = {'runs': a.runs, 'p50': round(statistics.median(times), 2),
                           'p99': round(times[min(len(times) - 1, int(0.99 * len(times)))], 2),
                           'tokens': len(stage.scorer.tok.encode(text, text)[0]), 'threads': 2, 'batch': 1}
        out['rss_mb_after_runs'] = rss_mb()
    print(json.dumps(out, ensure_ascii=False, indent=1))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
