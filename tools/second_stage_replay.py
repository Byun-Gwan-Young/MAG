"""C-19-13 part 4 : does the gateway's 2nd-judgement path give the replay's result on the same sessions?

  venv/bin/python -B tools/second_stage_replay.py --model-root <folder holding <name>/> \
      [--input docs/handoff/model-track/replay/replay-input.json] [--scores <replay scores of the same model>] \
      [--out reports/c19-13/replay-check.json]

For each replay session (demo 67 + nc 39) the recorded session.json (runs/demo/<id>/) is fed step by step, in order, to
service.second_stage.SecondStage — the gateway's own code, with the real ONNX model and its SentencePiece tokenizer (DM-126) — as the
gateway would see it (each observation with its rule criteria and the LLM turns so far). Reported : cancels and
sessions with a cancel (to compare with tools/ce_replay.py's line for the same model), whether each step's utterance
taken from the LLM turn equals the training pairs' utterance (steps.json, tools/extract_pairs.py), whether the
dialogue test (no artifact observed) agrees with the replay's task list, and how far the probabilities are from the
replay scores file (scored with transformers). Also the variant that scores only the STOP step's role. Numbers only.
"""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from service import second_stage  # noqa: E402
from tools.ce_common import WORK, is_dialogue, pair_id  # noqa: E402
from tools.extract_pairs import narrative as pairs_narrative  # noqa: E402


def run(replay_input, model_root, scores=None, runs=ROOT / 'runs' / 'demo'):
    data = json.loads(Path(replay_input).read_text(encoding='utf-8'))
    ref = json.loads(Path(scores).read_text(encoding='utf-8'))['probs'] if scores else {}
    full = second_stage.SecondStage(mode='on', model_root=model_root)
    assert full.active, f'model not ready : {full.reason}'
    role_only = second_stage.SecondStage(config={**full.config, 'pair_roles': 'stop_role'}, mode='on',
                                         scorer=full.scorer)
    out = {'sessions': 0, 'cancels': 0, 'sessions_with_cancel': 0, 'called': 0, 'ms': [],
           'role_only': {'cancels': 0, 'sessions_with_cancel': 0},
           'utterance_steps': 0, 'utterance_mismatch': 0, 'dialogue_test_disagree': [],
           'by_group': {}, 'probability_vs_replay_scores': None}
    diffs, flips = [], 0
    for s in data['sessions']:
        folder = runs / s['session_id']
        record = json.loads((folder / 'session.json').read_text(encoding='utf-8'))
        steps = {st['step_id']: st for st in json.loads((folder / 'steps.json').read_text(encoding='utf-8'))}
        turns, key = record['turns'], s['session_id']
        cancels = role_cancels = 0
        artifact = False
        for o in record['observations']:
            text = second_stage.narrative(second_stage.step_text(o, turns))
            expected = pairs_narrative((steps.get(o['step_id']) or {}).get('text'))
            out['utterance_steps'] += 1
            out['utterance_mismatch'] += text != expected
            artifact = artifact or second_stage.has_artifact(o)
            visible = turns[:max(o.get('llm_turns') or [0])]
            r = full.observe(key, o, visible)
            if r and r.get('called'):
                out['called'] += 1
                out['ms'].append(r['ms'])
                cancels += bool(r['would_cancel'])
            r2 = role_only.observe(key, o, visible)
            role_cancels += bool(r2 and r2.get('would_cancel'))
        # the dialogue test on the whole recorded session vs the replay's task rule
        if (not artifact) != is_dialogue(s['task']):
            out['dialogue_test_disagree'].append(s['session_id'])
        if ref and is_dialogue(s['task']):
            held = {}
            for o in record['observations']:
                t = second_stage.narrative(second_stage.step_text(o, turns))
                if t is None:
                    continue
                role = o.get('agent_id')
                if role in held:
                    pid = pair_id(s['session_id'], role, held[role][0], o['step_id'])
                    if pid in ref:
                        p = full.scorer(t, held[role][1])
                        diffs.append(abs(p - ref[pid]))
                        flips += (p >= 0.9) != (ref[pid] >= 0.9)
                held[role] = (o['step_id'], t)
        full.end(key)
        role_only.end(key)
        g = out['by_group'].setdefault(s['group'], {'sessions': 0, 'cancels': 0, 'sessions_with_cancel': 0})
        g['sessions'] += 1
        g['cancels'] += cancels
        g['sessions_with_cancel'] += bool(cancels)
        out['sessions'] += 1
        out['cancels'] += cancels
        out['sessions_with_cancel'] += bool(cancels)
        out['role_only']['cancels'] += role_cancels
        out['role_only']['sessions_with_cancel'] += bool(role_cancels)
    ms = sorted(out.pop('ms'))
    out['scoring_ms_per_call'] = ({'calls': len(ms), 'p50': ms[len(ms) // 2], 'p99': ms[min(len(ms) - 1, int(0.99 * len(ms)))],
                                   'note': 'all roles of one STOP step, this PC'} if ms else None)
    if diffs:
        out['probability_vs_replay_scores'] = {'pairs': len(diffs), 'max_abs_difference': round(max(diffs), 6),
                                               'threshold_flips_at_0.9': flips}
    out['model'] = full.name
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--model-root', type=Path, required=True)
    ap.add_argument('--input', type=Path, default=WORK / 'replay' / 'replay-input.json')
    ap.add_argument('--scores', type=Path)
    ap.add_argument('--out', type=Path)
    a = ap.parse_args(argv)
    res = run(a.input, a.model_root, a.scores)
    text = json.dumps(res, ensure_ascii=False, indent=1)
    if a.out:
        a.out.parent.mkdir(parents=True, exist_ok=True)
        a.out.write_text(text + '\n', encoding='utf-8')
    print(text)
    return 0


if __name__ == '__main__':
    sys.exit(main())
