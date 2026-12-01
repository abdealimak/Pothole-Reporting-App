#!/bin/bash
set -e

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_ROOT"

echo "========================================"
echo "PitStop Go - Production Setup Script"
echo "========================================"

echo "1. Checking dependencies..."
if ! command -v docker &> /dev/null; then
    echo "ERROR: Docker is not installed. Please install Docker Desktop: https://www.docker.com/products/docker-desktop"
    exit 1
fi
if ! command -v docker-compose &> /dev/null && ! docker compose version &> /dev/null; then
    echo "ERROR: docker-compose is not installed."
    exit 1
fi
if ! command -v python3 &> /dev/null; then
    echo "ERROR: Python 3 is not installed."
    exit 1
fi

echo "2. Setting up environment variables..."
if [ ! -f backend/.env ]; then
    cp backend/.env.example backend/.env
    echo "Created backend/.env from template."
    echo "ACTION REQUIRED: You must edit backend/.env and add your Supabase and Firebase secrets before starting!"
else
    echo "backend/.env already exists."
fi

echo "3. Downloading AI Models..."
python3 ai/scripts/download_models.py

echo "4. Building Docker containers..."
# Use docker-compose or docker compose
if command -v docker-compose &> /dev/null; then
    docker-compose build
else
    docker compose build
fi

echo "========================================"
echo "Setup Complete!"
echo "Please edit backend/.env with your secrets."
echo "Then run ./scripts/start.sh to launch the platform."
echo "========================================"
