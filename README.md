# PitStop Go

PitStop Go is an AI-powered, gamified mobile application for crowdsourcing road hazard reporting (specifically potholes). Citizens earn rewards, collect monsters, and level up by reporting real road issues, while municipal governments receive severity-scored, duplicate-filtered hazard data to prioritize road repairs.

## Main Features

- **Gamified Reporting:** Users scan road hazards, earn City Points, unlock chests, and collect monsters across rarity tiers (`Common`, `Rare`, `Epic`, `Legendary`) in the Monster Dex and Shop.
- **AI-Powered Pothole Detection & Segmentation:**
  - **YOLOv11-seg** (`ai/detector.py`) detects potholes and extracts segmentation masks, calculating pixel area via the Shoelace formula.
  - **DINOv2** (`ai/embedder.py`, `facebook/dinov2-base`) generates semantic image embeddings for every submission.
- **Smart Duplicate Detection:** Combines **PostGIS** geospatial radius filtering (`ST_DWithin`) and **pgvector** cosine similarity on DINOv2 embeddings (plus SHA-256 exact-match checks) to prevent duplicate spam.
- **Dynamic Severity Scoring:** Scores potholes (`0–100`) using AI confidence, segmentation pixel area, road importance (via OpenStreetMap Nominatim/Overpass), duplicate report count, and report age.
- **Civic Rewards Shop:** Users redeem earned City Points for digital passes, coupons, and in-game chests (`backend/app/routes/shop.py`).

## Technology Stack

- **Frontend (`frontend/`):** React Native, Expo SDK 54, TypeScript, React Navigation (Native Stack & Material Top Tabs), Firebase (`@react-native-firebase/app`, `auth`, `firestore`, `storage`), Expo Camera, Expo Location, Expo AV.
- **Backend (`backend/`):** Python 3.12, FastAPI, SQLAlchemy (async + `asyncpg`), GeoAlchemy2, SlowAPI rate limiting, Firebase Admin SDK, Supabase Storage.
- **AI Microservice (`ai/`):** Python 3.12, FastAPI, Ultralytics YOLO, PyTorch (CPU by default, CUDA if available), Hugging Face Transformers (DINOv2).
- **Database (`database/`):** PostgreSQL 16 with **pgvector** and **PostGIS 3**.
- **Infrastructure:** Docker & Docker Compose.

## High-Level Architecture

1. The mobile app (`frontend/`) captures a pothole photo with GPS coordinates and authenticates via Firebase.
2. The FastAPI backend (`backend/`) validates the upload, checks rate limits and anti-cheat signals, and forwards the image to the internal AI microservice (`ai/`).
3. The AI service runs YOLOv11-seg detection/segmentation and DINOv2 embedding extraction, returning detection metadata and the embedding vector.
4. The backend queries PostgreSQL (`database/`) using PostGIS (`ST_DWithin`) and `pgvector` cosine distance to detect duplicates, enriches road context via OpenStreetMap, computes the severity score, uploads images to Supabase Storage, and persists the report and user rewards.

For deeper technical details, see:
- [Architecture Overview](docs/ARCHITECTURE.md)
- [Algorithm & Scoring Details](docs/ALGORITHM.md)
- [Judge Q&A](docs/JUDGE_QNA.md)

## Repository Structure

