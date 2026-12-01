# PitStop Go - System Architecture

This document provides a comprehensive overview of the PitStop Go architecture, request lifecycle, and data flows.

## 1. Overall Architecture

The PitStop Go platform is designed as an AI-powered, geographically-aware microservices architecture. It leverages mobile telemetry, edge AI models, and real-time geospatial intelligence to classify and track road hazards.

```mermaid
graph TD
    %% Mobile Client
    Mobile[React Native Mobile App]
    
    %% Gateway/Auth
    Firebase[Firebase Authentication]
    
    %% Backend Services (FastAPI)
    subgraph Backend [FastAPI Backend]
        API[API Gateway & Router]
        ReportSvc[Report Service]
        RoadIntel[Road Intelligence Engine]
        SeveritySvc[Severity Engine]
    end
    
    %% AI Pipeline (FastAPI)
    subgraph AI [AI Pipeline]
        YOLO[YOLOv8m Segmentation]
        DINO[DINOv2 Embeddings]
    end
    
    %% External Services
    Nominatim[OSM Nominatim]
    Overpass[OSM Overpass API]
    
    %% Storage
    Supabase[Supabase Object Storage]
    
    subgraph Database [PostgreSQL + Extensions]
        PG[PostgreSQL Core]
        PostGIS[PostGIS GeoSpatial]
        pgvector[pgvector Embeddings]
    end
    
    %% Connections
    Mobile -->|Uploads Image & Telemetry| API
    Mobile <-->|Auth Tokens| Firebase
    API --> ReportSvc
    
    ReportSvc -->|Image Bytes| AI
    AI -->|BBox, Mask, Embeddings| ReportSvc
    
    ReportSvc -->|GPS Coords| RoadIntel
    RoadIntel -->|Reverse Geocode| Nominatim
    RoadIntel -->|200m POI Search| Overpass
    RoadIntel <-->|Cache Lookups| PostGIS
    
    ReportSvc -->|Metrics| SeveritySvc
    
    ReportSvc -->|Store Images| Supabase
    ReportSvc -->|Persist Report & Telemetry| PG
    ReportSvc <-->|Duplicate Check| pgvector
```

## 2. Request Lifecycle: Pothole Submission

When a user snaps a photo of a pothole, the mobile app sends a multipart form-data request to `/api/v1/reports/upload`. 

```mermaid
sequenceDiagram
    participant Client as React Native App
    participant API as FastAPI Backend
    participant AI as AI Service
    participant OSM as Overpass/Nominatim
    participant DB as PostgreSQL (PostGIS)
    participant Storage as Supabase

    Client->>API: POST /upload (Image, GPS, Time)
    activate API
    
    API->>API: Rate Limit Check (SlowAPI)
    API->>API: Extract EXIF Metadata (Pillow)
    
    API->>AI: POST /analyze (Image bytes)
    activate AI
    AI-->>API: YOLO Segment + DINOv2 Embedding
    deactivate AI
    
    alt Confidence < Threshold
        API-->>Client: 422 Unprocessable Entity
    else
        par Upload to Storage
            API->>Storage: Upload Original
            API->>Storage: Upload Annotated
        and Road Intelligence
            API->>DB: Check Road Cache
            alt Cache Miss
                API->>OSM: Fetch Road Context
                OSM-->>API: POIs, Lanes, Speed
                API->>DB: Save to Cache
            end
        end
        
        API->>DB: Vector Search (DINOv2) + Geo Search (PostGIS)
        
        API->>API: Run Anti-Cheat (Fraud Score + DINO Clone Check)
        alt Fraud Score >= 100
            API-->>Client: 403 Forbidden (Cheat Detected)
        else
            alt Is Duplicate
                API->>API: Recalculate Parent Severity
                API->>DB: Update Parent & Insert History
                API->>API: Process Reward (Verification Multiplier)
            else Is New
                API->>API: Calculate Severity
                API->>DB: Insert New Report
                API->>API: Process Reward (Discovery Multiplier)
            end
        end
        
        API-->>Client: 201 Created (Detailed Telemetry)
    end
    deactivate API
```

