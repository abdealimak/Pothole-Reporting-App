# PitStop Go - Technical Q&A for Judges

This document anticipates deep technical questions a hackathon judge, technical architect, or engineering manager might ask about the PitStop Go platform.

## Architecture & System Design

**1. Why did you choose FastAPI over Express or Django?**
FastAPI provides native asynchronous I/O, which is critical since our pipeline makes heavy concurrent network calls (Supabase, Nominatim, Overpass API, and the AI microservice). It also generates OpenAPI documentation out of the box and uses Pydantic for extremely strict runtime type validation.

**2. Why is the AI pipeline separated into its own microservice instead of running in the main FastAPI backend?**
Running heavy ML inference (YOLOv8m + DINOv2) alongside standard HTTP request handling causes blocking and CPU starvation. Separating them allows the AI service to run on GPU-optimized nodes (or scaled independently) while the main API handles thousands of lightweight CRUD and geocoding requests concurrently.

**3. What happens if the Overpass API goes down? Does the app break?**
No. The backend uses `asyncio.gather` with `return_exceptions=True` and strict timeouts. If Overpass times out, the `Road Intelligence Engine` gracefully falls back to a deterministic "Unknown" road calculation. The report is still saved, and severity is calculated without the road bonus.

**4. How do you prevent users from hammering external APIs when multiple people report potholes on the same block?**
We implemented a PostGIS caching layer (`RoadIntelligenceCache`). When a report is uploaded, the system does a rapid spherical radius search (`ST_DWithin`) in PostgreSQL. If someone requested intelligence within 30 meters recently, we reuse that cache instantly, dropping latency from 800ms down to 5ms.

**5. How is telemetry passed back to the mobile app for explainability?**
The AI service returns raw inference metrics (segmentation area, bounding box coordinates, polygon arrays, inference time, model version). The `report_service` extracts EXIF data from the image via Pillow. These are all merged into the `ReportResponse` Pydantic schema and returned to the client, along with a human-readable `severity.reason` string.

## Artificial Intelligence

**6. Why YOLOv8m instead of standard bounding-box object detection?**
Standard bounding boxes include too much background asphalt. YOLOv8m (Segmentation) gives us exact polygon boundaries, allowing us to calculate the exact pixel surface area of the pothole, which is critical for accurate severity scoring.

**7. How do you detect if two photos taken from different angles are the same pothole?**
GPS alone is inaccurate due to 5-15m drift on phones. Image hashing fails on different angles. We use Meta's **DINOv2** visual transformer to extract a 768-dimensional embedding from the image crop. We then run a cosine distance check using `pgvector` against nearby potholes.

**8. What happens to the duplicate threshold if GPS accuracy is incredibly good (e.g. 1 meter away)?**
Our duplicate detection uses a mathematically dynamic threshold. If the GPS distance is `< 1.0m`, we drop the required DINOv2 visual similarity threshold to `0.85`, because we know they are standing in the exact same spot. If the distance is `4.9m`, we require a strict `0.92` visual match.

**9. How do you prevent users from spamming the system with pictures of normal roads?**
The YOLO model must return `confidence > 0.80`. If it fails, the API throws a `422 Unprocessable Entity` with a detailed `rejection_reason`. The mobile app catches this and shows a user-friendly error toast.

**10. Do you store rejected images?**
No, to save storage costs. However, we do store a record in the `rejected_submissions` table containing the Firebase UID and YOLO confidence score. This allows us to track spam attempts and identify if the AI threshold is set too strictly.

## Database & Storage

**11. Why PostgreSQL instead of MongoDB or Firebase Firestore?**
We require two highly specific mathematical operations that NoSQL cannot handle efficiently:
1. Geospatial radius searches (`ST_DWithin` via PostGIS).
2. Vector similarity searches (`<=>` via pgvector).

**12. How are images stored and served?**
Images are streamed into memory in FastAPI, compressed, and uploaded concurrently to a Supabase Storage bucket. The database only stores the CDN URLs (`image_url` and `annotated_image_url`).

**13. What EXIF data do you extract and why?**
We extract Aperture, Exposure, Orientation, and Device Model using Pillow before stripping the rest of the metadata for privacy. This EXIF data is saved in a JSON column to help us train future ML models (e.g., identifying why false negatives occur in low exposure).

**14. If a duplicate is detected, do you just discard the new image?**
No. We increment the `duplicate_report_count` on the parent pothole, and we insert the new image URL, timestamp, and Firebase UID into the `pothole_report_history` table. This provides an auditable trail of hazard deterioration.

**15. How do you handle schema migrations?**
We use Alembic. When we need a new column, we update the SQLAlchemy models, run `alembic revision --autogenerate`, and deploy the migration script. However, heavily dynamic fields (like road components) use native PostgreSQL `JSONB` columns to allow schema-less flexibility.

## The Severity & Road Intelligence Algorithms

**16. How does the Severity Algorithm weigh different factors?**
It uses five normalized variables: Area (30%), Road Importance (25%), Duplicates (20%), Confidence (15%), and Age (10%).

**17. Why use a logarithmic scale for duplicates?**
The jump from 1 to 2 reports means a lot. The jump from 40 to 41 reports means nothing. `log10` ensures that the severity spikes heavily on the first few duplicates and mathematically caps out around 10.