```text
PitStopGo/
├── frontend/                   # React Native (Expo SDK 54) mobile app
│   ├── src/
│   │   ├── components/         # Reusable UI components (e.g., BottomNav)
│   │   ├── config/             # Firebase & monster definitions
│   │   ├── hooks/              # Custom React hooks (useTeamColor, useUIFx)
│   │   ├── screens/            # Application screens (Home, Scan, Dex, Shop, Arena, Auth)
│   │   └── utils/              # Audio manager and auth error helpers
│   ├── assets/                 # Images, fonts, sounds, and videos
│   ├── android/                # Native Android project
│   ├── scripts/                # Frontend utility scripts (generate_sounds.py)
│   ├── App.tsx                 # App entry & navigation setup
│   ├── index.ts                # Expo root registration
│   ├── app.json                # Expo configuration
│   ├── eas.json                # EAS Build configuration
│   ├── package.json
│   └── tsconfig.json
├── backend/                    # FastAPI core backend service
│   ├── app/
│   │   ├── config/             # Settings, database, security/rate-limiter
│   │   ├── middlewares/        # Firebase authentication middleware
│   │   ├── models/             # SQLAlchemy & GeoAlchemy2 ORM models
│   │   ├── repositories/       # Data access layer
│   │   ├── routes/             # API routes (/health, /api/v1/reports, /api/v1/shop)
│   │   ├── schemas/            # Pydantic request/response schemas
│   │   ├── services/           # Business logic (severity, anti-cheat, geocoding, rewards, shop, storage)
│   │   ├── utils/              # Shared backend utilities
│   │   └── main.py             # FastAPI app factory
│   ├── scripts/                # Backend scripts (seed_shop.py)
│   ├── tests/                  # Unit and integration tests
│   ├── .env.example            # Backend environment variable template
│   ├── requirements.txt
│   └── Dockerfile
├── ai/                         # Standalone AI inference microservice
│   ├── models/                 # Trained model weights (pothole.pt)
│   ├── scripts/                # Model download script (download_models.py)
│   ├── tests/                  # Model verification script (test_model.py)
│   ├── detector.py             # YOLOv11-seg pothole detector
│   ├── embedder.py             # DINOv2 image embedder
│   ├── main.py                 # AI FastAPI server (/health, /analyze)
│   ├── schemas.py              # Inference response schemas
│   ├── requirements.txt
│   └── Dockerfile
├── database/                   # PostgreSQL + pgvector + PostGIS setup
│   ├── migrations/             # Database migrations
│   └── Dockerfile
├── scripts/                    # Project-level Docker orchestration scripts
│   ├── setup.sh
│   ├── start.sh
│   ├── stop.sh
│   └── reset.sh
├── docs/                       # Architecture, algorithm, and Q&A documentation
├── logs/                       # Local runtime logs (git-ignored)
├── docker-compose.yml          # Multi-service orchestration (db, backend, ai)
├── LICENSE
└── README.md
```

## Environment Configuration

1. **Backend (`backend/.env`):**
   Copy `backend/.env.example` to `backend/.env` and configure:
   - `DATABASE_URL` (overridden automatically in Docker Compose for the `db` service)
   - `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_BUCKET`
   - `FIREBASE_SERVICE_ACCOUNT_PATH` (default: `firebase-service-account.json` inside `backend/`)

2. **Firebase Credentials:**
   - Place your Firebase Admin service account JSON at `backend/firebase-service-account.json` (git-ignored).
   - Place your Android Firebase client config at `frontend/google-services.json` (referenced by `frontend/app.json`).

3. **AI Model Weights (`ai/models/pothole.pt`):**
   The trained YOLO pothole segmentation model (`~52 MB`) is excluded from standard Git tracking via `.gitignore`.
   - **Recommended:** Run `python3 ai/scripts/download_models.py` (automatically invoked by `./scripts/setup.sh`) to download `ai/models/pothole.pt`.
   - **Alternative (Git LFS):** If you prefer storing weights in Git, track `*.pt` with `git lfs track "*.pt"`.

## Setup & Running the Project

### Prerequisites

- Docker and Docker Compose
- Node.js & npm (for Expo frontend)
- Python 3.12+ (for local backend/AI development and model download script)

### 1. Run Backend, AI & Database via Docker (Recommended)

From the repository root:

```bash
# 1. Create backend/.env from template, download AI model, and build containers
./scripts/setup.sh

# 2. Populate backend/.env and backend/firebase-service-account.json, then start services
./scripts/start.sh
```

Services exposed:
- **Backend API:** `http://localhost:8000` (Swagger UI at `/docs`, ReDoc at `/redoc`)
- **AI Service:** `http://localhost:8001` (internal/health at `/health`)
- **PostgreSQL (PostGIS + pgvector):** `localhost:5432`

Optional management commands:
```bash
# Seed the shop rewards table
docker compose exec backend python scripts/seed_shop.py

# Stop all services
./scripts/stop.sh

# Reset database volume and containers
./scripts/reset.sh
```

### 2. Run Frontend (Expo / React Native)

```bash
cd frontend
npm install
npx expo start
```

Additional frontend scripts in `frontend/package.json`:
- `npm run android` — Build and run on Android (`expo run:android`)
- `npm run ios` — Build and run on iOS (`expo run:ios`)
- `npm run web` — Run web target (`expo start --web`)

### 3. Local Backend / AI Development (Without Docker)

**Backend:**
```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

**AI Service:**
```bash
cd ai
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
YOLO_MODEL_PATH=./models/pothole.pt uvicorn main:app --reload --port 8001
```

## Testing & Verification

- **AI Model Check:**
  ```bash
  python3 ai/tests/test_model.py
  ```
- **Backend Tests:**
  ```bash
  cd backend
  pytest
  ```
