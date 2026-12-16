"""Summarize study session logs into one row of task measures per session."""

import argparse
import csv
from datetime import datetime
import json
from pathlib import Path
import sys

FIELDS = [
    "session", "participant", "task", "condition", "replay", "started", "duration_s", "active_s", "messages", "replies", "reply_errors",
    "mean_reply_s", "proposals", "previews", "applied", "dismissed", "first_apply_s", "saves", "files_opened",
    "graph_moves", "attachments", "call_attachments", "runs_recorded", "replay_steps", "run_mode_s",
]
IDLE_S = 120


def summarize(rows):
    """Return the measures of one session from its events in time order."""
    rows = sorted(rows, key=lambda row: row["at"])
    start = next((row for row in rows if row["type"] == "session"), rows[0])
    count = lambda kind: sum(row["type"] == kind for row in rows)
    seconds = lambda value: round(value / 1000, 1)
    # Active time sums the gaps between events, leaving out gaps longer than the idle limit and hidden-tab periods.
    active, hidden = 0, False
    for previous, row in zip(rows, rows[1:]):
        gap = row["at"] - previous["at"]
        if not hidden and gap <= IDLE_S * 1000:
            active += gap
        hidden = row["type"] == "hidden" or (hidden and row["type"] != "visible")
    run_mode, opened = 0, None
    for row in rows:
        if row["type"] == "run-mode":
            if row.get("shown") and opened is None:
                opened = row["at"]
            elif not row.get("shown") and opened is not None:
                run_mode, opened = run_mode + row["at"] - opened, None
    if opened is not None:
        run_mode += rows[-1]["at"] - opened
    replies = [row["ms"] for row in rows if row["type"] == "reply" and isinstance(row.get("ms"), (int, float))]
    applied = [row["at"] for row in rows if row["type"] == "apply"]
    return dict(
        session=start.get("session", ""), participant=start.get("participant", ""), task=start.get("task", ""),
        condition=start.get("condition", ""), replay=start.get("replay", ""), started=start.get("iso", ""),
        duration_s=seconds(rows[-1]["at"] - start["at"]), active_s=seconds(active),
        messages=count("send"), replies=len(replies), reply_errors=count("reply-error"),
        mean_reply_s=seconds(sum(replies) / len(replies)) if replies else "",
        proposals=sum(row.get("proposals", 0) for row in rows if row["type"] == "reply"),
        previews=count("preview"), applied=len(applied), dismissed=count("dismiss"),
        first_apply_s=seconds(applied[0] - start["at"]) if applied else "", saves=count("save"), files_opened=count("open"),
        graph_moves=count("navigate"), attachments=count("attach"),
        call_attachments=sum(row["type"] == "attach" and row.get("kind") == "step" for row in rows),
        runs_recorded=count("record"), replay_steps=count("step"), run_mode_s=seconds(run_mode))


def read(path):
    rows = []
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if line.strip():
            try:
                rows.append(json.loads(line))
            except ValueError:
                print(f"Skipped unreadable line {number} of {path.name}.", file=sys.stderr)
    for row in rows:
        row.setdefault("session", path.stem)
    return rows


def trial_rows(directory):
    """Merge page visits for each assigned task. Leave Google scores blank for the Forms export."""
    for path in sorted(directory.glob("P[0-9][0-9]/[AB]/session.json")):
        state = json.loads(path.read_text(encoding="utf-8"))
        if state["participant"] == "P00":
            continue
        before = state.get("before", {}).get("understanding")
        after = state.get("after", {})
        scores = state.get("scores", {})
        post = after.get("understanding")
        obstacle = after.get("obstacle", "")
        if obstacle.lstrip().startswith(("=", "+", "-", "@")):
            obstacle = "'" + obstacle
        elapsed = None
        if "finished" in state:
            elapsed = (datetime.fromisoformat(state["finished"]) - datetime.fromisoformat(state["started"])).total_seconds()
        explore_s = explore_early = None
        if "exploreFinished" in state:
            end = datetime.fromisoformat(state["exploreFinished"])
            explore_s = (end - datetime.fromisoformat(state["exploreStarted"])).total_seconds()
            explore_early = end < datetime.fromisoformat(state["exploreEnds"])
        events = [event for log in (path.parent / "logs").glob("*.jsonl") for event in read(log)]
        yield dict(
            code=state["participant"] + "-" + state["task"], participant=state["participant"], task=state["task"],
            condition=state["condition"], scenario=state.get("scenario", "legacy"), survey=state["survey"], agent=state["agent"], phase=state["phase"],
            q1_before=before, q2_runtime=after.get("runtime"), q3_cause=after.get("cause"),
            q4_interface=after.get("interface") if scores else None, q5_after=post,
            q2_correct=scores.get("runtime"), q3_correct=scores.get("cause"), quiz_total=scores.get("total"),
            change=post - before if before and post else None,
            q2_tracing=after.get("tracing"), q3_interface=after.get("interface") if not scores else None,
            q4_obstacle=obstacle,
            elapsed_s=elapsed, replay_opened=any(e["type"] == "run-mode" and e.get("shown") for e in events),
            runs_recorded=sum(e["type"] == "record" for e in events),
            replay_steps=sum(e["type"] == "step" for e in events),
            input_comparisons=sum(e["type"] == "input-comparison" for e in events),
            explore_s=explore_s, explore_early=explore_early,
            baseline_view=state.get("baselineView"),
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("logs", type=Path, help="Folder with session logs, or the study data folder with --trials.")
    parser.add_argument("--trials", action="store_true", help="One row per classifier task, excluding rehearsal P00.")
    parser.add_argument("--output", type=Path, help="CSV file to write. Defaults to standard output.")
    args = parser.parse_args()
    summaries = (list(trial_rows(args.logs)) if args.trials else
                 [summarize(rows) for rows in map(read, sorted(args.logs.glob("*.jsonl"))) if rows])
    if not summaries:
        parser.error(f"No session logs in {args.logs}.")
    output = args.output.open("w", newline="", encoding="utf-8") if args.output else sys.stdout
    try:
        writer = csv.DictWriter(output, fieldnames=list(summaries[0]) if args.trials else FIELDS)
        writer.writeheader()
        writer.writerows(summaries)
    finally:
        if args.output:
            output.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
