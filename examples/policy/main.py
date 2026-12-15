"""Track a moving red target. Each camera frame leads to a steering decision, which the program prints."""

import argparse

from camera import render
from policy import Policy
from preprocess import crop, resize, to_tensor


def observe(step):
    """Prepare a frame for the steering policy. Crop, resize and normalize the camera image."""
    frame = render(step)
    view = crop(frame, top=12, left=0, height=96, width=160)
    return to_tensor(resize(view, 32))


def main():
    """Track the moving red target. Set up the policy, then print a steering command for each frame."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--steps", type=int, default=8)
    args = parser.parse_args()
    policy = Policy()
    for step in range(args.steps):
        action = policy.act(observe(step))
        print(f"step {step}  steer {action:+.2f}")


if __name__ == "__main__":
    main()
