#!/usr/bin/env bash
# C-19-12 on the new PC (WSL2 · RTX 5060 Ti) : reports/c19-12/pm-commands.md ⑤-5 ~ ⑤-11 in one run.
# ⑤-4 (teacher valid, all) must already be done : only its result file is checked.
# The two choices follow the command sheet and are written to runs/c19-12-pc-choices.json :
#   teacher : pooled.dialogue.model of result-valid-all vs result-valid-dialogue, higher wins, tie -> all
#   student : pooled.dialogue.model highest over alpha0 · a05-t2 · a08-t2 · a05-t4 · a05-t1,
#             tie -> smaller alpha (then the sheet's order), alpha0 best -> no distillation
# Stops at the first failing step. Every step logs its start and end time.
# Run from anywhere : nohup tools/run_c19_12_pc.sh > docs/handoff/model-track/bge-ft/runs/c19-12-pc.log 2>&1 &
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
PY="$HOME/mag-train/bin/python"
RUNS=docs/handoff/model-track/bge-ft/runs
TEACHER_DIR="$RUNS/teacher-v2"
STUDENT_DIR="$RUNS/student-v2"
OOF="$TEACHER_DIR/teacher-oof.json"
CHOICES="$RUNS/c19-12-pc-choices.json"
TEACHER_FLAGS=(--bf16 --bs 4 --accum 4)

ts() { date '+%Y-%m-%d %H:%M:%S'; }
log() { echo "[$(ts)] $*"; }
trap 'rc=$?; if [ $rc -ne 0 ]; then log "STOPPED : exit $rc"; fi' EXIT

step() {
  local name="$1"; shift
  local t0; t0=$(date +%s)
  log "START $name : $*"
  "$@"
  log "END   $name : $(( $(date +%s) - t0 )) s"
}

# value of pooled.dialogue.model in a result file
dialogue_model() {
  "$PY" -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["pooled"]["dialogue"]["model"])' "$1"
}

log "C-19-12 PC run : ⑤-5 ~ ⑤-11 · repo $(git rev-parse --short HEAD)$(git diff --quiet || echo ' (+ uncommitted changes)')"

# ⑤-4 : check only (same teacher flags as the rest)
[ -f "$TEACHER_DIR/result-valid-all.json" ] || { log "missing $TEACHER_DIR/result-valid-all.json : run ⑤-4 first"; exit 1; }
"$PY" -I -c '
import json, sys
s = json.load(open(sys.argv[1]))["settings"]
want = {"eval": "valid", "train_domain": "all", "bf16": True, "bs": 4, "accum": 4}
bad = {k: s.get(k) for k, v in want.items() if s.get(k) != v}
sys.exit(f"result-valid-all.json settings differ from ⑤-4 : {bad}" if bad else 0)
' "$TEACHER_DIR/result-valid-all.json"
log "⑤-4 found : $TEACHER_DIR/result-valid-all.json (dialogue model $(dialogue_model "$TEACHER_DIR/result-valid-all.json"))"

# ⑤-5
step "⑤-5 teacher valid dialogue" "$PY" -B tools/ce_train.py --eval valid --train-domain dialogue "${TEACHER_FLAGS[@]}" --tag dialogue

# teacher choice
TEACHER_DOMAIN=$("$PY" -I -c '
import json, sys
d = sys.argv[1]
s = {t: json.load(open(f"{d}/result-valid-{t}.json"))["pooled"]["dialogue"]["model"] for t in ("all", "dialogue")}
choice = "dialogue" if s["dialogue"] > s["all"] else "all"
out = {"teacher": {"rule": "pooled.dialogue.model higher, tie -> all", "compared": s, "chosen": choice}}
json.dump(out, open(sys.argv[2], "w"), indent=1)
print(choice)
' "$TEACHER_DIR" "$CHOICES")
log "teacher choice : $TEACHER_DOMAIN (written to $CHOICES)"
DOMAIN_FLAGS=()
[ "$TEACHER_DOMAIN" = dialogue ] && DOMAIN_FLAGS=(--train-domain dialogue)

# ⑤-6 · ⑤-7
step "⑤-6 teacher test" "$PY" -B tools/ce_train.py --eval test "${DOMAIN_FLAGS[@]}" "${TEACHER_FLAGS[@]}"
step "⑤-7 teacher oof"  "$PY" -B tools/ce_train.py --eval oof  "${DOMAIN_FLAGS[@]}" "${TEACHER_FLAGS[@]}"
[ -f "$OOF" ] || { log "missing $OOF after ⑤-7"; exit 1; }

# ⑤-8 · ⑤-9
step "⑤-8 student valid alpha0" "$PY" -B tools/ce_distill.py --eval valid --alpha 0 --no_checkpointing --tag alpha0
for cfg in "0.5 2 a05-t2" "0.8 2 a08-t2" "0.5 4 a05-t4" "0.5 1 a05-t1"; do
  read -r A T TAG <<< "$cfg"
  step "⑤-9 student valid $TAG" "$PY" -B tools/ce_distill.py --eval valid --teacher "$OOF" --alpha "$A" --temperature "$T" --no_checkpointing --tag "$TAG"
done

# student choice
read -r S_ALPHA S_TEMP S_TAG < <("$PY" -I -c '
import json, sys
d, path = sys.argv[1], sys.argv[2]
cands = [("alpha0", 0.0, None), ("a05-t2", 0.5, 2.0), ("a08-t2", 0.8, 2.0), ("a05-t4", 0.5, 4.0), ("a05-t1", 0.5, 1.0)]
rows = [(tag, a, t, json.load(open(f"{d}/result-valid-{tag}.json"))["pooled"]["dialogue"]["model"]) for tag, a, t in cands]
best = max(r[3] for r in rows)
tag, a, t, _ = min((r for r in rows if r[3] == best), key=lambda r: r[1])  # min is stable : sheet order breaks ties
out = json.load(open(path))
out["student"] = {"rule": "pooled.dialogue.model highest, tie -> smaller alpha (then sheet order), alpha0 -> no distillation",
                  "compared": {r[0]: r[3] for r in rows}, "chosen": tag, "alpha": a, "temperature": t}
json.dump(out, open(path, "w"), indent=1)
print(a, t if t is not None else "-", tag)
' "$STUDENT_DIR" "$CHOICES")
[ -n "${S_TAG:-}" ] || { log "student choice failed"; exit 1; }
log "student choice : $S_TAG (alpha $S_ALPHA, temperature $S_TEMP; written to $CHOICES)"

# ⑤-10
if [ "$S_TAG" = alpha0 ]; then
  step "⑤-10 student test (no distillation)" "$PY" -B tools/ce_distill.py --eval test --alpha 0 --no_checkpointing
else
  step "⑤-10 student test ($S_TAG)" "$PY" -B tools/ce_distill.py --eval test --teacher "$OOF" --alpha "$S_ALPHA" --temperature "$S_TEMP" --no_checkpointing
fi
[ -d "$STUDENT_DIR/model" ] || { log "missing $STUDENT_DIR/model after ⑤-10"; exit 1; }

# ⑤-11 : last, after all training (CPU 0 · 1 = the two threads of core 0, like the t3.small's 2 vCPU)
step "⑤-11 INT8 + latency" env OMP_NUM_THREADS=2 taskset -c 0,1 "$PY" -B tools/ce_int8.py --model "$STUDENT_DIR/model"

log "DONE : choices $CHOICES · results $TEACHER_DIR · $STUDENT_DIR · $RUNS/student-v2-int8"
