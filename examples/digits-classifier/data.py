"""Data loading.

Uses the 8x8 handwritten digits dataset that ships with scikit-learn
(1,797 grayscale images, 10 classes), so nothing has to be downloaded.
"""
import numpy as np
import torch
from sklearn.datasets import load_digits
from sklearn.model_selection import train_test_split
from torch.utils.data import DataLoader, TensorDataset


def load_splits(cfg):
    """Return a dict {"train": (x, y), "val": (x, y), "test": (x, y)} of numpy arrays.

    x has shape (N, 1, 8, 8) with values in [0, 1]; y has shape (N,).
    """
    digits = load_digits()
    x = digits.images.astype(np.float32) / 16.0   # raw pixel values are 0..16
    x = x[:, None, :, :]                           # add a channel axis -> (N, 1, 8, 8)
    y = digits.target.astype(np.int64)

    # First cut off the test set, then split the rest into train / val.
    x_rest, x_test, y_rest, y_test = train_test_split(
        x, y, test_size=cfg.test_ratio, stratify=y, random_state=cfg.seed
    )
    val_fraction_of_rest = cfg.val_ratio / (1.0 - cfg.test_ratio)
    x_train, x_val, y_train, y_val = train_test_split(
        x_rest, y_rest, test_size=val_fraction_of_rest, stratify=y_rest, random_state=cfg.seed
    )

    # A deliberately small training set makes the model overfit quickly.
    if cfg.train_size > 0:
        x_train, y_train = x_train[: cfg.train_size], y_train[: cfg.train_size]

    return {"train": (x_train, y_train), "val": (x_val, y_val), "test": (x_test, y_test)}


def make_loaders(cfg):
    """Wrap each split in a DataLoader. Only the training loader is shuffled."""
    loaders = {}
    for name, (x, y) in load_splits(cfg).items():
        dataset = TensorDataset(torch.from_numpy(x), torch.from_numpy(y))
        loaders[name] = DataLoader(dataset, batch_size=cfg.batch_size, shuffle=(name == "train"))
    return loaders
