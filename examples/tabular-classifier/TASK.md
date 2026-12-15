# Task A · Warn when the accuracy gap reaches 10 percentage points

After each epoch, print a warning if training accuracy is at least **10 percentage points higher** than validation accuracy. Continue training. Keep the usual epoch output and settings.

Run `python train.py` and compare the training and validation accuracy on the lines with and without a warning. Accuracy is a fraction from 0 to 1. For example, 98% versus 87% is an 11-point gap.

---

# A · 정확도 차이가 10%p 이상이면 경고하기

매 회차 **학습 정확도가 검증 정확도보다 10%p 이상 높으면** 경고를 한 번 출력하세요. 경고가 나와도 학습은 끝까지 계속합니다.

- 정확도는 0~1 사이의 값입니다. 10%p는 0.10에 해당합니다.
- 예를 들어 학습 98%, 검증 87%이면 11%p 차이이므로 경고합니다. 학습 87%, 검증 98%이면 경고하지 않습니다.

## 확인 방법

설정과 기존 회차 출력을 유지한 채 저장하고 `python train.py`를 실행하세요. 경고가 나온 회차와 나오지 않은 회차의 정확도를 비교하고, 마지막 회차까지 실행됐는지 확인하세요.
