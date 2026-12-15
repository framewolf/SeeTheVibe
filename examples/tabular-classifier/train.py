"""Train an MLP on the synthetic sensor dataset.

    python train.py                 # default settings (see config.py)
    python train.py --epochs 20     # override any config field
"""
import json
import os

import torch
import torch.nn as nn

from config import get_config
from data import NUM_FEATURES, make_loaders
from model import MLP
from utils import run_epoch, save_checkpoint, set_seed


def main():
    cfg = get_config()
    set_seed(cfg.seed)

    loaders = make_loaders(cfg)
    print(
        f"train {len(loaders['train'].dataset)} | val {len(loaders['val'].dataset)} "
        f"| test {len(loaders['test'].dataset)} examples"
    )

    model = MLP(NUM_FEATURES, hidden_dim=cfg.hidden_dim, dropout=cfg.dropout).to(cfg.device)
    optimizer = torch.optim.Adam(model.parameters(), lr=cfg.lr)
    criterion = nn.CrossEntropyLoss()

    history = []
    for epoch in range(1, cfg.epochs + 1):
        train_loss, train_acc = run_epoch(model, loaders["train"], criterion, cfg.device, optimizer)
        val_loss, val_acc = run_epoch(model, loaders["val"], criterion, cfg.device)

        history.append(
            {"epoch": epoch, "train_loss": train_loss, "train_acc": train_acc,
             "val_loss": val_loss, "val_acc": val_acc}
        )
        print(
            f"epoch {epoch:3d} | train loss {train_loss:.4f} acc {train_acc:.3f} "
            f"| val loss {val_loss:.4f} acc {val_acc:.3f}"
        )

    # Save the weights from the final epoch.
    last_path = os.path.join(cfg.checkpoint_dir, "last.pt")
    save_checkpoint(last_path, model, cfg, epoch)
    with open(os.path.join(cfg.checkpoint_dir, "history.json"), "w") as f:
        json.dump(history, f, indent=2)
    print(f"saved {last_path}")


if __name__ == "__main__":
    main()
