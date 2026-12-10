"""Reproduce the paired SpaceCraft search experiment from the repository root."""

import argparse
import csv
import json
import platform
from pathlib import Path
from statistics import mean, stdev
from sys import path

path.insert(0, str(Path(__file__).resolve().parent / "services" / "api"))

from optimizer.research import optimize
from optimizer.spatial import SpatialModel

ALGORITHMS = ("baseline", "multi_grid", "genetic")
METRICS = ("accessibility_pct", "usable_area_m2", "ergonomics_pct", "distance_m",
           "independent_score", "runtime_ms", "evaluated", "valid_evaluations")


def fixtures():
    single = ("Single bed", "bed", 1.90, .90)
    double = ("Double bed", "bed", 2.00, 1.40)
    desk = ("Desk", "desk", 1.00, .55)
    wardrobe = ("Wardrobe", "wardrobe", .85, .55)
    drawers = ("Drawers", "drawer", .65, .45)
    shelf = ("Bookcase", "shelf", .70, .35)
    chair = ("Chair", "chair", .45, .45)
    sofa = ("Loveseat", "sofa", 1.45, .70)
    table = ("Side table", "table", .50, .45)
    cases = [
        ("Hostel", 3, 3, [single, desk, wardrobe]),
        ("Compact", 4, 3, [double, desk, wardrobe, drawers]),
        ("Student", 4, 4, [single, desk, wardrobe, chair, shelf]),
        ("Shared", 5, 4, [single, single, desk, desk, wardrobe, drawers]),
        ("Large", 6, 5, [double, desk, wardrobe, drawers, shelf, chair, sofa, table]),
    ]
    for name, length, width, pieces in cases:
        room = {"length_m": length, "width_m": width,
                "doors": [{"id": "d1", "wall": "south", "center": [.85, 0], "width": .9}],
                "windows": [{"id": "w1", "wall": "north", "center": [length / 2, width], "width": 1.2}]}
        items = [{"id": str(i), "name": label, "type": kind, "width_m": w,
                  "depth_m": d, "rotations": [0, 90]}
                 for i, (label, kind, w, d) in enumerate(pieces)]
        yield name, room, items


def run_case(name, room, items, algorithm, seed, budget):
    result = optimize(room, items, {"keep_walkway": True},
                      algorithm=algorithm, seed=seed, budget=budget)
    best = next(iter(result["layouts"]), None)
    if best:
        model = SpatialModel(room, items)
        if any(not model.is_valid(layout["placements"]) for layout in result["layouts"]):
            raise RuntimeError(f"Invalid result for {name}/{algorithm}/{seed}")
    metrics = best["analysis"] if best else {}
    objectives = metrics.get("objectives", {})
    return {
        "room": name, "algorithm": algorithm, "seed": seed, "budget": budget,
        "success": bool(best), "accessibility_pct": objectives.get("accessibility"),
        "usable_area_m2": metrics.get("usable_area_m2"), "ergonomics_pct": objectives.get("ergonomics"),
        "distance_m": metrics.get("average_distance_m"), "independent_score": metrics.get("score"),
        "runtime_ms": result["runtime_ms"], "evaluated": result["evaluations"],
        "valid_evaluations": result["valid_evaluations"], "search_steps": result["search_steps"],
        "termination": result["termination"], "convergence": result["convergence"],
        "placements": best["placements"] if best else [],
    }


def summarize(runs):
    summary = []
    for room in ["All rooms", *dict.fromkeys(row["room"] for row in runs)]:
        for algorithm in ALGORITHMS:
            records = [r for r in runs if r["algorithm"] == algorithm
                       and (r["room"] == room or room == "All rooms")]
            if not records:
                continue
            row = {"room": room, "algorithm": algorithm, "runs": len(records),
                   "success_pct": 100 * mean(r["success"] for r in records)}
            for metric in METRICS:
                values = [r[metric] for r in records if r[metric] is not None]
                row[metric + "_mean"] = mean(values) if values else None
                row[metric + "_sd"] = stdev(values) if len(values) > 1 else None
            summary.append(row)
    return summary


def write_csv(filename, rows, excluded=()):
    fields = [key for key in rows[0] if key not in excluded]
    with filename.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def plot(summary, destination):
    import matplotlib
    matplotlib.use("Agg")
    from matplotlib import pyplot as plt

    fig, panels = plt.subplots(2, 3, figsize=(12, 6), layout="constrained")
    groups = [r for r in summary if r["room"] == "All rooms"]
    for ax, (metric, label) in zip(panels.flat, [
        ("accessibility_pct", "Reachable destinations (%)"), ("usable_area_m2", "Reachable area (m²)"),
        ("ergonomics_pct", "Conflict-free zones (%)"), ("distance_m", "Penalized travel (m) ↓"),
        ("independent_score", "Common score (/100)"), ("runtime_ms", "Search time (ms) ↓"),
    ]):
        values = [r[metric + "_mean"] for r in groups]
        spread = [r[metric + "_sd"] or 0 for r in groups]
        successful = [i for i, v in enumerate(values) if v is not None]
        colors = ["#64748b", "#0f766e", "#4f46e5"]
        ax.bar(successful, [values[i] for i in successful], yerr=[spread[i] for i in successful],
               color=[colors[i] for i in successful], capsize=4, width=.62)
        ax.set_xticks(range(3), ["Original", "Multi-grid", "Genetic"])
        ax.set_title(label, loc="left")
        ax.grid(axis="y", alpha=.2)
        ax.set_axisbelow(True)
    fig.suptitle("SpaceCraft 2.0 — mean ± sample SD across room–seed runs")
    fig.savefig(destination, dpi=160)
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--budget", type=int, default=150)
    parser.add_argument("--seeds", type=int, nargs="+", default=[7, 19, 42, 71, 103])
    parser.add_argument("--output", type=Path, default=Path("benchmarks"))
    parser.add_argument("--no-plot", action="store_true")
    args = parser.parse_args()
    if not 1 <= args.budget <= 2000:
        parser.error("--budget must be between 1 and 2000")
    args.output.mkdir(parents=True, exist_ok=True)
    runs = []
    for name, room, items in fixtures():
        for seed in args.seeds:
            for algo in ALGORITHMS:
                runs.append(run_case(name, room, items, algo, seed, args.budget))
        print(f"Completed {name}", flush=True)
    summary = summarize(runs)
    write_csv(args.output / "runs.csv", runs, ("convergence", "placements"))
    write_csv(args.output / "summary.csv", summary)
    payload = {"protocol": {"budget": args.budget, "seeds": args.seeds, "clearance_m": .60,
                            "profile": "student", "system": platform.platform(),
                            "python": platform.python_version()},
               "fixtures": [{"name": name, "room": room, "items": items}
                            for name, room, items in fixtures()], "runs": runs, "summary": summary}
    (args.output / "results.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    if not args.no_plot:
        plot(summary, args.output / "summary.png")


if __name__ == "__main__":
    main()
