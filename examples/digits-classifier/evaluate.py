"""Evaluate a saved checkpoint on the test split.

    python evaluate.py                                  # uses checkpoints/last.pt
    python evaluate.py --checkpoint path/to/other.pt
"""
import argparse

import torch.nn as nn

from config import Config
from data import make_loaders
from model import SmallCNN
from utils import load_checkpoint, run_epoch


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--checkpoint", default="checkpoints/last.pt")
    args = parser.parse_args()

    ckpt = load_checkpoint(args.checkpoint)
    cfg = Config(**ckpt["config"])   # rebuild data and model exactly as in training

    model = SmallCNN(channels=cfg.channels, dropout=cfg.dropout)
    model.load_state_dict(ckpt["model"])

    loaders = make_loaders(cfg)
    test_loss, test_acc = run_epoch(model, loaders["test"], nn.CrossEntropyLoss(), "cpu")
    print(f"checkpoint {args.checkpoint} (epoch {ckpt['epoch']})")
    print(f"test loss {test_loss:.4f} | test acc {test_acc:.3f}")


if __name__ == "__main__":
    main()
