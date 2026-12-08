# Copyright (c) 2026 Interchouette-ITC
# SPDX-License-Identifier: BUSL-1.1

include make/quality/audit.mk
include make/quality/coverage.mk
include make/quality/doc.mk

format:
	cd backend && cargo fmt

format-check:
	cd backend && cargo fmt --all -- --check

format-check-wasm:
	cd wasm && cargo fmt --all -- --check

format-check-tauri:
	cd desktop/tauri/src-tauri && cargo fmt --all -- --check

CLIPPY_FLAGS = -D warnings -D clippy::all -D clippy::pedantic -D clippy::nursery
MSRV ?= $(shell awk '/^\[workspace\.package\]/{found=1; next} found && /^rust-version = /{gsub(/"/, "", $$3); print $$3; exit}' backend/Cargo.toml)

clippy: clippy-backend clippy-wasm

clippy-backend:
	cd backend && cargo clippy --workspace --all-targets --locked -- $(CLIPPY_FLAGS)

clippy-wasm:
	cd wasm && cargo clippy --target wasm32-unknown-unknown --locked -- $(CLIPPY_FLAGS)

check-wasm:
	cd wasm && cargo check --target wasm32-unknown-unknown --locked

test-wasm:
	cd wasm && cargo test --locked

doc-wasm:
	cd wasm && RUSTDOCFLAGS="-D warnings" cargo doc --target wasm32-unknown-unknown --no-deps --locked

ci-wasm: format-check-wasm check-wasm clippy-wasm test-wasm doc-wasm

check-tauri:
	cd desktop/tauri/src-tauri && cargo check --all-targets --locked

clippy-tauri:
	cd desktop/tauri/src-tauri && cargo clippy --all-targets --locked -- -D warnings

test-tauri:
	cd desktop/tauri/src-tauri && cargo test --locked

doc-tauri:
	cd desktop/tauri/src-tauri && RUSTDOCFLAGS="-D warnings" cargo doc --no-deps --locked

ci-tauri: format-check-tauri check-tauri clippy-tauri test-tauri doc-tauri

msrv:
	cd backend && cargo +$(MSRV) check --workspace --all-targets --locked

lint-frontend:
	cd frontend && npm run lint:api && npm run lint:www

lint: format clippy lint-frontend

check-license-headers:
	node legal/check-license-headers.mjs

test-license-headers:
	node --test legal/license-header-lib.test.mjs

test-docs:
	node --test make/docs/docs.test.mjs

apply-license-headers:
	node legal/apply-license-headers.mjs

check-lint: format
	cd backend && cargo clippy --workspace --all-targets --fix --allow-dirty --allow-staged -- $(CLIPPY_FLAGS)
	cd wasm && cargo clippy --target wasm32-unknown-unknown --fix --allow-dirty --allow-staged -- $(CLIPPY_FLAGS)

check:
	cd backend && cargo check --workspace --all-targets --locked

.PHONY: format-check format-check-wasm format-check-tauri check-wasm test-wasm doc-wasm ci-wasm \
	check-tauri clippy-tauri test-tauri doc-tauri ci-tauri msrv test-license-headers test-docs
