"""Evaluate a saved checkpoint on the test split, per class.

    python evaluate.py                                  # uses checkpoints/last.pt
    python evaluate.py --checkpoint path/to/other.pt
"""
import argparse

from sklearn.metrics import classification_report

from config import Config
from data import CLASS_NAMES, NUM_FEATURES, make_loaders
from model import MLP
from utils import load_checkpoint, predict


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--checkpoint", default="checkpoints/last.pt")
    args = parser.parse_args()

    ckpt = load_checkpoint(args.checkpoint)
    cfg = Config(**ckpt["config"])   # rebuild data and model exactly as in training

    model = MLP(NUM_FEATURES, hidden_dim=cfg.hidden_dim, dropout=cfg.dropout)
    model.load_state_dict(ckpt["model"])

    loaders = make_loaders(cfg)
    labels, preds = predict(model, loaders["test"], "cpu")
    print(f"checkpoint {args.checkpoint} (epoch {ckpt['epoch']})")
    print(classification_report(labels, preds, target_names=CLASS_NAMES, digits=3, zero_division=0))


if __name__ == "__main__":
    main()
