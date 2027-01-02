#!/bin/sh
# sh tools/room/run-bake.sh <blender> <room.blend> <work dir> [samples] : the panorama, then the five atlases one run each
set -e
B="$1"; BLEND="$2"; W="$3"; S="${4:-160}"; HERE="$(dirname "$0")"
"$B" -b "$BLEND" -P "$HERE/env.py" -- --out "$W" 2>&1 | grep -E "ENV|Error|Trace|rror:|line "
for a in floor wains walls stage props; do
  "$B" -b "$BLEND" -P "$HERE/bake.py" -- --atlas $a --out "$W" --size 4096 --samples $S 2>&1 | grep --line-buffered -E "BAKE|Error|Trace|rror:|line |memory"
  test -f "$W/$a.exr"
done
"$B" -b "$BLEND" -P "$HERE/env.py" -- --out "$W" --refl 1 2>&1 | grep -E "ENV|Error|Trace|rror:|line "
echo ALLDONE
