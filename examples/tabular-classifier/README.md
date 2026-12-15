# tabular-classifier

A minimal PyTorch project that trains a small MLP to classify machine status from sensor readings.

The data is **synthetic**, generated with scikit-learn's `make_classification`: 400 machines,
20 numeric features each, and three classes: `normal`, `minor_fault` and `major_fault`.
The classes are very unbalanced (about 90% / 8% / 2%). Nothing is downloaded and training
finishes in a few seconds on a laptop CPU.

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
python evaluate.py               # per-class test metrics of checkpoints/last.pt
```

Training prints the loss and accuracy on the training and validation sets every epoch,
then writes `checkpoints/last.pt` (final weights) and `checkpoints/history.json` (per-epoch metrics).
`evaluate.py` prints precision, recall and F1 for each class.

## Files

| File | What it does |
|------|--------------|
| `config.py` | All hyperparameters in one dataclass, plus command-line overrides |
| `data.py` | Generates the dataset, standardises it and builds train / val / test DataLoaders |
| `model.py` | `MLP`: three linear layers with ReLU |
| `utils.py` | Seeding, one-epoch train/eval loop, prediction, checkpoint save/load |
| `train.py` | Training entry point |
| `evaluate.py` | Evaluates a saved checkpoint on the test split, per class |

## Task

See [TASK.md](TASK.md) for the accuracy gap warning. The study uses 400 samples and a learning rate of 0.01 so the gap is easy to observe. For the upstream settings, run `python train.py --num_samples 10000 --lr 0.001`.
