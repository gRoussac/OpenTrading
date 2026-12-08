// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

//! HTTP API library crate for the `OpenTrading` Rust backend.
//!
//! Binary entrypoints live beside this library (`open-trading-api`). Shared
//! prompt helpers, optional screener gate, and small utilities are re-exported
//! here for the server binary and integration tests.
//!
//! Build rustdoc with `make doc` from the repository root.

/// Crate version string from `Cargo.toml`.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub mod prompt_normalize;
pub mod prompts;
pub mod screener;
pub mod utils;
