"""Helpers shared by train.py and evaluate.py."""
import os
import random
from dataclasses import asdict

import numpy as np
import torch


def set_seed(seed: int):
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)


def run_epoch(model, loader, criterion, device, optimizer=None):
    """Run one pass over `loader`.

    If `optimizer` is given the model is trained, otherwise it is only evaluated.
    Returns (mean loss, accuracy) over the whole loader.
    """
    training = optimizer is not None
    model.train(training)

    total_loss, total_correct, total_count = 0.0, 0, 0
    with torch.set_grad_enabled(training):
        for x, y in loader:
            x, y = x.to(device), y.to(device)
            logits = model(x)
            loss = criterion(logits, y)

            if training:
                optimizer.zero_grad()
                loss.backward()
                optimizer.step()

            total_loss += loss.item() * len(y)
            total_correct += (logits.argmax(dim=1) == y).sum().item()
            total_count += len(y)

    return total_loss / total_count, total_correct / total_count


@torch.no_grad()
def predict(model, loader, device):
    """Return (true labels, predicted labels) for every example in `loader`."""
    model.eval()
    labels, preds = [], []
    for x, y in loader:
        labels.append(y)
        preds.append(model(x.to(device)).argmax(dim=1).cpu())
    return torch.cat(labels).numpy(), torch.cat(preds).numpy()


def save_checkpoint(path, model, cfg, epoch):
    """Save model weights together with the config and epoch they came from."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    torch.save({"model": model.state_dict(), "config": asdict(cfg), "epoch": epoch}, path)


def load_checkpoint(path):
    return torch.load(path, map_location="cpu")
