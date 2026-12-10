#!/bin/bash
# Extracts the dockstore-webservice jar from a published webservice image (e.g. quay.io/dockstore/dockstore-webservice:1.21.0).
# Usage: extract-webservice-jar-from-image.sh <image-reference> <destination-jar-path>
# Requires a running docker daemon.
set -o errexit
set -o pipefail
set -o nounset

if [ "$#" -ne 2 ]; then
  echo "Usage: $0 <image-reference> <destination-jar-path>" >&2
  exit 2
fi
IMAGE="$1"
DEST="$2"

if ! command -v docker > /dev/null || ! docker info > /dev/null 2>&1; then
  echo "webservice_source=image requires docker with a running daemon." >&2
  echo "Set it to 'release' or 'snapshot' instead: npm pkg set config.webservice_source=release" >&2
  exit 1
fi

TMP_DIR=$(mktemp -d)
CONTAINER_ID=""
cleanup() {
  if [ -n "$CONTAINER_ID" ]; then
    docker rm "$CONTAINER_ID" > /dev/null 2>&1 || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

# Always pull so that a stale local copy of a mutable tag (e.g. develop) is not reused
docker pull --quiet "$IMAGE" > /dev/null
CONTAINER_ID=$(docker create "$IMAGE")
# Stream as a tar rather than copying to a directory, which fails for some confined (e.g. snap) docker installs
docker cp "$CONTAINER_ID:/home/." - | tar -x -C "$TMP_DIR"

# Do not derive the jar name from the tag, since mutable tags contain e.g. -SNAPSHOT jars
shopt -s nullglob
JARS=("$TMP_DIR"/dockstore-webservice-*.jar)
if [ "${#JARS[@]}" -ne 1 ]; then
  echo "Expected exactly one dockstore-webservice-*.jar in /home of $IMAGE, found ${#JARS[@]}" >&2
  exit 1
fi
mv "${JARS[0]}" "$DEST"
echo "Extracted $(basename "${JARS[0]}") from $IMAGE to $DEST"
