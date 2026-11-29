"""C-19-12 : temperature scaling of the student's P(진전), fitted on its 5-fold VALID out-of-fold probabilities only.

  fit    --student <student-valid-probs.json> [--teacher <teacher-oof.json>] [--data main-v2.jsonl] --out FILE
         one temperature T for the student (p' = sigmoid(logit(p) / T), NLL minimised over the student's valid
         out-of-fold pairs). Reports, before and after, on all valid pairs and on dialogue pairs (CS · MR · LR) :
         ECE (10 equal-width bins of P(진전), |mean P - share 진전| weighted by bin size), NLL, Brier, and the
         precision of the pairs with P >= 0.9 (share that are 진전 by the human label; the 2nd judgement cancels a
         STOP on such a pair). The teacher's out-of-fold probabilities on the same pairs are reported the same way
         (raw, and with its own T for reference). A 5-fold check fits T on four folds and scores the fifth.
         The test splits and the replay sessions are never read.
  apply  --scores <scores.json> --temperature T --out FILE
         the same file with every probability replaced by sigmoid(logit(p) / T) (a replay scores file).

Runs in any venv (no model library). Prints and writes numbers only, never utterances.
"""
import argparse
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools.ce_common import WORK, is_dialogue, load_jsonl  # noqa: E402

EPS = 1e-6
BINS = 10
HIGH = 0.9


def logit(p):
    p = min(max(p, EPS), 1 - EPS)
    return math.log(p / (1 - p))


def scaled(p, t):
    return 1 / (1 + math.exp(-logit(p) / t))


def nll(ps, ys):
    return sum(-(y * math.log(min(max(p, EPS), 1 - EPS)) + (1 - y) * math.log(1 - min(max(p, EPS), 1 - EPS)))
               for p, y in zip(ps, ys)) / len(ps)


def fit_temperature(ps, ys, lo=0.05, hi=20.0):
    """T minimising the NLL of sigmoid(logit(p) / T) : golden-section search on log T (NLL is unimodal in 1/T)."""
    f = lambda lt: nll([scaled(p, math.exp(lt)) for p in ps], ys)  # noqa: E731
    a, b = math.log(lo), math.log(hi)
    g = (math.sqrt(5) - 1) / 2
    c, d = b - g * (b - a), a + g * (b - a)
    fc, fd = f(c), f(d)
    for _ in range(80):
        if fc < fd:
            b, d, fd = d, c, fc
            c = b - g * (b - a); fc = f(c)
        else:
            a, c, fc = c, d, fd
            d = a + g * (b - a); fd = f(d)
    return round(math.exp((a + b) / 2), 4)


def ece(ps, ys, bins=BINS):
    total, err = len(ps), 0.0
    for k in range(bins):
        sel = [(p, y) for p, y in zip(ps, ys) if (k / bins <= p < (k + 1) / bins) or (k == bins - 1 and p == 1.0)]
        if sel:
            err += len(sel) / total * abs(sum(p for p, _ in sel) / len(sel) - sum(y for _, y in sel) / len(sel))
    return err


def report(ps, ys):
    high = [y for p, y in zip(ps, ys) if p >= HIGH]
    pred = [p >= 0.5 for p in ps]
    return {'pairs': len(ps), 'ece': round(ece(ps, ys), 4), 'nll': round(nll(ps, ys), 4),
            'brier': round(sum((p - y) ** 2 for p, y in zip(ps, ys)) / len(ps), 4),
            'accuracy_at_0.5': round(sum(q == bool(y) for q, y in zip(pred, ys)) / len(ps), 4),
            'high_pairs': len(high), 'high_share': round(len(high) / len(ps), 4),
            'high_precision': round(sum(high) / len(high), 4) if high else None,
            'high_wrong': len(high) - sum(high),
            'progress_share': round(sum(ys) / len(ys), 4)}


def block(rows, probs, t):
    out = {}
    for name, sel in (('all', rows), ('dialogue', [r for r in rows if is_dialogue(r['task'])])):
        ps = [probs[r['pair_id']] for r in sel]
        ys = [int(r['label']) for r in sel]
        out[name] = {'before': report(ps, ys), 'after': report([scaled(p, t) for p in ps], ys)}
    return out


