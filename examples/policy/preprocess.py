"""Turn camera frames into policy inputs."""

import numpy as np


def crop(frame, top, left, height, width):
    return frame[top:top + height, left:left + width]


def resize(frame, size):
    """Return a square frame sampled with nearest neighbors."""
    rows = np.arange(size) * frame.shape[0] // size
    columns = np.arange(size) * frame.shape[1] // size
    return frame[rows][:, columns]


def to_tensor(frame):
    """Return a float32 array in channel-first layout, centered on zero."""
    return (frame.astype(np.float32) / 255.0 - 0.5).transpose(2, 0, 1)
