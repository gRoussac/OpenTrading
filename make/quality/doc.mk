# Copyright (c) 2026 Interchouette-ITC
# SPDX-License-Identifier: BUSL-1.1
#
# Rustdoc + TypeDoc → docs/api-{rust,nest,wasm}. TypeDoc via pinned npx.
# Pages staging → target/gh-pages (build output only). Templates in make/docs/.

DOC_RUST_OUT ?= docs/api-rust
DOC_NEST_OUT ?= docs/api-nest
DOC_WASM_OUT ?= docs/api-wasm
DOC_PAGES_OUT ?= target/gh-pages
DOC_TEMPLATES ?= make/docs
TYPEDOC_VERSION ?= 0.28.20
TYPEDOC ?= npx --yes typedoc@$(TYPEDOC_VERSION)

.PHONY: doc doc-rust doc-api-nest doc-api-wasm doc-pages doc-open doc-clean doc-check

doc-check: doc-rust

doc: doc-rust doc-api-nest doc-api-wasm
	@echo "docs/api-rust, docs/api-nest, docs/api-wasm updated - open docs/index.html"

doc-pages: doc
	rm -rf $(DOC_PAGES_OUT)
	mkdir -p $(DOC_PAGES_OUT)
	cp -a docs/index.html $(DOC_PAGES_OUT)/index.html
	cp -a $(DOC_RUST_OUT) $(DOC_NEST_OUT) $(DOC_WASM_OUT) $(DOC_PAGES_OUT)/
	cp $(DOC_TEMPLATES)/gh-pages-README.md $(DOC_PAGES_OUT)/README.md
	touch $(DOC_PAGES_OUT)/.nojekyll
	@echo "$(DOC_PAGES_OUT)/ ready for GitHub Pages"

doc-rust:
	cd backend && RUSTDOCFLAGS="-D warnings" cargo doc --workspace --no-deps --locked
	@test -d backend/target/doc || (echo "missing backend/target/doc"; exit 1)
	rm -rf $(DOC_RUST_OUT)
	mkdir -p $(DOC_RUST_OUT)
	cp -a backend/target/doc/. $(DOC_RUST_OUT)/
	cp $(DOC_TEMPLATES)/api-rust-index.html $(DOC_RUST_OUT)/index.html
	cp $(DOC_TEMPLATES)/api-rust-README.md $(DOC_RUST_OUT)/README.md
	touch $(DOC_RUST_OUT)/.nojekyll

doc-api-nest:
	@test -d frontend/node_modules || (echo "frontend/node_modules missing - run: cd frontend && npm ci" >&2; exit 1)
	rm -rf $(DOC_NEST_OUT)
	$(TYPEDOC) --options typedoc.nest.json
	cp $(DOC_TEMPLATES)/api-nest-README.md $(DOC_NEST_OUT)/README.md
	touch $(DOC_NEST_OUT)/.nojekyll

doc-api-wasm:
	rm -rf $(DOC_WASM_OUT)
	$(TYPEDOC) --options typedoc.wasm.json
	cp $(DOC_TEMPLATES)/api-wasm-README.md $(DOC_WASM_OUT)/README.md
	touch $(DOC_WASM_OUT)/.nojekyll

doc-open: doc
	@xdg-open docs/index.html 2>/dev/null \
		|| open docs/index.html 2>/dev/null \
		|| echo "Open docs/index.html in a browser"

doc-clean:
	rm -rf $(DOC_RUST_OUT) $(DOC_NEST_OUT) $(DOC_WASM_OUT) $(DOC_PAGES_OUT)
	mkdir -p $(DOC_RUST_OUT) $(DOC_NEST_OUT) $(DOC_WASM_OUT)
	cp $(DOC_TEMPLATES)/api-rust-README.md $(DOC_RUST_OUT)/README.md
	cp $(DOC_TEMPLATES)/api-nest-README.md $(DOC_NEST_OUT)/README.md
	cp $(DOC_TEMPLATES)/api-wasm-README.md $(DOC_WASM_OUT)/README.md
