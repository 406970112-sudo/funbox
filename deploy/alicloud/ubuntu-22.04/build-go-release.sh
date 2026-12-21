#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../../backend"

# Production is Ubuntu 22.04 on x86-64. modernc.org/sqlite works without CGO,
# so neither binary depends on the GitHub runner's version of glibc.
export GOOS=linux GOARCH=amd64 GOAMD64=v1 CGO_ENABLED=0
mkdir -p bin
go build -mod=readonly -trimpath -buildvcs=false -ldflags='-s -w' \
  -o ./bin/ ./cmd/api ./cmd/migrate-auth-storage

for binary in bin/api bin/migrate-auth-storage; do
  test -s "$binary" && test -x "$binary" || {
    echo "Missing executable: $binary" >&2
    exit 1
  }
done