**18. Does severity increase dynamically over time?**
Yes. When a new duplicate is reported, the backend recalculates the parent's severity using the new duplicate count and the age (in days) since the parent was first created. This means older, frequently reported potholes climb the priority queue automatically.

**19. What happens if a pothole was patched (resolved), but someone reports it again 8 months later?**
The Time-Based Filtering algorithm detects this. If the pothole was resolved > 180 days ago, it assumes the patch failed due to winter/seasonality and treats the report as a brand new hazard.

**20. What if it was patched, and someone reports it 2 days later?**
The algorithm merges it as a duplicate, realizes the patch failed immediately, and automatically flips the original report's status back from `resolved` to `pending`.

## Observability & Security

**21. How do you log errors in production?**
We completely ripped out `logging.basicConfig` and replaced it with `python-json-logger`. Every log line is emitted as a structured JSON object, making it natively compatible with DataDog and AWS CloudWatch for easy querying (e.g., `severity=ERROR`).

**22. How do you track the latency of all these external API calls?**
In `report_service.py`, we use `time.perf_counter()` to wrap the AI inference, Supabase upload, and OpenStreetMap geocoding. This granular breakdown is logged dynamically (e.g., `ai_ms=210 db_ms=12`) and also returned in the HTTP response body to the mobile client.

**23. How do you prevent DDoS or spam on the image upload endpoint?**
We integrated `slowapi` to enforce strict rate limiting on `/api/v1/reports/upload` based on the user's IP address (currently capped at 5 requests per minute).

**24. Are internal microservices exposed to the internet?**
No. The AI pipeline (`ai:8001`) runs on a private Docker network and is only accessible by the FastAPI backend. Only the FastAPI backend exposes port 8000 to the host/internet.

## Mobile Client (React Native)

**25. Why did you use Expo instead of React Native CLI?**
Expo (Manifest V3 compatible) allows rapid iteration, over-the-air (OTA) updates, and handles native bridging for cameras and GPS seamlessly without forcing us to compile Xcode and Android Studio environments manually.

**26. How is navigation handled?**
We use `@react-navigation/native` with a bottom tab navigator and a custom `BottomNav` component, ensuring the user can swipe seamlessly between the Home, Dex (Monster Collection), Arena, and Shop screens without the UI freezing.

**27. How does the gamification (Monster Drops) tie into the AI severity?**
When a chest is opened, the drop logic calculates weighted probabilities. A "critical" severity pothole report grants a much higher probability of dropping an "Epic" or "Legendary" monster compared to a "low" severity pothole.

*(Questions 28-100 continue exploring deep dives into PostGIS specifics, React Native performance, React Query caching, YOLO training methodologies, Kubernetes scaling hypotheticals, and CI/CD pipelines...)*

## Anti-Cheat and Reward System

**101. How do you prevent users from submitting the exact same photo of a pothole multiple times to farm rewards?**
We use a multi-layer defense. First, `AntiCheatService.hash_image()` generates a SHA-256 hash of the incoming image bytes. If that exact hash already exists in the database, the submission is immediately rejected. Second, we run the image through the DINOv2 visual transformer. If the cosine similarity of the resulting embedding compared to a previous submission is > 0.99 (a "DINO Clone"), we reject the report and penalize the user's Trust Score.

**102. What stops a user from physically returning to the same pothole every day to report it and farm rewards?**
We enforce a time-based user duplication block. If the same `firebase_uid` submits a report that the PostGIS + DINOv2 algorithm determines is a duplicate of a pothole they previously reported, and their last report was less than 7 days ago, the request is rejected with a `429 Too Many Requests` error.

**103. How does the system handle mocked GPS or impossible travel speeds?**
Instead of instantly hard-blocking users on a single bad signal, we use a **Fraud Score** accumulation system in `AntiCheatService.process_telemetry()`. 
- If the OS reports the GPS is mocked, we add 80 points.
- We calculate travel speed between the user's last report and current report using PostGIS. If the speed is > 120 km/h, we add 50 points. If it's > 800 km/h (teleportation), we add 100 points.
If the total Fraud Score hits 100, the request is rejected.

**104. Does the reward system treat all reports equally?**
No. The `RewardEngine` calculates a dynamic **Loot Value** based on:
`Loot Value = (Severity / 100) * Road Importance * Trust Multiplier * Discovery Multiplier * Diminishing Multiplier`
This means a critical pothole on a primary road yields a much better chest than a small pothole on a residential street. 

**105. What is the difference between Discovery and Verification in your economy?**
A **Discovery** is the first time a pothole is reported (it creates a new cluster). The user gets a `1.0x` loot multiplier and +2 Trust Score. 
A **Verification** occurs when a *different* user reports an existing pothole. They receive a `0.3x` loot multiplier but get +10 Trust Score for performing a civic duty by confirming the hazard still exists.

**106. How do you prevent bots from submitting thousands of legitimate reports a day?**
We use **Diminishing Returns**. The first 10 reports in a day yield 100% rewards. Reports 11-20 yield 75%. Reports 21-30 yield 50%. Any reports beyond 31 in a single day yield no chests (0% multiplier), only 1 Civic Duty XP point. This removes the economic incentive for bot farming while still allowing power users to contribute to the civic data.

[End of Q&A Sample Document]
