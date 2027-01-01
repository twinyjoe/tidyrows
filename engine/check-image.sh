#!/usr/bin/env bash
# Starts the image of the engine as the live site would, and checks it.
# Needs the image's name, and ENGINE_TOKEN_PUBLIC_KEY in the environment.
set -euo pipefail
image=$1
name=tidyrows-engine-check
trap 'docker rm --force "$name" > /dev/null 2>&1 || true' EXIT

fail() {
  echo "Failed: $1" >&2
  docker logs "$name" >&2 || true
  exit 1
}

# Without the settings of a bucket it must refuse to start, and say why.
if output=$(docker run --rm --name "$name" --env ENGINE_TOKEN_PUBLIC_KEY "$image" 2>&1); then
  fail "started without a bucket"
fi
grep --quiet "S3_ENDPOINT is missing" <<< "$output" || fail "another reason: $output"
echo "ok: refuses to start without a bucket"

# With the memory of the free host, and on a port that the host chooses.
docker run --detach --name "$name" --memory 512m --publish 127.0.0.1::10000 \
  --env PORT=10000 --env ENGINE_TOKEN_PUBLIC_KEY \
  --env STORAGE_BACKEND=local --env STORAGE_LOCAL_PATH=/tmp/data \
  "$image" > /dev/null
address=$(docker port "$name" 10000)
curl --silent --show-error --fail --retry 20 --retry-delay 1 --retry-all-errors \
  "http://$address/health" | grep --quiet '"ok"' || fail "no answer from /health"
echo "ok: answers from outside the container"

[ "$(docker exec "$name" id --user --name)" = nobody ] || fail "runs as another user"
echo "ok: has no special rights"

docker stop --timeout 10 "$name" > /dev/null
[ "$(docker inspect --format '{{.State.ExitCode}}' "$name")" = 0 ] || fail "did not stop by itself"
echo "ok: stops when asked"
