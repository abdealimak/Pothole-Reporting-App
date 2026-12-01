#!/bin/bash
set -e

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_ROOT"

echo "Starting PitStop Go Platform..."
if command -v docker-compose &> /dev/null; then
    docker-compose up -d
else
    docker compose up -d
fi
echo "Backend API is running at http://localhost:8000"
echo "AI Service is running internally at port 8001"
echo "PostgreSQL is running on port 5432"
echo "To view logs, run: docker-compose logs -f"
