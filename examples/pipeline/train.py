"""Fit a linear model with full-batch gradient descent and early stopping."""

from early_stopping import EarlyStopping


def predict(weights, features):
    """Return one prediction per feature row; the last weight is the bias."""
    return [sum(weight * value for weight, value in zip(weights, row)) + weights[-1] for row in features]


def validation_loss(weights, features, targets):
    predictions = predict(weights, features)
    return sum((prediction - target) ** 2 for prediction, target in zip(predictions, targets)) / len(targets)


def gradient_step(weights, features, targets, learning_rate):
    """Return the weights after one gradient descent step on the mean squared error."""
    errors = [prediction - target for prediction, target in zip(predict(weights, features), targets)]
    gradients = [2 * sum(error * row[index] for error, row in zip(errors, features)) / len(errors)
                 for index in range(len(weights) - 1)]
    gradients.append(2 * sum(errors) / len(errors))
    return [weight - learning_rate * gradient for weight, gradient in zip(weights, gradients)]


def train_loop(training, validation, epochs, learning_rate, patience, on_epoch=None):
    """Return the weights with the lowest validation loss and the loss of every epoch."""
    features, targets = training
    weights = best = [0.0] * (len(features[0]) + 1)
    stopper = EarlyStopping(patience)
    history = []
    for epoch in range(1, epochs + 1):
        weights = gradient_step(weights, features, targets, learning_rate)
        loss = validation_loss(weights, *validation)
        history.append(loss)
        if on_epoch:
            on_epoch(epoch, loss)
        stop = stopper.step(loss)
        if stopper.stale == 0:
            best = weights
        if stop:
            print(f"Stopped at epoch {epoch}: no improvement for {patience} epochs.")
            break
    return best, history
