# Copyright (c) 2026 Interchouette-ITC
# SPDX-License-Identifier: BUSL-1.1

.PHONY: test-release release-check release-tag release-tag-verify

test-release:
	node --test make/release/release.test.mjs

release-check:
	@bash make/release/release-check.sh

release-tag:
	@bash make/release/release-tag.sh create

release-tag-verify:
	@bash make/release/release-tag.sh verify