def fit(student_file, data, teacher_file=None):
    rows = [r for r in load_jsonl(data) if r['split'] == 'train']  # valid = 5 folds inside train; no test row
    student = json.loads(Path(student_file).read_text(encoding='utf-8'))
    sp = student['probs']
    missing = [r['pair_id'] for r in rows if r['pair_id'] not in sp]
    assert not missing, f'{len(missing)} train pairs without a student valid probability'
    ys = [int(r['label']) for r in rows]
    t = fit_temperature([sp[r['pair_id']] for r in rows], ys)
    cv = []  # fit on four folds, score the fifth
    for k in sorted({r['fold_train'] for r in rows}):
        tr = [r for r in rows if r['fold_train'] != k]
        te = [r for r in rows if r['fold_train'] == k]
        tk = fit_temperature([sp[r['pair_id']] for r in tr], [int(r['label']) for r in tr])
        cv.append((k, tk, te))
    cv_ps = [scaled(sp[r['pair_id']], tk) for _, tk, te in cv for r in te]
    cv_rows = [r for _, _, te in cv for r in te]
    cv_res = {name: report([p for p, r in zip(cv_ps, cv_rows) if keep(r)], [int(r['label']) for r in cv_rows if keep(r)])
              for name, keep in (('all', lambda r: True), ('dialogue', lambda r: is_dialogue(r['task'])))}
    res = {'calibration_version': 'ce-calibrate-v1', 'method': 'temperature scaling, p\' = sigmoid(logit(p) / T), '
           'T by NLL on the student 5-fold valid out-of-fold probabilities (train split only)',
           'ece_bins': BINS, 'high_threshold': HIGH, 'data': Path(data).name,
           'student': {'probs_file': Path(student_file).name, 'settings': {k: student.get('settings', {}).get(k) for k in
                       ('alpha', 'temperature', 'soft', 'seed', 'epochs', 'lr', 'bs', 'accum', 'max_len')},
                       'temperature': t, **block(rows, sp, t),
                       'cross_fitted': {'fold_temperatures': {str(k): tk for k, tk, _ in cv}, **cv_res}}}
    if teacher_file:
        teacher = json.loads(Path(teacher_file).read_text(encoding='utf-8'))
        tp = teacher['probs']
        trows = [r for r in rows if r['pair_id'] in tp]
        tt = fit_temperature([tp[r['pair_id']] for r in trows], [int(r['label']) for r in trows])
        res['teacher'] = {'probs_file': Path(teacher_file).name, 'train_domain': teacher.get('train_domain'),
                          'pairs_with_probability': len(trows),
                          'raw': {name: v['before'] for name, v in block(trows, tp, 1.0).items()},
                          'own_temperature_reference': {'temperature': tt,
                                                        **{name: v['after'] for name, v in block(trows, tp, tt).items()}}}
    return res


def apply(scores_file, t, out):
    data = json.loads(Path(scores_file).read_text(encoding='utf-8'))
    data['probs'] = {k: round(scaled(p, t), 6) for k, p in data['probs'].items()}
    data['calibration'] = {'temperature': t, 'source_scores': Path(scores_file).name}
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    Path(out).write_text(json.dumps(data, indent=0), encoding='utf-8')
    return len(data['probs'])


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd', required=True)
    f = sub.add_parser('fit')
    f.add_argument('--student', type=Path, required=True)
    f.add_argument('--teacher', type=Path)
    f.add_argument('--data', type=Path, default=WORK / 'bge-ft' / 'main-v2.jsonl')
    f.add_argument('--out', type=Path, required=True)
    p = sub.add_parser('apply')
    p.add_argument('--scores', type=Path, required=True)
    p.add_argument('--temperature', type=float, required=True)
    p.add_argument('--out', type=Path, required=True)
    a = ap.parse_args(argv)
    if a.cmd == 'fit':
        res = fit(a.student, a.data, a.teacher)
        a.out.parent.mkdir(parents=True, exist_ok=True)
        a.out.write_text(json.dumps(res, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        print(json.dumps(res, ensure_ascii=False, indent=1))
    else:
        print(json.dumps({'probs': apply(a.scores, a.temperature, a.out), 'out': str(a.out)}))
    return 0


if __name__ == '__main__':
    sys.exit(main())
