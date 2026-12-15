# Task B · Stop training at 95% validation accuracy

End training the first time **validation accuracy reaches 95% or higher**. Print the epoch number when you stop. If the threshold is never met, finish the usual training run.

Run `python train.py` and check that the final epoch is the first one with validation accuracy of at least 0.95. Keep the usual epoch output and settings.

---

# B · 검증 정확도가 95%에 도달하면 종료하기

매 회차 **검증 정확도가 처음으로 95% 이상**이 되면 해당 회차 번호를 출력하고 학습을 멈추세요. 끝까지 95%에 도달하지 않으면 평소처럼 모든 회차를 실행합니다.

- 정확도는 0~1 사이의 값입니다. 95%는 0.95에 해당합니다.
- 학습 정확도가 97%여도 검증 정확도가 94%이면 계속 학습합니다. 검증 정확도가 95%이면 멈춥니다.

## 확인 방법

설정과 기존 회차 출력을 유지한 채 저장하고 `python train.py`를 실행하세요. 검증 정확도가 처음 95% 이상인 회차와 출력한 종료 회차가 같은지, 그 다음 회차가 실행되지 않았는지 확인하세요.
