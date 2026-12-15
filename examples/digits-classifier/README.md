# digits-classifier

A minimal PyTorch project that trains a small CNN to recognise handwritten digits.

It uses the 8x8 digits dataset that ships with scikit-learn (1,797 images, 10 classes),
so nothing is downloaded and training finishes in a few seconds on a laptop CPU.

## Setup

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

## Usage

```bash
python train.py                  # train with the defaults in config.py
python train.py --epochs 20      # any config field can be overridden
python evaluate.py               # test accuracy of checkpoints/last.pt
```

Training prints the loss and accuracy on the training and validation sets every epoch,
then writes `checkpoints/last.pt` (final weights) and `checkpoints/history.json` (per-epoch metrics).

## Files

| File | What it does |
|------|--------------|
| `config.py` | All hyperparameters in one dataclass, plus command-line overrides |
| `data.py` | Loads the dataset and builds train / val / test DataLoaders |
| `model.py` | `SmallCNN`: two conv layers and a two-layer classifier |
| `utils.py` | Seeding, one-epoch train/eval loop, checkpoint save/load |
| `train.py` | Training entry point |
| `evaluate.py` | Evaluates a saved checkpoint on the test split |

The training set is deliberately small (`train_size = 300`), so the model starts to overfit
partway through training.

## Task

See [TASK.md](TASK.md) for the validation accuracy stopping rule.
