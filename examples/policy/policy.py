"""Choose a steering action from the horizontal position of the target."""

import numpy as np


class Policy:
    def __init__(self, gain=2.0):
        self.gain = gain

    def attention(self, tensor):
        """Return a map that is high where red dominates the other channels."""
        return np.clip(tensor[0] - tensor[1:].mean(axis=0), 0.0, None)

    def act(self, tensor):
        """Return a steering value in [-gain, gain]; positive values steer right."""
        weights = self.attention(tensor)
        columns = np.linspace(-1.0, 1.0, weights.shape[1], dtype=np.float32)
        offset = float((weights.sum(axis=0) * columns).sum() / max(float(weights.sum()), 1e-6))
        return self.gain * offset
