# Deterministic local single-net PCB routing candidate (source-only)

This is conventional geometry/search fallback, **not Qwen-generated routing**. It proposes one same-net, single-layer tree connecting explicitly supplied pads on a rectangular board with fixed, known other-net copper obstacles. No KiCad, PCB files, network, models, external software or installations used. Pure Python standard library. No general board/DRC/manufacturing signoff. Existing root KiCad DRC and net connectivity verification are mandatory before accepting any actual board candidate.

## Exact input and use

All coordinates and lengths are integers in the same unit (recommended micrometres). Caller must convert real CAD coordinates/widths/clearances exactly or conservatively outward for obstacles, never round copper inward or understate clearance. Supply only the actual layer for this net and **all** static copper/keepout geometry relevant to it. Other-net axis-aligned pad rectangles or conservative outward bounding rectangles for complex pads, and known other-net trace polylines with their actual widths. Do not include intended same-net terminals as obstacles. Caller must ensure terminal points are actual valid copper points for that pad/net/layer; planner only checks point inside supplied rectangular pad bounds. Existing same-net routes are not inferred; use to plan this net from scratch in a copy. No zone, through-hole/via, multilayer, arbitrary board outline/cutout, creepage or manufacturing rules inferred. If other geometry cannot be represented conservatively in this restricted input, do not rely on this planner.

```python
from route_net import plan_route, RouteError

spec = {
  "board": [0, 0, 40000, 30000],
  "terminals": [
    {"id": "G1", "point": [6000, 6000], "pad": [5500, 5500, 6500, 6500]},
    {"id": "G2", "point": [30000, 7000], "pad": [29500, 6500, 30500, 7500]},
    {"id": "G3", "point": [22000, 22000], "pad": [21500, 21500, 22500, 22500]},
  ],
  "rectangles": [[14000, 2500, 17000, 12000]],
  "tracks": [{"points": [[12000, 17000], [18000, 17000]], "width": 250}],
  "width": 250,
  "clearance": 200,
  "edge_clearance": 250,
  "grid": 250,
  "grid_origin": [0, 0],
}
candidate = plan_route(spec)  # raises RouteError if impossible/invalid/budget exhausted
```

Output status CANDIDATE_ONLY_REQUIRES_DRC, root terminal ID, route width, ordered branches with from (root or existing tree), to terminal ID and exact point polylines. Convert each consecutive pair into same-net same-layer track segment with given width. Branch start can be an interior point of a previous collinear compressed segment; connected geometric crossing/touch at the exact same-net point is intentional. Caller must validate actual KiCad connectivity; no implicit vias or layer change. Stats are deterministic search work units and approximate weighted length, not wall time or physical route quality.

## Method and bounds

Doubled integer coordinates represent half-trace widths without rounding. Exact segment intersection + squared point-to-segment distance comparisons using integer dot/cross products; rectangle edge/interior and polyline swept-radius clearance, board inset edge margin. Tangency/equality to requested limit is rejected conservatively (strict > clearance). Obstacle segment AABB prefilter only skips provably separated pairs; diagonal crossings are checked, not just vertices. Axis-aligned rectangular obstacle bounds may be overconservative for curved/rotated pads; no path is not proof no physical route exists.

8-neighbor grid with orthogonal/45-degree steps; endpoint need not lie on grid. For each exact terminal, consider bounded local ±2 grid-index neighborhood and legal orthogonal L or 45+orthogonal connectors, all clearance-checked. Deterministic multi-source Dijkstra joins cheapest available terminal incrementally to the existing grid tree (positive approximate length weights, stable sorted IDs and coordinates), then compresses collinear segments. Exact branch endpoint/tree membership and every compressed final segment are rechecked; failure returns no partial plan. Heuristic tree not guaranteed shortest, congestion-optimal or able to find all feasible paths; no online router or solver. A coarse grid or local connectors can miss a valid corridor. If trying another grid, do so only with explicit caller-specified spacing and real DRC; do not reduce required clearance.

Caps: <=32 terminals, <=512 supplied obstacle records/track segments, <=100,000 board grid nodes, <=500,000 edge tests, <=8,000,000 obstacle comparisons, <=300,000 total Dijkstra expansions. Exact numeric bounds avoid unbounded input; invalid geometry, impossible route or exhausted budget raises RouteError. Approximate cost uses 1000 for orthogonal unit / 1414 for diagonal unit; clearance geometry itself exact integer arithmetic. Input does not validate every existing pad/copper clearance or complete design rules; final KiCad DRC checks the actual full board, not just new centerline geometry.

## Verification

Python 3.12.16, `python -m unittest -v test_route_net.py`. 14/14 synthetic tests pass, including 1,000 random deterministic exact rational reference checks for segment distances, independent candidate connectivity/clearance oracle, off-grid multi-terminal, rectangle and track detour, odd-width diagonal clearance, impossible wall, exact tangent/blocked terminal/out-of-board and input budget failures. Synthetic suite ~0.23s locally; no actual board speed/DRC result. One real dual 3.3V LED board previously had four accepted nets and GND DRC failure after Qwen routing, then invalid JSON in one repair; this separate conventional algorithm may be useful for the geometric fallback, but actual root KiCad DRC/accepted-work/time comparison remains pending. No Qwen credit or general performance claim.
