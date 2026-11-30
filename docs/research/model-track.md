# 모델 트랙 — 라벨 κ · 선생 · 증류 · INT8 · 재생

"같은 주장 반복인가, 새로운 진전인가" 를 가르는 발화 쌍 분류기를, 사람 라벨 1,055 쌍으로 큰 선생 모델을 학습하고 작은 학생으로 증류해 INT8 로 줄였습니다. 결과물이 서버의 [2 차 판정](../concepts/second-stage.md) 모델 `student-l6-e10-int8` 입니다.

단위 기록 : [`reports/c19-12/`](../../reports/c19-12/) (명령서 [`pm-commands.md`](../../reports/c19-12/pm-commands.md), 결과 [`student-bigger.md`](../../reports/c19-12/student-bigger.md)). 서버 탑재 : [`reports/c19-13/`](../../reports/c19-13/). 도구 : `tools/nc_labels.py` · `tools/ce_*.py` ([`tools/README.md`](../../tools/README.md)). 라벨 · 발화 원문 · 모델 파일은 저장소에 없습니다 (git 제외).

## 1. 라벨

같은 역할의 연속 발화 쌍 (직전 → 이번) 마다 **진전 / 같은 주장 반복** 을 붙이고, 셋 중 둘 다수결로 정답을 정했습니다.

| 묶음 | 쌍 | 라벨러 | 일치도 |
|---|---|---|---|
| 파일럿 | 50 | 사람 3 + Claude | Fleiss κ 0.85 — 기준서 v0 → v1 보완 (학습 · 평가에서 제외) |
| 데모 본 라벨 | 381 | 사람 2 + Claude | Fleiss κ 0.935 |
| 데모 추가 라벨 | 176 | 사람 2 + Claude | Fleiss κ 0.885 |
| **대화 업무** | **498** | 사람 2 + AI 1 | 사람 둘 Cohen κ **0.929** (일치 97.6 %) · 셋 Fleiss κ **0.928** |

대화 업무 498 쌍 : 셋 다 같음 479, 사람끼리 다름 13, 다수결 진전 106 · 같은 주장 반복 392, 못 정함 0 ([`part0-labels.json`](../../reports/c19-12/part0-labels.json)). κ 0.81 이상은 "거의 완전한 일치" (Landis & Koch) 라 사람 라벨로 씁니다.

## 2. 데이터 분할

**세션 단위**로 나눠 같은 세션이 학습 · 시험에 함께 들어가지 않게 했습니다 (섞인 세션 0, [`part1-split.json`](../../reports/c19-12/part1-split.json)).

| 분할 | 세션 | 쌍 | 진전 / 반복 |
|---|---|---|---|
| train (5 겹 교차검증) | 72 | 873 | 276 / 597 |
| test (데모, 이전과 같음) | 10 | 80 | 33 / 47 |
| test-nc (대화 업무) | 7 | 102 | 16 / 86 |

설정은 **valid (교차검증) 로만** 고르고, 시험셋은 고른 설정으로 **한 번** 돌렸습니다.

## 3. 선생 → 학생 → INT8

| 단계 | 모델 | 결과 |
|---|---|---|
| 선생 | BGE-reranker-v2-m3 (XLM-R large 계열, 약 5.7 억 파라미터) 미세조정 | test 대화 쌍 0.954 |
| 학생 | mMiniLMv2 6 층 · 폭 384 (약 1.2 억), 증류 α 0.5 · T 2 | epoch 4 는 확률이 0.86 을 넘지 못해 0.9 기준 취소가 0 → **epoch 10** 에서 valid 대화 0.925, 0.9 이상 87 쌍 정밀도 0.954 (선생 0.892) |
| INT8 | ONNX Runtime 동적 INT8, 이상치 MatMul 2 개 (0 · 2 번 층 FFN 출력) 는 fp32, per-channel, 단어 임베딩 INT8 | 408.3 → **106.8 MB**, p50 13.7 / p99 16.0 ms (CPU 2 스레드), fp32 대비 판정 바뀐 쌍 0.9 기준 1 |

학생 후보 비교 (valid 대화 508 쌍, [`student-bigger-valid.json`](../../reports/c19-12/student-bigger-valid.json)) :

| 후보 | valid 대화 정확도 | 0.9 이상 쌍 | 정밀도 (틀린 쌍) |
|---|---|---|---|
| 6 층 · epoch 4 | 0.870 | 0 | — |
| **6 층 · epoch 10 (고름)** | **0.925** | 87 | **0.954 (4)** |
| 12 층 · epoch 10 | 0.921 | 77 | 0.961 (3) |
| 선생 | 0.921 | 83 | 0.892 (9) |

INT8 변형 비교 : [`int8-variants.json`](../../reports/c19-12/int8-variants.json) · [`int8-emb.json`](../../reports/c19-12/int8-emb.json) · [`int8-l6-e10.json`](../../reports/c19-12/int8-l6-e10.json). epoch 4 학생은 보정 (temperature scaling, T 0.988) 을 해도 0.9 에 닿지 않았고 ([`calibration.json`](../../reports/c19-12/calibration.json)), 고른 epoch 10 학생은 보정하지 않은 확률을 그대로 씁니다.

## 4. 시험셋과 재생

- 시험셋 (대화 108 쌍) : 학생 fp32 0.917 · **INT8 0.907** (선생 0.954). 0.9 이상 대화 쌍 정밀도 학생 0.857 (14 쌍) · INT8 0.800 (15 쌍) 대 선생 1.0 (14 쌍)
- 재생 106 세션 : 보존 31/39 → **37/39**, 감지 그대로, 취소 26 회 (선생 27 · 사람 라벨 28)
- 표와 해석 : [평가 결과](evaluation.md) 2 · 3 절

## 5. 서버로

PM 결정 (DM-125) : 시험셋 0.9 이상 정밀도 차이를 받아들이고 이 INT8 로 탑재, **먼저 그림자 모드**. C-19-13 에서 토크나이저를 `tokenizer.json` 에서 SentencePiece 로 바꿔 (토큰 id 1,055 쌍 모두 같음, [`tokenizer-sentencepiece.json`](../../reports/c19-13/tokenizer-sentencepiece.json)) 게이트웨이당 메모리를 457 → 214 MB 로 줄였고, 게이트웨이 경로 재생이 `ce_replay` 와 같은 취소 26 회 · 17 세션을 냈습니다 ([`replay-check.json`](../../reports/c19-13/replay-check.json)). 2026-11-30 서버에 설치, 그림자 모드로 돌고 있습니다 (DM-127).

## 6. 학습 환경

PM 의 PC (윈도우 11 · WSL2 Ubuntu · RTX 5060 Ti 16 GB) 에서 bf16 으로 학습했습니다. 5060 Ti 는 Blackwell 이라 PyTorch CUDA 12.8 이상 빌드가 필요합니다. 한 번에 돌리는 스크립트 : [`tools/run_c19_12_pc.sh`](../../tools/run_c19_12_pc.sh).
