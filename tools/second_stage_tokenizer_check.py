"""C-19-13 (DM-126) : the 2nd judgement's tokenizer moves from tokenizer.json (tokenizers) to sentencepiece.bpe.model
(service.second_stage.SentencePieceTokenizer). This checks, on this PC, that nothing the model sees changes, and
measures the memory again :

  ids     every piece of tokenizer.json's vocabulary sits at the same id in SentencePiece (+1, XLM-R order) ; the 1055
          pairs of main-v2.jsonl give the same input_ids · attention_mask · token_type_ids, (current, previous) at
          224 tokens as the gateway scores them — and, to reach every branch of the truncation, at other lengths, in
          both orders and on hand-made edge texts (spaces, line breaks, literal special tokens, emoji, unknown pieces)
  memory  in a fresh process each : the resident memory each tokenizer adds, and the gateway process with the model
          (imports → SecondStage load → 200 scores of a 224-token pair, CPU 0-1)

Numbers and counts only : no utterance is written to the output.

  venv/bin/python -B tools/second_stage_tokenizer_check.py \\
      --run docs/handoff/model-track/bge-ft/runs/student-v2-l6-e10-int8 \\
      --pairs docs/handoff/model-track/bge-ft/main-v2.jsonl --output reports/c19-13/tokenizer-sentencepiece.json
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from service.second_stage import SentencePieceTokenizer, load_config  # noqa: E402

EDGE = ['a', ' leading', 'trailing ', 'two  spaces', 'tab\there', 'line\nbreak\n\nblank', '  ', 'x</s>y', '<s>',
        'a <mask> b', 'a<mask>b', '<unk> <pad>', '``quoted\'\'', '이모지 🙂 와 한자 漢字', 'ｆｕｌｌ ｗｉｄｔｈ ①', 'é é',
        '​zero width', 'ǂ⿰unknown', '1,234.5% 3-4', '진전 ' * 300, 'a ' * 500]


def rss_mb():
    return round(int(Path('/proc/self/status').read_text().split('VmRSS:')[1].split()[0]) / 1024, 1)


def check_ids(run, spm_path, pairs_path):
    from tokenizers import Tokenizer
    spm = SentencePieceTokenizer(spm_path)
    vocab = json.loads((run / 'tokenizer.json').read_text(encoding='utf-8'))['model']['vocab']
    sp = spm.sp
    vocab_diff = [i for i, (piece, _) in enumerate(vocab)
                  if 4 <= i < len(vocab) - 1 and sp.id_to_piece(i - 1) != piece]
    out = {'vocab': {'tokenizer_json': len(vocab), 'sentencepiece_plus_specials': sp.get_piece_size() + 2,
                     'pieces_at_other_ids': len(vocab_diff)}}

    def compare(cases, max_len):
        tok = Tokenizer.from_file(str(run / 'tokenizer.json'))
        tok.no_padding()
        tok.enable_truncation(max_len, strategy='longest_first')
        spm.max_len = max_len
        diff, truncated = 0, 0
        for first, second in cases:
            enc = tok.encode(first, second)
            mine = spm.encode(first, second)
            if (enc.ids, enc.attention_mask, enc.type_ids) != mine:
                diff += 1
            truncated += len(spm.ids(first)) + len(spm.ids(second)) + 4 > max_len
        return {'pairs': len(cases), 'truncated': truncated, 'different': diff}

    rows = [json.loads(line) for line in pairs_path.read_text(encoding='utf-8').splitlines() if line.strip()]
    pairs = [(r['cur'], r['prev']) for r in rows]
    out['main_v2'] = {'gateway_224': compare(pairs, 224)}
    for n in (16, 64, 128, 512):
        out['main_v2'][f'at_{n}'] = compare(pairs, n)
    out['main_v2']['reversed_224'] = compare([(b, a) for a, b in pairs], 224)
    edge = [(a, b) for a in EDGE for b in EDGE]
    out['edge_texts'] = {f'at_{n}': compare(edge, n) for n in (8, 224)}
    out['identical'] = (not vocab_diff and all(v['different'] == 0 for part in ('main_v2', 'edge_texts')
                                               for v in out[part].values()))
    return out


MEMORY_CHILD = r'''
import json, os, sys, time
from pathlib import Path
sys.path.insert(0, sys.argv[1])
def rss():
    return round(int(Path('/proc/self/status').read_text().split('VmRSS:')[1].split()[0]) / 1024, 1)
what = sys.argv[2]
out = {'python': rss()}
if what == 'tokenizers':
    from tokenizers import Tokenizer
    out['after_import'] = rss()
    t = Tokenizer.from_file(sys.argv[3]); t.encode('진전 확인', '진전')
    out['after_load'] = rss()
elif what == 'sentencepiece':
    from service.second_stage import SentencePieceTokenizer
    out['after_import'] = rss()
    t = SentencePieceTokenizer(sys.argv[3]); t.encode('진전 확인', '진전')
    out['after_load'] = rss()
else:
    import service.gateway  # noqa: F401
    from service.second_stage import SecondStage
    out['after_gateway_imports'] = rss()
    stage = SecondStage(mode='shadow', model_root=sys.argv[3])
    assert stage.active, stage.reason
    out['after_model_and_tokenizer_load'] = rss()
    text = '진전 ' * 150
    times = []
    for k in range(210):
        t0 = time.perf_counter(); stage.scorer(text, text)
        if k >= 10:
            times.append((time.perf_counter() - t0) * 1000)
    out['after_200_scores'] = rss()
    times.sort()
    out['score_ms'] = {'p50': round(times[99], 2), 'p99': round(times[197], 2),
                       'tokens': len(stage.scorer.tok.encode(text, text)[0])}
print(json.dumps(out))
'''


def child(what, arg):
    cmd = [sys.executable, '-B', '-c', MEMORY_CHILD, str(ROOT), what, str(arg)]
    if what == 'gateway':
        cmd = ['taskset', '-c', '0-1'] + cmd
    env = {k: v for k, v in os.environ.items() if not k.startswith('GUARDRAIL_')}
    return json.loads(subprocess.run(cmd, check=True, capture_output=True, text=True, env=env).stdout)


def check_memory(run, spm_path):
    config = load_config()
    out = {'tokenizers_tokenizer_json': child('tokenizers', run / 'tokenizer.json'),
           'sentencepiece_model': child('sentencepiece', spm_path)}
    for v in out.values():
        v['added_mb'] = round(v['after_load'] - v['after_import'], 1)
    with tempfile.TemporaryDirectory() as tmp:   # the gateway's model folder : the configured files, by link
        folder = Path(tmp) / config['name']
        folder.mkdir()
        for name in config['files']:
            (folder / name).symlink_to((run / name).resolve())
        gw = child('gateway', tmp)
    gw['added_mb'] = round(gw['after_200_scores'] - gw['after_gateway_imports'], 1)
    out['gateway_process'] = gw
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--run', type=Path, required=True, help='the run folder : tokenizer.json, sentencepiece.bpe.model, '
                                                            'the ONNX file of service/second_stage.json')
    ap.add_argument('--pairs', type=Path, required=True)
    ap.add_argument('--output', type=Path)
    a = ap.parse_args(argv)
    spm_path = a.run / 'sentencepiece.bpe.model'
    out = {'version': 'c19-13-tokenizer-check-v1', 'ids': check_ids(a.run, spm_path, a.pairs),
           'memory_mb': check_memory(a.run, spm_path)}
    text = json.dumps(out, ensure_ascii=False, indent=1)
    if a.output:
        a.output.write_text(text + '\n', encoding='utf-8')
    print(text)
    return 0 if out['ids']['identical'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
