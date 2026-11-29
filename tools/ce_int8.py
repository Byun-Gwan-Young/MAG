"""C-19-12 part 2 : ONNX export -> dynamic INT8 quantization -> fp32 vs INT8 on the same test pairs.

  .../bge-ft/.venv/bin/python -B tools/ce_int8.py --model <runs/student-v2/model> [--out <folder>]

Writes <out>/model-fp32.onnx, <out>/model-int8.onnx (+ the tokenizer) and <out>/result-int8.json : accuracy of each on
'test' and 'test-nc' (overall, dialogue, by domain), how many pairs change their 0.5 decision, file sizes, and CPU
latency with ONNX Runtime at 2 intra-op threads, batch 1, input padded to --max_len (224) tokens : p50 and p99 over
--runs runs after warm-up (the server is 2 x86 vCPUs; a Mac number is a stand-in, DM-102 ④ / DM-113 ④).
Needs torch, transformers, onnx and onnxruntime in the same venv. Reads the test splits only to score them.

  .../bge-ft/.venv/bin/python -B tools/ce_int8.py --variants all matmul matmul-pc [--calibration T] [--out <folder>]

Variants of the dynamic INT8 copy, made from the existing <out>/model-fp32.onnx (no new export), all measured in the
same process with the fp32 file : 'all' = quantize_dynamic defaults (the first run : word embedding Gather included),
'matmul' = only the MatMul nodes that carry a weight (Q · K · V · attention output · FFN, 36 in 6 layers), per-tensor;
'matmul-pc' = the same, per-channel; '-ol' (matmul-ol, matmul-pc-ol) also keeps fp32 the MatMuls whose input activation
has outliers (max |x| > 10 x p99.9 over the first 64 TRAIN pairs); 'matmul-pc-ol-emb' = matmul-pc-ol with the word
embedding Gather quantized too (the size lever : the 250002 x 384 table is most of the file). In 'matmul*' the word / position embeddings (Gather) and the classification head
(dense + out_proj : Gemm, rewritten by the quantizer as fp32 MatMul + Add) stay fp32. Writes <out>/model-int8-<variant>.onnx and <out>/result-int8-variants.json : the
same numbers as above per variant, plus decision changes at P >= 0.9 after temperature T (--calibration) if given.
"""
import argparse
import json
import statistics
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools.ce_common import WORK, load_jsonl  # noqa: E402
from tools.ce_train import Scorer, evaluate, rel  # noqa: E402


def export(model_dir, out_dir, max_len=224):
    """fp32 ONNX (dynamic batch / sequence axes) and its dynamic INT8 copy; returns both paths."""
    import torch
    from onnxruntime.quantization import QuantType, quantize_dynamic
    from transformers import AutoModelForSequenceClassification, AutoTokenizer
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    tok = AutoTokenizer.from_pretrained(str(model_dir))
    model = AutoModelForSequenceClassification.from_pretrained(str(model_dir), dtype=torch.float32).eval()
    model.config.return_dict = False
    tok.save_pretrained(out_dir)
    enc = tok(['a'], ['b'], truncation=True, max_length=max_len, padding='max_length', return_tensors='pt')
    names = [n for n in ('input_ids', 'attention_mask', 'token_type_ids') if n in enc]
    fp32, int8 = out_dir / 'model-fp32.onnx', out_dir / 'model-int8.onnx'
    axes = {n: {0: 'batch', 1: 'sequence'} for n in names} | {'logits': {0: 'batch'}}
    torch.onnx.export(model, tuple(enc[n] for n in names), str(fp32), input_names=names, output_names=['logits'],
                      dynamic_axes=axes, opset_version=17, dynamo=False)
    quantize_dynamic(str(fp32), str(int8), weight_type=QuantType.QInt8)
    return fp32, int8


