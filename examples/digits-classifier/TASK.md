# Task: add early stopping

*(한국어 설명은 아래에 있습니다.)*

Right now `train.py` always runs for the full `epochs` and keeps only the weights of the last
epoch, even though the validation loss stops improving well before that.
Add **early stopping** to the training.

## Requirements

1. Add two config options:
   - `patience` (int, default `0`): stop after this many epochs in a row without improvement.
     `0` turns early stopping off.
   - `min_delta` (float, default `0.0`): the validation loss counts as improved only if it is
     lower than the best value so far by more than `min_delta`.
2. After every epoch, check the validation loss and stop training when it has not improved for
   `patience` consecutive epochs.
3. Save the weights of the epoch with the best validation loss to `checkpoints/best.pt`,
   in addition to `checkpoints/last.pt`. `python evaluate.py --checkpoint checkpoints/best.pt`
   must work and report the epoch that was best.
4. When training stops early, print the epoch at which it stopped and the epoch that was best.
5. With `patience = 0`, training must behave exactly as before.

## How to check your work

```bash
python train.py --patience 5
python evaluate.py --checkpoint checkpoints/best.pt
python train.py                  # should still run all 60 epochs
```

---

# 과제: early stopping 추가

지금 `train.py`는 validation loss가 훨씬 일찍 나아지지 않게 되는데도 항상 `epochs`만큼 끝까지 학습하고,
마지막 epoch의 가중치만 저장합니다. 학습에 **early stopping**을 추가하세요.

## 요구사항

1. config 옵션 두 개를 추가합니다.
   - `patience` (int, 기본값 `0`): 이 횟수만큼 연속으로 나아지지 않으면 학습을 멈춥니다. `0`이면 early stopping을 쓰지 않습니다.
   - `min_delta` (float, 기본값 `0.0`): validation loss가 지금까지의 최솟값보다 `min_delta` 넘게 낮아져야 나아진 것으로 봅니다.
2. 매 epoch이 끝날 때 validation loss를 확인하고, `patience`번 연속으로 나아지지 않으면 학습을 멈춥니다.
3. validation loss가 가장 낮았던 epoch의 가중치를 `checkpoints/last.pt`와 별도로 `checkpoints/best.pt`에 저장합니다.
   `python evaluate.py --checkpoint checkpoints/best.pt`가 동작해야 하고, 가장 좋았던 epoch을 표시해야 합니다.
4. 일찍 멈춘 경우, 멈춘 epoch과 가장 좋았던 epoch을 출력합니다.
5. `patience = 0`이면 이전과 똑같이 동작해야 합니다.

## 확인 방법

```bash
python train.py --patience 5
python evaluate.py --checkpoint checkpoints/best.pt
python train.py                  # 여전히 60 epoch을 모두 돌아야 합니다
```
