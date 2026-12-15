"""Turn camera frames into policy inputs."""

import numpy as np


def crop(frame, top, left, height, width):
    """Keep the rectangle starting at the specified top and left offsets. This focuses the policy on the part of the frame where the target moves."""
    return frame[top:top + height, left:left + width]


def resize(frame, size):
    """Sample the nearest pixels to fit the cropped view into a square, giving the policy a fixed input size."""
    rows = np.arange(size) * frame.shape[0] // size
    columns = np.arange(size) * frame.shape[1] // size
    return frame[rows][:, columns]


def to_tensor(frame):
    """Scale pixel values from 0–255 to −0.5–0.5 and put the color channels first so the policy can compare red, green and blue."""
    return (frame.astype(np.float32) / 255.0 - 0.5).transpose(2, 0, 1)