def latency(path, tok_dir, max_len=224, runs=200, warm=10, threads=2):
    import numpy as np
    import onnxruntime as ort
    from transformers import AutoTokenizer
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = threads
    opts.inter_op_num_threads = 1
    sess = ort.InferenceSession(str(path), opts, providers=['CPUExecutionProvider'])
    tok = AutoTokenizer.from_pretrained(str(tok_dir))
    names = {i.name for i in sess.get_inputs()}
    text = '진전 ' * max_len
    enc = tok([text], [text], truncation='longest_first', max_length=max_len, padding='max_length', return_tensors='np')
    feed = {k: v.astype(np.int64) for k, v in enc.items() if k in names}
    t = []
    for k in range(runs + warm):
        s = time.perf_counter(); sess.run(None, feed); e = (time.perf_counter() - s) * 1000
        if k >= warm:
            t.append(e)
    t.sort()
    return {'tokens': int(feed['input_ids'].shape[1]), 'threads': threads, 'runs': runs,
            'p50': round(statistics.median(t), 2), 'p99': round(t[min(len(t) - 1, int(0.99 * len(t)))], 2)}


def measure(model_dir, data, out_dir, max_len=224, runs=200):
    rows = load_jsonl(data)
    train = [r for r in rows if r['split'] == 'train']
    scored = [r for r in rows if r['split'] in ('test', 'test-nc')]
    fp32, int8 = export(model_dir, out_dir, max_len)
    res = {'model': rel(model_dir), 'max_len': max_len, 'data': Path(data).name}
    probs = {}
    for name, path in (('fp32', fp32), ('int8', int8)):
        probs[name] = Scorer(onnx=path, tokenizer=out_dir, max_len=max_len).probs(scored)
        ev = evaluate(train, scored, probs[name])
        res[name] = {'size_mb': round(path.stat().st_size / 2 ** 20, 1), 'accuracy': ev['accuracy'],
                     'dialogue': ev['dialogue'], 'by_split': ev['by_split'], 'by_domain': ev['by_domain'],
                     'latency_ms_cpu': latency(path, out_dir, max_len, runs)}
    res['decision_changes'] = sum((a >= 0.5) != (b >= 0.5) for a, b in zip(probs['fp32'], probs['int8']))
    res['max_prob_difference'] = round(max((abs(a - b) for a, b in zip(probs['fp32'], probs['int8'])), default=0), 4)
    res['accuracy_difference'] = (None if res['fp32']['accuracy'] is None else
                                  round(res['int8']['accuracy'] - res['fp32']['accuracy'], 4))
    (Path(out_dir) / 'result-int8.json').write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding='utf-8')
    return res


def weight_matmuls(path):
    """Names of the MatMul nodes whose second input is an initializer (a weight), in graph order."""
    import onnx
    m = onnx.load(str(path), load_external_data=False)
    inits = {i.name for i in m.graph.initializer}
    return [n.name for n in m.graph.node if n.op_type == 'MatMul' and len(n.input) > 1 and n.input[1] in inits]


OUTLIER_RATIO = 10.0


def word_embedding_gathers(path):
    """The Gather node(s) that read the word embedding table (initializer named *word_embeddings*)."""
    import onnx
    m = onnx.load(str(path), load_external_data=False)
    inits = {i.name for i in m.graph.initializer}
    return [n.name for n in m.graph.node if n.op_type == 'Gather' and n.input[0] in inits
            and 'word_embeddings' in n.input[0]]


