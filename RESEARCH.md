# SpaceCraft 2.0 research notes

## Question and hypothesis

Can a personalized, clearance-aware objective produce furniture arrangements with more reachable destinations and usable functional zones than the original grid optimizer at the same cap on complete-layout evaluations? We hypothesize that clearance-aware ranking improves reachability and the common weighted score. We measure reachable floor area and elapsed time separately because improving access to furniture can consume open floor area or computation.

The original solver samples wall positions and a few interior desk/table positions. It uses a one-cell-free BFS to a central region, a wall alignment bonus, a window-wall bonus and central openness. A one-cell route can be far narrower than the desired movement clearance. The original search and scoring code remain available. The app's baseline uses an exact geometric safety check before calling the original objective, and it preserves the baseline's optional door-to-center rule and preference filters. The direct legacy solver keeps its original defaults and rejects the whole-room special pose if it would cover a door.

Furniture clearance and multi-criteria arrangement appear in prior work. Merrell et al. used guideline-based scoring and Monte Carlo sampling, and Yu et al. described automatic arrangement using ergonomic and functional factors. This prototype studies a narrower combination of per-user weights, entrance-connected clearance, rotated functional zones, and a reproducible scoring-vs-search comparison in SpaceCraft. The work is a controlled prototype study. [Merrell et al.](https://doi.org/10.1145/2010324.1964982) · [Yu et al.](https://web.cs.ucla.edu/~dt/papers/siggraph11/siggraph11.pdf)

## Model and constraints

The floor is an axis-aligned rectangle of length L and width W. Each furniture pose uses an axis-aligned bounding box and an allowed quarter-turn orientation. The bounding-box anchor is its minimum x and y after rotation. A hard constraint rejects intersecting furniture, protrusions outside the room, unsupported orientations, nonpositive dimensions, fixed obstacles, collisions with fixed furniture, and overlap with the rectangular 0.8 m inward reservation at any door. Touching box edges is allowed. Existing positioned furniture excluded from a selection stays fixed. Applying a saved layout checks the current geometry against the stored snapshot inside the SQLite write transaction.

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

~~~text
GRID SEARCH
  Sort furniture by constraints and footprint
  Generate seeded, shuffled candidate poses with the original placement rules
  Reject poses that fail the rectangular hard constraints
  At each complete layout, call the original or multi-objective evaluator
  Stop at the complete-evaluation or partial-node budget
  Return up to three distinct layouts in ranking order

GENETIC SEARCH
  Build a legal pose pool per item on a 0.20 m lattice and the exact room edges
  Sample chromosomes and decode largest furniture first
  Repair a conflicting gene by trying a bounded sample of legal poses
  Reject failed repairs and skip duplicate decoded chromosomes
  Keep two elites and choose parents by three-way tournaments
  For each gene, choose a parent uniformly or mutate at probability 0.15
  Stop at the evaluation or repair cap, 40 generations, or eight stalled generations
  Return up to three distinct layouts in ranking order
~~~

The target population is 30. A seed initializes a local pseudorandom generator. Candidate poses and evaluation traces are deterministic for identical inputs and software. Search execution and timing are independent of SQLite. FastAPI runs search in a worker thread and saves ranked placements, while React/Konva renders the backend's run-length encoded overlay and route coordinates. The existing 2D editor and Three.js viewer show applied layouts.

For G grid cells and N items, the accessibility traversal has O(G log G) time and O(G) space. Raster marking is O(NG) in the worst case, with work limited to each footprint and its clearance margin. Functional zone scans and conflicts cost at most O(NG + N²). The grid search explores up to its capped partial nodes and can be exponential in N without caps. Candidate generation scales with sampled perimeter poses and footprint cell checks. With C precomputed poses across all items, the genetic pool takes O(C) storage and up to O(CN) initial hard-check work when fixed boxes are included. Bounded repair checks cost O(N²) per attempted chromosome with a constant alternative cap. Both searches store at most O(BN) poses, where B caps complete evaluations. The GA also holds its pose pools and a bounded population.

## Experiment

Five manually specified rectangular fixtures represent a 3 × 3 m hostel room (3 pieces), 4 × 3 m compact bedroom (4), 4 × 4 m student bedroom (5), 5 × 4 m shared bedroom (6), and 6 × 5 m room (8). Fixtures use representative bed, desk, chair, cabinet and occasional seating dimensions, a 0.90 m doorway and a 1.20 m window. They are synthetic scenarios rather than surveyed rooms. Every fixture yielded a physically valid layout. Baseline failures on particular seeds mean the bounded search did not return an accepted layout.

Tested seeds were 7, 19, 42, 71 and 103, with 150 allowed complete fitness evaluations per run, Student weights, 0.60 m clearance, and the keep-walkway preference enabled. The grid variants used the same candidate settings for these fixtures. The highest-ranked layout from each algorithm was passed to the same independent evaluator. Search time includes initialization and ranking, and excludes final visualization packaging and network/database work. The benchmark separately validates the winning placement geometry. Failure rows retain time and counts. Quality means are conditional on success.

| Search | Success | Accessibility % | Usable area m² | Ergonomics % | Travel m | Common score | Search ms | Evaluations |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Original grid + original score | 19/25 | 45.0 ± 21.2 | 6.79 ± 4.83 | 48.5 ± 24.4 | 6.06 ± 1.47 | 54.67 ± 11.36 | 303 ± 199 | 150 |
| Original grid + new score | 25/25 | 64.7 ± 17.4 | 5.49 ± 4.62 | 68.1 ± 17.3 | 4.50 ± 1.55 | 64.21 ± 7.67 | 652 ± 440 | 150 |
| Genetic + new score | 25/25 | 96.8 ± 7.7 | 4.99 ± 3.30 | 84.4 ± 14.1 | 3.12 ± 1.25 | 77.78 ± 4.81 | 570 ± 304 | 150 |

Entries show the mean and sample standard deviation across room–seed runs. Variation combines room and seed effects. The baseline succeeded on 3/5 hostel and 1/5 compact seeds, and 5/5 seeds in each larger room.

On the 19 matched successes, the multi-objective grid gained 10.70 score points and 21.36 percentage points of accessibility, with 0.03 m² less reachable area and 452 ms more search time on average. Genetic search gained 23.73 score points and 53.51 percentage points of accessibility, with 0.86 m² less reachable area and 341 ms more search time. The larger differences in the unpaired area column partly reflect which fixtures the baseline solved. The genetic search also uses a broader position pool, so the comparison does not isolate the effect of tournament selection from the effect of pose coverage. Per-room summaries and search traces are in the [CSV](benchmarks/summary.csv) and [JSON](benchmarks/results.json).

![Mean and sample standard deviation for six metrics](benchmarks/summary.png)

## Limitations and next work

1. Validate clearance and zone depth assumptions using measured furniture, real rooms, and user trials. Model alternate approach sides and actual door leaves, turning space, and nonrectangular rooms.
2. Strengthen the experiment with more and held-out fixtures, multiple profiles, paired uncertainty intervals, and wall-time-matched runs. Use identical pose pools when comparing genetic search with an equally broad random or grid control. Evaluate against external usability judgments because the common score shares the proposed training objective.
3. Quantify discretization sensitivity and add measurement perturbation trials for placement robustness. The optimizer currently uses rectangular footprints, quarter turns, and deterministic dimensions.
4. Extend guided room capture to automatic geometry and validate scale recovery. The current capture uses a projective transform to rectify manually selected surfaces from real video frames. It maps those textures to a measured rectangular model with user-entered openings. Each room in a BHK project is modeled separately. Automatic multi-view geometry, object detection, and room-to-room registration remain future work. The bundled example remains illustrative.

## Faculty presentation sequence

1. Load **Demo bedroom**, open **Optimize Layout**, keep Student and 0.60 m clearance, clear **Prioritize usable exits** for this comparison, and run **Compare all searches**. With that preference enabled, the baseline can exhaust the default budget on this demo room.
2. Select **Original grid** and **Genetic algorithm** in the table. Compare the common scores and search times. Toggle **Heatmap**, **Routes**, and **Access zones**, then select a furniture item to explain its route or conflict.
3. Switch to **Accessibility** or **Maximum usable space** and rerun Genetic. Explain the weight change and read the resulting objective values for that room. In the 3 × 3 m benchmark fixture, these two profiles select different poses at seed 42 with an 80-evaluation budget.
4. Apply a layout to the **2D plan**, then open the 3D view. The applied geometry is shared across both views.
5. Show the result figure and summarize the matched trade-off between accessibility, floor area and computation. End with the proposed room measurements and user study.
