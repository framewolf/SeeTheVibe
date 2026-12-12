"""Load the heating table and split it into training and validation rows."""

import csv


def load_csv(path):
    """Return feature rows and targets; the last CSV column is the target."""
    features, targets = [], []
    with open(path, newline="", encoding="utf-8") as file:
        for row in csv.DictReader(file):
            *inputs, target = (float(value) for value in row.values())
            features.append(inputs)
            targets.append(target)
    return features, targets


def split(features, targets, fraction=0.8):
    """Return (features, targets) pairs for training and validation."""
    cut = int(len(features) * fraction)
    return (features[:cut], targets[:cut]), (features[cut:], targets[cut:])