def outlier_matmuls(fp32, tok_dir, rows, max_len=224, ratio=OUTLIER_RATIO):
    """Weight MatMuls whose input activation has max |x| > ratio x its 99.9th percentile of |x| over `rows` (train
    pairs : the per-tensor uint8 step of such an input wipes out the ordinary values). {name: [max, p99.9]}."""
    import numpy as np
    import onnx
    import onnxruntime as ort
    from transformers import AutoTokenizer
    m = onnx.load(str(fp32))
    inits = {i.name for i in m.graph.initializer}
    mms = [n for n in m.graph.node if n.op_type == 'MatMul' and len(n.input) > 1 and n.input[1] in inits]
    ins = list(dict.fromkeys(n.input[0] for n in mms))
    for t in ins:
        m.graph.output.append(onnx.helper.make_tensor_value_info(t, onnx.TensorProto.FLOAT, None))
    sess = ort.InferenceSession(m.SerializeToString(), providers=['CPUExecutionProvider'])
    names = {i.name for i in sess.get_inputs()}
    tok = AutoTokenizer.from_pretrained(str(tok_dir))
    acc = {t: [] for t in ins}
    for i in range(0, len(rows), 8):
        b = rows[i:i + 8]
        enc = tok([r['cur'] for r in b], [r['prev'] for r in b], truncation='longest_first', max_length=max_len,
                  padding=True, return_tensors='np')
        mask = enc['attention_mask'].astype(bool)
        for t, o in zip(ins, sess.run(ins, {k: v.astype(np.int64) for k, v in enc.items() if k in names})):
            acc[t].append(np.abs(o[mask]).ravel() if o.ndim == 3 and o.shape[:2] == mask.shape else np.abs(o).ravel())
    stats = {t: (float(np.concatenate(v).max()), float(np.quantile(np.concatenate(v), 0.999))) for t, v in acc.items()}
    return {n.name: [round(stats[n.input[0]][0], 2), round(stats[n.input[0]][1], 2)] for n in mms
            if stats[n.input[0]][0] > ratio * stats[n.input[0]][1]}


def quantize_variant(fp32, out_path, variant, outliers=None):
    from onnxruntime.quantization import QuantType, quantize_dynamic
    if variant == 'all':
        quantize_dynamic(str(fp32), str(out_path), weight_type=QuantType.QInt8)
        return {'op_types': 'quantize_dynamic default', 'per_channel': False}
    emb = variant.endswith('-emb')
    base = variant[:-4] if emb else variant
    skip = outliers if base.endswith('-ol') else {}
    nodes = [n for n in weight_matmuls(fp32) if n not in skip]
    per_channel = base.startswith('matmul-pc')
    gathers = word_embedding_gathers(fp32) if emb else []
    quantize_dynamic(str(fp32), str(out_path), weight_type=QuantType.QInt8,
                     op_types_to_quantize=['MatMul'] + (['Gather'] if emb else []),
                     nodes_to_quantize=nodes + gathers, per_channel=per_channel)
    return {'op_types': ['MatMul'] + (['Gather'] if emb else []), 'quantized_nodes': len(nodes) + len(gathers),
            'per_channel': per_channel, **({'word_embedding_quantized': gathers} if emb else {}),
            **({'outlier_matmuls_kept_fp32': skip} if skip else {}),
            'kept_fp32': 'word / position embeddings (Gather), classifier dense + out_proj (Gemm, which the '
                         'quantizer rewrites as MatMul + Add, not quantized), activation x activation MatMul'}


def node_count(path):
    import onnx
    from collections import Counter
    m = onnx.load(str(path), load_external_data=False)
    c = Counter(n.op_type for n in m.graph.node)
    return {k: c[k] for k in ('MatMul', 'MatMulInteger', 'DynamicQuantizeLinear', 'DequantizeLinear', 'Gather', 'Gemm') if c[k]}


