"""Training configuration.

Every field of `Config` can be overridden from the command line, e.g.

    python train.py --epochs 30 --lr 0.0005
"""
import argparse
from dataclasses import dataclass, fields


@dataclass
class Config:
    # data
    val_ratio: float = 0.2      # fraction of the whole dataset used for validation
    test_ratio: float = 0.2     # fraction of the whole dataset used for testing
    train_size: int = 300       # keep only this many training images (0 = keep all)

    # model
    channels: int = 16          # channels of the first conv layer
    dropout: float = 0.0

    # optimisation
    epochs: int = 60
    batch_size: int = 32
    lr: float = 3e-3

    # misc
    seed: int = 0
    device: str = "cpu"
    checkpoint_dir: str = "checkpoints"


def _str2bool(value: str) -> bool:
    return value.lower() in ("1", "true", "yes", "y")


def get_config(argv=None) -> Config:
    """Build a Config from the defaults above plus command-line overrides."""
    parser = argparse.ArgumentParser(description="Train a small CNN on 8x8 digits.")
    for f in fields(Config):
        arg_type = _str2bool if isinstance(f.default, bool) else type(f.default)
        parser.add_argument(f"--{f.name}", type=arg_type, default=f.default)
    args = parser.parse_args(argv)
    return Config(**vars(args))
