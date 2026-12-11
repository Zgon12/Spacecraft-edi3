# SpaceCraft 2.0 research notes

## Question and hypothesis

Can a personalized, clearance-aware objective produce furniture arrangements with more reachable destinations and usable functional zones than the original grid optimizer at the same cap on complete-layout evaluations? We hypothesize that clearance-aware ranking improves reachability and the common weighted score. We measure reachable floor area and elapsed time separately because improving access to furniture can consume open floor area or computation.

The original solver samples wall positions and a few interior desk/table positions. It uses a one-cell-free BFS to a central region, a wall alignment bonus, a window-wall bonus and central openness. A one-cell route can be far narrower than the desired movement clearance. The original search and scoring code remain available. The app's baseline uses an exact geometric safety check before calling the original objective, and it preserves the baseline's optional door-to-center rule and preference filters. The direct legacy solver keeps its original defaults and rejects the whole-room special pose if it would cover a door.

Furniture clearance and multi-criteria arrangement appear in prior work. Merrell et al. used guideline-based scoring and Monte Carlo sampling, and Yu et al. described automatic arrangement using ergonomic and functional factors. This prototype studies a narrower combination of per-user weights, entrance-connected clearance, rotated functional zones, and a reproducible scoring-vs-search comparison in SpaceCraft. The work is a controlled prototype study. [Merrell et al.](https://doi.org/10.1145/2010324.1964982) · [Yu et al.](https://web.cs.ucla.edu/~dt/papers/siggraph11/siggraph11.pdf)

## Model and constraints

The floor is an axis-aligned rectangle of length L and width W. Each furniture pose uses an axis-aligned bounding box and an allowed quarter-turn orientation. The bounding-box anchor is its minimum x and y after rotation. A hard constraint rejects intersecting furniture, protrusions outside the room, unsupported orientations, nonpositive dimensions, fixed obstacles, collisions with fixed furniture, and furniture bodies or operating space overlapping a room door reservation, or a furniture body blocking a hinged wardrobe or drawer. Each room door reserves an inward rectangle as deep as its clipped width. A wardrobe's swing depth is the larger of 0.35 m and half its width, and drawer extension is the larger of 0.30 m and cabinet depth. Both reserve an additional 0.45 m for standing and use. Touching box edges is allowed. Existing positioned furniture excluded from a selection stays fixed. Applying a saved layout checks the current geometry against the stored snapshot inside the SQLite write transaction.

Furniture usability, reachability, and user preferences are soft objectives. A clear functional zone can be unreachable because of a narrow corridor. Likewise, a reachable zone may still have part of its required operating area obstructed. The dashboard displays both measurements.

### Clearance and movement

We model a person as a disc of radius r = requested clearance / 2. Rasterize at 0.10 m, clipping the last row and column to actual room dimensions. Rectangular furniture and obstacles are solid. A free cell is clearance-valid when the Euclidean distance from its entire rectangle to every solid footprint and wall segment is at least r. For an axis-aligned cell and box, the squared distance is dx² + dy², where each axis gap is the maximum of zero and the two opposing edge differences. Door intervals are removed from their wall and clipped to the room. An entrance seeds only clearance-valid edge cells whose entire cross-section clears both jambs. This is deliberately conservative and can reject near-threshold passages depending on grid alignment.

Multi-source Dijkstra uses orthogonal moves weighted by the actual distance between cell centers. It includes the threshold-to-first-cell distance and reconstructs paths using predecessors. A destination is the nearest reached cell center in a required furniture access zone. Green means reached, yellow means insufficient clearance, red means clearance-valid but disconnected, and gray means solid. The yellow layer shows clearance losses, including wall setbacks and narrow gaps. A second point flood through non-solid cells flags unreachable destinations that could be reached through the occupancy grid with zero clearance. An exit is flagged when its opening has no viable grid seed. Without a door, entrance-dependent scores are zero and travel distance is unavailable. Door-swing rectangles reserve furniture placement space while the open portal remains walkable.

### Objectives

The proposed overall score is S = wA·A + wM·M + wO·O + wE·E + wP·P. Each component is scaled from 0 to 100 and the nonnegative weights sum to one.

| Objective | Definition |
| --- | --- |
| A, accessibility | 100 × reachable access zones / required access zones. There is one required access destination per item. |
| M, movement | 100 × weighted mean of max(0, 1 − dᵢ / (L + W)) for reachable zones. Unreachable zones contribute zero. Student mode doubles desk and bed priorities. Work-from-home doubles desk and chair priorities. |
| O, connected usable space | 100 × sum of reached, clearance-valid cell areas / room floor area. The loose floor area can stay constant while this measure changes. |
| E, ergonomic usability | 100 × fraction of functional zones lying inside the room with no positive-area intersection with furniture or fixed obstacles. A bed uses a long side. Other items use their local front, rotated with the pose. Depths are configurable and represent opening or working space. |
| P, preferences | 100 × mean of applicable checks. Wardrobe proximity uses a 0.3 m wall/corner tolerance. Desk-window proximity uses 0.5 m to the window span. Bed clearance tests a 1.3 m door approach. The exit preference uses the fraction of viable entrances. With no applicable preferences, the score is 100. |

Penalized mean travel reports the unweighted mean of shortest routes in metres and assigns L + W to unreachable destinations. For a winding route longer than L + W, movement credit is zero and the reported distance is still the measured route.

| Profile | A | M | O | E | P |
| --- | ---: | ---: | ---: | ---: | ---: |
| Student | 20 | 20 | 15 | 20 | 25 |
| Accessibility | 45 | 25 | 10 | 15 | 5 |
| Work from home | 15 | 20 | 10 | 30 | 25 |
| Maximum usable space | 15 | 15 | 50 | 10 | 10 |

Custom inputs are normalized by dividing by their total. All values and clearances are configurable design parameters. Validation with people and assistive devices would be required before using these measures for real-world accessibility decisions.

### Algorithms and architecture

The original grid uses a bounded depth-first search over its placement candidates and ranks accepted layouts with the original objective. The two clearance-aware engines share legal pose pools and score complete layouts with the same five-objective evaluator.

- Build a pool for each movable piece on a 0.20 m lattice, using wider spacing for large rooms. Include exact wall, obstacle, and door-reservation contacts. Try contacts on both axes when the initial pool is empty for an orientation.
- Construct layouts starting with the smallest pose pools. Alternate random samples with samples ranked by provisional clearance around each piece, wall proximity, and placement preferences.
- Keep the 16 highest-scoring layouts. The multi-objective grid alternates fresh starts with local moves. The genetic search also combines poses from parents selected by three-way tournaments and repairs overlaps from the pose pools.
- Refine individual pieces with 10 cm moves, 20 cm axial moves, and allowed rotations about the corner or centre. Reject overlapping poses before scoring and skip any previously evaluated arrangement.
- Stop at the complete-evaluation or construction-attempt cap. Return the best layout and up to two alternatives. Prefer alternatives within four points of the best when a piece rotates or moves at least 35 cm.

A seed initializes a local pseudorandom generator. Identical inputs and software produce deterministic poses and evaluation traces. FastAPI runs the search in a worker thread and saves ranked placements. React/Konva renders the run-length encoded clearance overlay and route coordinates, and the 2D and Three.js views share applied geometry.

For G grid cells and N items, the accessibility traversal takes O(G log G) time and O(G) space. Raster marking visits each footprint and its clearance margin. A bounded per-search cache reuses marked cells for small furniture footprints. Functional zone scans and conflicts cost at most O(NG + N²). The proposed searches store O(C + BN) poses for C precomputed poses and up to B evaluated layouts. A bounded sample of alternative poses makes each construction attempt O(N²) after the pools are built.

## Experiment

Five manually specified rectangular fixtures represent a 3 × 3 m hostel room (3 pieces), 4 × 3 m compact bedroom (4), 4 × 4 m student bedroom (5), 5 × 4 m shared bedroom (6), and 6 × 5 m room (8). Fixtures use representative bed, desk, chair, cabinet and occasional seating dimensions, a 0.90 m doorway and a 1.20 m window. They are synthetic scenarios rather than surveyed rooms. Every fixture yielded a physically valid layout. Baseline failures on particular seeds mean the bounded search did not return an accepted layout.

Tested seeds were 7, 19, 42, 71 and 103, with 150 allowed complete evaluations per run, Student weights, 0.60 m clearance, and the keep-walkway preference enabled. The benchmark validates the geometry of every returned layout. It reports the common score of each engine's highest-ranked layout. Search time includes initialization and ranking and excludes final visualization packaging and network or database work. Quality means use successful runs.

| Search | Success | Reachable furniture % | Reachable area m² | Conflict-free zones % | Travel m | Common score | Search ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Original grid | 19/25 | 45.0 ± 21.2 | 6.79 ± 4.83 | 48.5 ± 24.4 | 6.06 ± 1.47 | 54.67 ± 11.36 | 244 ± 106 |
| Multi-objective grid | 25/25 | 100.0 ± 0.0 | 6.32 ± 4.09 | 96.3 ± 10.2 | 2.71 ± 0.85 | 83.08 ± 2.17 | 437 ± 217 |
| Genetic | 25/25 | 96.7 ± 9.3 | 6.31 ± 3.93 | 98.0 ± 6.9 | 2.89 ± 0.82 | 82.15 ± 3.77 | 440 ± 231 |

Entries show mean and sample standard deviation across room–seed runs. The original grid succeeded on 3/5 hostel and 1/5 compact seeds, and 5/5 seeds in each larger room. Its aggregate area uses a different mix of rooms because failures are excluded.

### Paired results against the previous implementation

| Search | Common score, before → after | Reachable furniture, before → after | Travel, before → after | Higher score |
| --- | ---: | ---: | ---: | ---: |
| Multi-objective grid | 64.21 → 83.08 | 64.7% → 100.0% | 4.50 m → 2.71 m | 25/25 |
| Genetic | 77.78 → 82.15 | 96.8% → 96.7% | 3.12 m → 2.89 m | 23/25 |

Both revisions returned feasible layouts in all 25 matched cases. The results use synthetic rooms and the model's own clearance criteria. The archived per-room data and convergence traces are in the [benchmark CSV](benchmarks/summary.csv) and [benchmark JSON](benchmarks/results.json).

![Mean and sample standard deviation for six metrics](benchmarks/summary.png)

## Automatic room capture

Frame matching tracks the relative turn of a mostly stationary camera using image gradients projected onto a cylinder. The first view defines the North wall. [SegFormer ADE20K](https://huggingface.co/Xenova/segformer-b0-finetuned-ade-512-512) labels visible floor, architectural surfaces, and classes of furniture in a subset of the frames. Room dimensions can be supplied or estimated from the visible wall–floor junctions and an assumed camera height. A rectangular shell uses projected image pixels on each matching face. Unseen regions use a solid fill or an untextured wall. Repeated furniture observations are merged using class and estimated floor position. Catalog dimensions and supported quarter-turns produce editable furniture proxies.

## Limitations and next work

1. Validate clearance and zone depth assumptions using measured furniture, real rooms, and user trials. Model alternate approach sides and actual door leaves, turning space, and nonrectangular rooms.
2. Strengthen the experiment with more and held-out fixtures, multiple profiles, paired uncertainty intervals, and wall-time-matched runs. Match the initialization and refinement schedule to isolate the effect of genetic crossover. Evaluate against external usability judgments because the common score shares the proposed training objective.
3. Quantify discretization sensitivity and add measurement perturbation trials for placement robustness. The optimizer currently uses rectangular footprints, quarter turns, and deterministic dimensions.
4. Validate room-scale estimates and furniture positions on real handheld videos with measured ground truth. Automatic capture assumes a rectangular room and a slow turn from near its center. Room labels are relative to the first view. Each room in a BHK project is modeled separately.

## Faculty presentation sequence

1. Load **Demo bedroom**, open **Optimize Layout**, keep Student and 0.60 m clearance, clear **Prioritize usable exits** for this comparison, and run **Compare all searches**. With that preference enabled, the baseline can exhaust the default budget on this demo room.
2. Select **Original grid** and **Genetic algorithm** in the table. Compare the common scores and search times. Toggle **Heatmap**, **Routes**, and **Access zones**, then select a furniture item to explain its route or conflict.
3. Switch to **Accessibility** or **Maximum usable space** and rerun Genetic. Explain the weight change and read the resulting objective values for that room. The profile controls how the search trades off the five objectives.
4. Apply a layout to the **2D plan**, then open the 3D view. The applied geometry is shared across both views.
5. Show the result figure and summarize the matched trade-off between accessibility, floor area and computation. End with the proposed room measurements and user study.
