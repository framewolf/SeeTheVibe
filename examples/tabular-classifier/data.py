"""Data loading.

The dataset is synthetic: scikit-learn's `make_classification` generates
20 numeric "sensor readings" per machine and one of three status labels.
The classes are very unbalanced, as fault data usually is:
about 90% normal, 8% minor fault, 2% major fault.
"""
import numpy as np
import torch
from sklearn.datasets import make_classification
from sklearn.model_selection import train_test_split
from torch.utils.data import DataLoader, TensorDataset

CLASS_NAMES = ["normal", "minor_fault", "major_fault"]
NUM_FEATURES = 20


def load_splits(cfg):
    """Return a dict {"train": (x, y), "val": (x, y), "test": (x, y)} of numpy arrays.

    x has shape (N, NUM_FEATURES), standardised with training-set statistics;
    y has shape (N,) with values in {0, 1, 2}.
    """
    x, y = make_classification(
        n_samples=cfg.num_samples,
        n_features=NUM_FEATURES,
        n_informative=6,
        n_redundant=4,
        n_classes=len(CLASS_NAMES),
        weights=[0.90, 0.08, 0.02],
        class_sep=0.8,
        random_state=0,          # the dataset itself is always the same
    )
    x = x.astype(np.float32)
    y = y.astype(np.int64)

    # First cut off the test set, then split the rest into train / val.
    x_rest, x_test, y_rest, y_test = train_test_split(
        x, y, test_size=cfg.test_ratio, stratify=y, random_state=cfg.seed
    )
    val_fraction_of_rest = cfg.val_ratio / (1.0 - cfg.test_ratio)
    x_train, x_val, y_train, y_val = train_test_split(
        x_rest, y_rest, test_size=val_fraction_of_rest, stratify=y_rest, random_state=cfg.seed
    )

    # Standardise every feature using the mean / std of the training split only.
    mean, std = x_train.mean(axis=0), x_train.std(axis=0) + 1e-8
    x_train, x_val, x_test = (x_train - mean) / std, (x_val - mean) / std, (x_test - mean) / std

    return {"train": (x_train, y_train), "val": (x_val, y_val), "test": (x_test, y_test)}


def make_loaders(cfg):
    """Wrap each split in a DataLoader. Only the training loader is shuffled."""
    loaders = {}
    for name, (x, y) in load_splits(cfg).items():
        dataset = TensorDataset(torch.from_numpy(x), torch.from_numpy(y))
        loaders[name] = DataLoader(dataset, batch_size=cfg.batch_size, shuffle=(name == "train"))
    return loaders
