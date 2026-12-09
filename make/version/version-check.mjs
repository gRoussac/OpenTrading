#!/usr/bin/env node
// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(`${root}/${path}`, "utf8");
const json = (path) => JSON.parse(read(path));
const sectionVersion = (path, section) => {
  const contents = read(path);
  const block = contents.match(new RegExp(`^\\[${section.replaceAll(".", "\\.")}\\]$([\\s\\S]*?)(?=^\\[|$(?![\\s\\S]))`, "m"));
  const version = block?.[1].match(/^version\s*=\s*"([^"]+)"\s*$/m)?.[1];
  if (!version) throw new Error(`Missing version in ${path} [${section}]`);
  return version;
};

const expected = sectionVersion("backend/Cargo.toml", "workspace.package");
const checks = [
  ["wasm/Cargo.toml", sectionVersion("wasm/Cargo.toml", "package")],
  ["desktop/tauri/src-tauri/Cargo.toml", sectionVersion("desktop/tauri/src-tauri/Cargo.toml", "package")],
  ["desktop/tauri/src-tauri/tauri.conf.json", json("desktop/tauri/src-tauri/tauri.conf.json").version],
];
const lockVersion = (path, name) => {
  const entries = read(path).split("[[package]]").filter((block) =>
    block.match(/^name = "([^"]+)"$/m)?.[1] === name && !/^source = /m.test(block),
  );
  if (entries.length !== 1) throw new Error(`${path}: expected exactly one local package ${name}`);
  return entries[0].match(/^version = "([^"]+)"$/m)?.[1];
};
const workspace = read("backend/Cargo.toml").match(/^\[workspace\]$([\s\S]*?)(?=^\[|$(?![\s\S]))/m)?.[1];
const members = workspace?.match(/^members\s*=\s*\[([\s\S]*?)\]/m)?.[1];
if (!members) throw new Error("Missing backend workspace members");
for (const [, member] of members.matchAll(/"([^"]+)"/g)) {
  const manifest = `backend/${member}/Cargo.toml`;
  const name = read(manifest).match(/^\[package\]$([\s\S]*?)(?=^\[|$(?![\s\S]))/m)?.[1]
    .match(/^name\s*=\s*"([^"]+)"$/m)?.[1];
  if (!name) throw new Error(`Missing package name in ${manifest}`);
  checks.push([`backend/Cargo.lock ${name}`, lockVersion("backend/Cargo.lock", name)]);
}
for (const [path, names] of [
  ["wasm/Cargo.lock", ["open-trading-wasm", "open-trading-indicators"]],
  ["desktop/tauri/src-tauri/Cargo.lock", ["open-trading-tauri"]],
]) {
  for (const name of names) checks.push([`${path} ${name}`, lockVersion(path, name)]);
}
for (const dir of ["frontend", "desktop/electron", "desktop/tauri"]) {
  checks.push([`${dir}/package.json`, json(`${dir}/package.json`).version]);
  const lock = json(`${dir}/package-lock.json`);
  checks.push([`${dir}/package-lock.json`, lock.version]);
  checks.push([`${dir}/package-lock.json packages root`, lock.packages?.[""]?.version]);
}
checks.push(["legal/package.json", json("legal/package.json").version]);
let failed = false;
for (const [label, actual] of checks) {
  if (actual !== expected) {
    console.error(`${label}: expected ${expected}, got ${actual ?? "missing"}`);
    failed = true;
  } else {
    console.log(`${label}: ${actual}`);
  }
}
if (process.argv[2] && process.argv[2] !== expected) {
  console.error(`Release version: expected ${expected}, got ${process.argv[2]}`);
  failed = true;
}
if (failed) process.exitCode = 1;
