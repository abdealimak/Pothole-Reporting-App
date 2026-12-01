# PitStop Go - Algorithm Documentation

This document explains the core mathematical calculations and logical algorithms used within the backend microservices.

## 1. Severity Algorithm

The severity engine calculates a standardized `0-100` score indicating the urgency of a pothole repair.

### Weights (Configurable via ENV)
*   **Area:** 30%
*   **Road Importance:** 25%
*   **Duplicates:** 20%
*   **AI Confidence:** 15%
*   **Age of Report:** 10%

### Calculation Breakdown

Each component is normalized mathematically to a `[0.0, 1.0]` scale before the weights are applied.

1.  **Area Score** (Linear Cap)
    *   Formula: `min(pixel_area / 80,000, 1.0)`
    *   *Logic:* A YOLOv8m bounding box mask area is measured in pixels. Anything over 80,000 pixels on a standard 640x640 frame represents a massive crater and receives a maximum score.

2.  **Road Importance** (Engine Passed)
    *   Formula: `road_importance_score / 100.0`
    *   *Logic:* Directly passed from the Road Intelligence Engine.

3.  **Duplicate Score** (Logarithmic Scale)
    *   Formula: `min(log10(duplicate_count) / log10(10), 1.0)`
    *   *Logic:* The first report equals 0. The difference between 1 and 2 reports is huge, but the difference between 40 and 41 is negligible. The logarithmic scale caps out at 10 duplicates.

4.  **Confidence Score** (Direct)
    *   Formula: `yolo_confidence`
    *   *Logic:* A highly confident AI prediction slightly boosts severity, acting as a reliability multiplier.

5.  **Age Score** (Linear Cap with Resolution Override)
    *   Formula: `min(days_since_first_report / 30.0, 1.0)`
    *   *Override:* If `status == "resolved"`, age score is forced to `0.0`.
    *   *Logic:* Unresolved potholes gain severity points automatically for 30 days.

**Final Calculation:**
```python
raw_score = (area * 30) + (road * 25) + (conf * 15) + (dup * 20) + (age * 10)
final_score = round(max(0.0, min(raw_score, 100.0)), 2)
```

## 2. Advanced Duplicate Detection

Detecting whether two submitted photos represent the *same* physical pothole is challenging because GPS accuracy on mobile phones drifts by 5-15 meters, and camera angles vary wildly. 

The backend uses a **Multi-Stage Geospatial Vector Intersect**.

### Stage 1: PostGIS Radius Search
A query is fired using spherical geometry to locate all pending and historically resolved potholes within a **5-meter radius** of the submitted coordinates using `ST_DWithin`. 

### Stage 2: DINOv2 Cosine Similarity
Using the Meta DINOv2 visual transformer, the new image and cached images are converted to 768-dimensional embeddings. `pgvector` calculates the cosine distance between the vectors.

### Stage 3: Distance-Adjusted Dynamic Thresholds
Because GPS and visual similarity both carry margins of error, the algorithm adjusts mathematically:
*   If `GPS Distance < 1.0m` -> Require `0.85` cosine similarity. (You are standing exactly where the last person stood, so the visual can be slightly more distorted).
*   If `GPS Distance < 3.0m` -> Require `0.88` cosine similarity.
*   Default threshold -> Require `0.92` strict visual match.

### Stage 4: Smart Reopening (Time-Based Filtering)
If a duplicate match is found, but the matched pothole was marked as `resolved`:
*   **> 180 Days Ago:** The road likely broke again in a new way due to seasonal weather. The system intentionally drops the match and treats the submission as a **brand new pothole**.
*   **< 180 Days Ago:** The previous patch failed. The system merges the duplicate and automatically flips the original report's status back to `pending`.

## 3. Road Intelligence Engine

A standalone module that utilizes OpenStreetMap (Nominatim and Overpass API) to dynamically calculate how critical a stretch of road is to local infrastructure.

### The Overpass Query
The engine queries a 200m radius using the Overpass interpreter to locate:
1.  **Nodes:** `amenity~hospital|school|police`
2.  **Nodes:** `public_transport`
3.  **Nodes:** `highway~traffic_signals|crossing`
4.  **Ways:** `highway=*` (to extract lanes, speed limit, surface, bridge)

### The Component Scoring
1.  **Road Class (35%)**: Maps OSM tags like `primary` (80 pts) or `residential` (25 pts).
2.  **Lanes (15%)**: `min((lanes / 4) * 100, 100)`
3.  **Speed Limit (10%)**: `min((speed / 100) * 100, 100)`
4.  **Critical Infrastructure (10%)**: 33 points awarded for every hospital, school, or emergency service within 200m, capped at 100.
5.  **Transit (5%)**: 50 points per nearby bus or metro stop.
6.  **Safety (5%)**: 50 points per nearby traffic light or crosswalk.

All components are weighted and summed to produce the final `road_importance_score`. The engine also automatically generates an `explanation` array (e.g., `["4 lanes detected", "Hospital within 200m"]`) for the frontend UI.

## 4. Anti-Cheat & Fraud Scoring

To prevent abuse without unfairly blocking legitimate users on poor GPS signals, the system accumulates a **Fraud Score**. If the score hits `100.0`, the request is rejected.

### Fraud Score Accumulation:
- **Mocked GPS (`+80.0`)**: If the mobile OS reports the location was injected via developer tools.
- **High Speed (`+50.0`)**: If the user traveled > 120 km/h between their last report and this one (calculated via `ST_Distance`).
- **Teleportation (`+100.0`)**: If the user traveled > 800 km/h (instant rejection).

### DINOv2 Clone Cheat:
If the duplicate detection system finds a previously uploaded pothole with a visual cosine similarity `> 0.99`, it is mathematically impossible to be a new photo (it is the exact same image). The report is rejected, and the user's Trust Score is slashed by 50 points.

## 5. Reward Engine & Economy

The reward engine calculates a **Loot Value (LV)** which dictates the rarity of the dropped chest (Common, Rare, Epic, Legendary).

`LV = (Severity / 100) * Road Importance * Trust Multiplier * Discovery Multiplier * Diminishing Multiplier`

### Multipliers:
1. **Trust Multiplier**:
   - Trust > 800: `1.5x`
   - Trust < 300: `0.5x`
   - Default: `1.0x`
2. **Discovery vs Verification**:
   - **Discovery** (First report of a pothole): `1.0x` (+2 Trust)
   - **Verification** (Different user confirming pothole): `0.3x` (+10 Trust for civic verification)
3. **Diminishing Returns** (Anti-Bot):
   - Reports 1–10/day: `1.0x`
   - Reports 11–20/day: `0.75x`
   - Reports 21–30/day: `0.50x`
   - Reports 31+/day: `0.0x` (XP only, no chests)

### Chest Rarity Logic:
The backend rolls a random float against probability brackets shifted dynamically by the Loot Value. For an LV > 1.2, Legendary chances spike to 10%, while an LV < 0.2 reduces it to 0%.
