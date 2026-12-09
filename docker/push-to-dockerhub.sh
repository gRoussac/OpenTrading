#!/usr/bin/env bash
# Copyright (c) 2026 Interchouette-ITC
# SPDX-License-Identifier: BUSL-1.1

set -euo pipefail

REGISTRY="${REGISTRY:-interchouette}"
IMAGE_NAME="${IMAGE_NAME:-open-trading}"
TAG="${1:-latest}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

cd "${REPO_ROOT}"

echo "==> Building ${REGISTRY}/${IMAGE_NAME}:${TAG}"
make docker-build TAG="${TAG}" REGISTRY="${REGISTRY}" IMAGE_NAME="${IMAGE_NAME}"

echo "==> Logging in to Docker Hub (skip if already logged in)"
docker login || { echo "Docker login failed"; exit 1; }

image="${REGISTRY}/${IMAGE_NAME}:${TAG}"
echo "==> Pushing ${image}"
docker push "${image}"

echo "==> Done. Pushed ${image}"
