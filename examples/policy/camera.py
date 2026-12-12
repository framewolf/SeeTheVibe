"""Render synthetic camera frames of a red target on a table."""

import numpy as np


def render(step, height=120, width=160):
    """Return an RGB frame in which the target moves right as steps advance."""
    rows, columns = np.mgrid[0:height, 0:width]
    frame = np.empty((height, width, 3), dtype=np.uint8)
    frame[..., 0] = 40 + 60 * rows // height
    frame[..., 1] = 50 + 50 * columns // width
    frame[..., 2] = 70
    target = (rows - 70) ** 2 + (columns - 24 - 16 * step) ** 2 < 14 ** 2
    frame[target] = (230, 80, 60)
    return frame
