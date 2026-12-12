#!/bin/sh
RAP_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
export CARGO_HOME="$RAP_ROOT/.tools/cargo"
export RUSTUP_HOME="$RAP_ROOT/.tools/rustup"
export PATH="$RAP_ROOT/.tools/cargo/bin:$RAP_ROOT/.tools/nsh/bin:$PATH"
export CARGO_TARGET_DIR="$RAP_ROOT/.nsh/cargo-target"
