"""Steer toward a target with a small vision policy and print each action."""

import argparse

from camera import render
from policy import Policy
from preprocess import crop, resize, to_tensor


def observe(step):
    """Return the policy input for one time step."""
    frame = render(step)
    view = crop(frame, top=12, left=0, height=96, width=160)
    return to_tensor(resize(view, 32))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--steps", type=int, default=8)
    args = parser.parse_args()
    policy = Policy()
    for step in range(args.steps):
        action = policy.act(observe(step))
        print(f"step {step}  steer {action:+.2f}")


if __name__ == "__main__":
    main()