## 3. Core Services & Components

### The FastAPI Backend
- **Report Service**: Orchestrates the pipeline concurrently using `asyncio.gather`. Handles graceful degradation if external services time out.
- **Anti-Cheat Engine**: Computes Fraud Scores based on impossible telemetry (teleportation, high speed, mocked GPS) and rejects DINOv2 visual clones (`similarity > 0.99`).
- **Reward Engine**: Issues randomized chests based on a dynamic Loot Value incorporating diminishing returns to prevent automated bot farming.
- **Road Intelligence Engine**: Queries OpenStreetMap via Overpass API to determine real-world road importance. Caches responses using PostGIS to prevent redundant network calls.
- **Severity Service**: A pure, stateless mathematical engine that weights area, road importance, AI confidence, duplicate counts, and age to output a normalized 0-100 score.

### The AI Pipeline
- **YOLOv8m Segmentation**: A medium-sized state-of-the-art segmentation model trained specifically on potholes. Returns precise polygon masks, bounding boxes, and confidence scores.
- **DINOv2 Embeddings**: Meta's self-supervised vision transformer. It encodes the cropped pothole image into a 768-dimensional vector, allowing the backend to track distinct potholes visually regardless of lighting or angle changes.

### Storage & Database
- **Supabase Storage**: Acts as an S3-compatible CDN for fast image retrieval.
- **PostgreSQL**: The single source of truth for relationships.
- **PostGIS**: A Postgres extension that allows spherical geometry calculations (e.g., `ST_DWithin` to find reports within 5 meters).
- **pgvector**: A Postgres extension for executing rapid cosine similarity math on DINOv2 embeddings directly in SQL.

## 4. Database Schema Relationships

```mermaid
erDiagram
    POTHOLE_REPORT ||--o{ POTHOLE_REPORT_HISTORY : "tracks duplicates"
    POTHOLE_REPORT {
        UUID id PK
        String firebase_uid
        String image_url
        Geography location
        Float yolo_confidence
        JSON segmentation_mask
        Vector embedding
        Int duplicate_report_count
        Float severity_score
        String status
    }
    
    POTHOLE_REPORT_HISTORY {
        UUID id PK
        UUID parent_report_id FK
        String image_url
        DateTime captured_at
    }
    
    ROAD_INTELLIGENCE_CACHE {
        UUID id PK
        Geography location
        Float importance_score
        JSON components
    }
    
    REJECTED_SUBMISSION {
        UUID id PK
        String rejection_reason
        Float yolo_confidence
    }
    
    USER_STATS {
        String firebase_uid PK
        Int trust_score
        Int daily_reports_count
        DateTime last_report_at
        Geography last_report_location
    }
    
    ANTI_CHEAT_EVENT {
        UUID id PK
        String firebase_uid
        String event_type
        Float fraud_score_impact
    }
    
    REWARD_HISTORY {
        UUID id PK
        String firebase_uid
        Boolean is_discovery
        String chest_tier
        Int loot_value
    }
```

## 5. Resilience Strategies

### Caching Strategy
The **Road Intelligence Engine** queries external APIs (Nominatim, Overpass). Because multiple potholes often exist on the same street block, making an API call per pothole would cause rate-limiting. 
- **Implementation**: The backend caches intelligence scores in `road_intelligence_cache`.
- **Lookup**: Before hitting OSM, the backend runs a PostGIS `ST_DWithin` query to check if a cached lookup exists within a 30-meter radius. If yes, it bypasses the network entirely, resulting in sub-millisecond latencies.

### Fallback Behavior
Network requests to external APIs (AI, Nominatim, Overpass) use explicit `httpx` timeouts (e.g., 5-10 seconds).
- **Road Intelligence Failure**: If Overpass or Nominatim times out, the `asyncio.gather` catches the exception. The engine gracefully falls back to a deterministic "Unknown" road calculation (assigning a low default severity) rather than crashing or rejecting the user's report.
- **AI Failure**: If the internal AI microservice is unreachable, the API returns a structured HTTP 503 rather than a generic 500 error, allowing the mobile client to show a "Service temporarily down, please try again" toast.