def variants(out_dir, data, names, calibration=None, max_len=224, runs=200, probe_pairs=64):
    import math
    out_dir = Path(out_dir)
    fp32 = out_dir / 'model-fp32.onnx'
    assert fp32.is_file(), f'{fp32} missing : run without --variants first (export)'
    rows = load_jsonl(data)
    train = [r for r in rows if r['split'] == 'train']
    scored = [r for r in rows if r['split'] in ('test', 'test-nc')]
    cal = (lambda p: 1 / (1 + math.exp(-math.log(min(max(p, 1e-6), 1 - 1e-6) / (1 - min(max(p, 1e-6), 1 - 1e-6)))
                                       / calibration))) if calibration else None
    res = {'model_fp32': rel(fp32), 'max_len': max_len, 'data': Path(data).name, 'calibration_temperature': calibration,
           'latency_note': 'ONNX Runtime CPU, intra-op 2 / inter-op 1 threads, batch 1, padded to max_len, '
                           'all files measured in this one process', 'rows': {}}
    outliers = None
    if any('-ol' in n for n in names):
        probe = [r for r in train][:probe_pairs]
        outliers = outlier_matmuls(fp32, out_dir, probe, max_len)
        res['outlier_probe'] = {'pairs': len(probe), 'split': 'train', 'rule': f'max |x| > {OUTLIER_RATIO} x p99.9',
                                'matmuls': outliers}
        print('outlier MatMuls', outliers, flush=True)
    probs = {}
    for name in ['fp32'] + list(names):
        path = fp32 if name == 'fp32' else out_dir / f'model-int8-{name}.onnx'
        row = {} if name == 'fp32' else {'quantization': quantize_variant(fp32, path, name, outliers)}
        probs[name] = Scorer(onnx=path, tokenizer=out_dir, max_len=max_len).probs(scored)
        ev = evaluate(train, scored, probs[name])
        row |= {'file': path.name, 'size_mb': round(path.stat().st_size / 2 ** 20, 1), 'nodes': node_count(path),
                'accuracy': ev['accuracy'], 'dialogue': ev['dialogue'], 'by_split': ev['by_split'],
                'latency_ms_cpu': latency(path, out_dir, max_len, runs)}
        if name != 'fp32':
            a, b = probs['fp32'], probs[name]
            row['decision_changes'] = sum((x >= 0.5) != (y >= 0.5) for x, y in zip(a, b))
            row['max_prob_difference'] = round(max(abs(x - y) for x, y in zip(a, b)), 4)
            row['accuracy_difference'] = round(row['accuracy'] - res['rows']['fp32']['accuracy'], 4)
            if cal:
                row['decision_changes_at_0.9_calibrated'] = sum((cal(x) >= 0.9) != (cal(y) >= 0.9) for x, y in zip(a, b))
        if cal:
            row['pairs_at_0.9_calibrated'] = sum(cal(x) >= 0.9 for x in probs[name])
        res['rows'][name] = row
        print(name, {k: row[k] for k in row if k in ('size_mb', 'accuracy', 'decision_changes', 'latency_ms_cpu')},
              flush=True)
    res['pairs'] = len(scored)
    (out_dir / 'result-int8-variants.json').write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding='utf-8')
    return res


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--model', type=Path, help='saved student folder (export + the first INT8 run)')
    ap.add_argument('--variants', nargs='+', choices=['all', 'matmul', 'matmul-pc', 'matmul-ol', 'matmul-pc-ol', 'matmul-pc-ol-emb'],
                    help='quantize the existing <out>/model-fp32.onnx these ways and compare (no export)')
    ap.add_argument('--calibration', type=float, help='temperature T : also count decision changes at P >= 0.9')
    ap.add_argument('--data', type=Path, default=WORK / 'bge-ft' / 'main-v2.jsonl')
    ap.add_argument('--out', type=Path, default=WORK / 'bge-ft' / 'runs' / 'student-v2-int8')
    ap.add_argument('--max_len', type=int, default=224)
    ap.add_argument('--runs', type=int, default=200)
    a = ap.parse_args(argv)
    if a.variants:
        variants(a.out, a.data, a.variants, a.calibration, a.max_len, a.runs)
        return 0
    if not a.model:
        ap.error('--model is needed without --variants')
    res = measure(a.model, a.data, a.out, a.max_len, a.runs)
    print(json.dumps({k: v for k, v in res.items() if k not in ('fp32', 'int8')} |
                     {n: {k: res[n][k] for k in ('size_mb', 'accuracy', 'latency_ms_cpu')} for n in ('fp32', 'int8')},
                     ensure_ascii=False, indent=1))
    return 0


if __name__ == '__main__':
    sys.exit(main())
