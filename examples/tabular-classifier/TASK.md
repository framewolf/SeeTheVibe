# Task: add a class-weighted loss

*(한국어 설명은 아래에 있습니다.)*

Overall accuracy looks high, but only because about 90% of the data is `normal`.
`python evaluate.py` shows that the model misses most `major_fault` examples.
Add an option to weight the training loss by class, so that mistakes on rare classes cost more.

## Requirements

1. Add a config option `class_weight` (str, default `"none"`). Allowed values are `"none"` and
   `"balanced"`.
2. With `"balanced"`, compute one weight per class from the label counts of the **training split
   only**:

   `weight[c] = N / (K * n_c)`

   where `N` is the number of training examples, `K` is the number of classes and `n_c` is the
   number of training examples of class `c`.
3. Use these weights in the **training** loss. Keep the validation loss **unweighted**, so that
   validation losses from runs with and without weighting can be compared directly.
4. At the start of training, print the weight of each class together with its class name.
5. With `class_weight = "none"`, training must behave exactly as before.

## How to check your work

```bash
python train.py --class_weight balanced
python evaluate.py               # recall of minor_fault and major_fault should go up
python train.py                  # should still behave exactly as before
```

---

# 과제: 클래스 가중 loss 추가

전체 accuracy는 높아 보이지만, 데이터의 약 90%가 `normal`이라서 그렇습니다.
`python evaluate.py`를 보면 모델이 `major_fault` 대부분을 놓칩니다.
드문 클래스를 틀리면 더 큰 손해가 되도록, 학습 loss에 클래스별 가중치를 주는 옵션을 추가하세요.

## 요구사항

1. config 옵션 `class_weight`(str, 기본값 `"none"`)를 추가합니다. 허용되는 값은 `"none"`과 `"balanced"`입니다.
2. `"balanced"`이면 **training split만의** 레이블 개수로 클래스별 가중치를 계산합니다.

   `weight[c] = N / (K * n_c)`

   `N`은 학습 예제 수, `K`는 클래스 수, `n_c`는 클래스 `c`의 학습 예제 수입니다.
3. 이 가중치는 **학습** loss에만 씁니다. validation loss는 **가중치 없이** 계산해서, 가중치를 쓴 run과 안 쓴 run의 validation loss를 바로 비교할 수 있게 합니다.
4. 학습을 시작할 때 클래스 이름과 함께 각 클래스의 가중치를 출력합니다.
5. `class_weight = "none"`이면 이전과 똑같이 동작해야 합니다.

## 확인 방법

```bash
python train.py --class_weight balanced
python evaluate.py               # minor_fault와 major_fault의 recall이 올라가야 합니다
python train.py                  # 여전히 이전과 똑같이 동작해야 합니다
```
