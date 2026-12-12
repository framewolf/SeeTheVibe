"""Score a trained model on held-out rows."""

from train import predict


def mean_squared_error(predictions, targets):
    return sum((prediction - target) ** 2 for prediction, target in zip(predictions, targets)) / len(targets)


def mean_absolute_error(predictions, targets):
    return sum(abs(prediction - target) for prediction, target in zip(predictions, targets)) / len(targets)


METRICS = {"mse": mean_squared_error, "mae": mean_absolute_error}


def evaluate(weights, features, targets, metrics=("mse", "mae")):
    """Return each requested metric of the model on the given rows."""
    predictions = predict(weights, features)
    return {name: METRICS[name](predictions, targets) for name in metrics}
