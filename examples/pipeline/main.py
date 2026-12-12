"""Train a linear heating-energy model and report validation metrics."""

import argparse
from pathlib import Path

from data import load_csv, split
from evaluate import evaluate
from preprocess import normalize
from train import train_loop


def report(epoch, loss):
    if epoch % 10 == 0:
        print(f"epoch {epoch:3d}  validation loss {loss:10.2f}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path(__file__).parent / "data" / "heating.csv")
    parser.add_argument("--epochs", type=int, default=60)
    parser.add_argument("--learning-rate", type=float, default=0.1)
    parser.add_argument("--patience", type=int, default=5)
    args = parser.parse_args()
    features, targets = load_csv(args.data)
    training, validation = split(features, targets)
    scaled, scale = normalize(training[0])
    held_out, _ = normalize(validation[0], scale)
    weights, history = train_loop((scaled, training[1]), (held_out, validation[1]),
                                  args.epochs, args.learning_rate, args.patience, report)
    metrics = evaluate(weights, held_out, validation[1])
    print(f"{len(history)} epochs  " + "  ".join(f"{name} {value:.2f}" for name, value in metrics.items()))


if __name__ == "__main__":
    main()
