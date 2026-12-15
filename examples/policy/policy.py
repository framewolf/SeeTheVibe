"""Choose a steering action from the horizontal position of the target."""

import numpy as np


class Policy:
    def __init__(self, gain=2.0):
        """Set the steering gain. A larger gain turns the same target offset into a stronger steering command."""
        self.gain = gain

    def attention(self, tensor):
        """Subtract the average of green and blue from red at each pixel. Keep positive values so the red target stands out in the attention map."""
        return np.clip(tensor[0] - tensor[1:].mean(axis=0), 0.0, None)

    def act(self, tensor):
        """Steer toward the red target. Scale its horizontal offset by the gain. Negative values steer left and positive values steer right."""
        weights = self.attention(tensor)
        columns = np.linspace(-1.0, 1.0, weights.shape[1], dtype=np.float32)
        offset = float((weights.sum(axis=0) * columns).sum() / max(float(weights.sum()), 1e-6))
        return self.gain * offset
