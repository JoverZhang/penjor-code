#!/usr/bin/env bash
# Only the trusted workflow revision runs in this job. Never run release binaries here.
set -euo pipefail
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+-jover\.[0-9]{8}\.[0-9]+$ ]]
[[ "$SHA" =~ ^[0-9a-f]{40}$ && "$BASE" =~ ^[0-9a-f]{40}$ ]]
[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+-nightly\.[0-9]{8}\.[0-9]+$ ]]
[[ "$LINUX" == true || "$LINUX" == false ]]
stem="Penjor-Code-$VERSION-arm64"
cli="t3-$VERSION-linux-x64.tar.gz"
tag="v$VERSION"

case "$1" in
  stage)
    mkdir release
    for name in "$stem.dmg" "$stem.zip"; do
      test -s "mac/$name" && test ! -L "mac/$name" || exit 1
      cp "mac/$name" release/
    done
    unzip -tq "release/$stem.zip"
    unzip -p "release/$stem.zip" 'Penjor Code.app/Contents/Info.plist' |
      python3 -c 'import plistlib,sys
p = plistlib.loads(sys.stdin.buffer.read())
assert p["CFBundleIdentifier"] == "dev.jover.t3code"
assert p["CFBundleExecutable"] == "Penjor Code"
assert p["CFBundleShortVersionString"] == sys.argv[1]' "$VERSION"
    if [[ "$LINUX" == true ]]; then
      test -s "linux/$cli" && test ! -L "linux/$cli" || exit 1
      cp "linux/$cli" release/
    fi
    cd release
    jq -n --arg version "$VERSION" --arg upstreamTag "$TAG" --arg upstreamCommit "$BASE" \
      --arg forkCommit "$SHA" --argjson buildLinux "$LINUX" \
      '{version:$version, upstreamTag:$upstreamTag, upstreamCommit:$upstreamCommit, forkCommit:$forkCommit, buildLinux:$buildLinux}' > build.json
    sha256sum ./* | sed 's|  \./|  |' > ../checksums
    mv ../checksums SHA256SUMS
    sha256sum --check SHA256SUMS
    ;;
  publish)
    git fetch --no-tags --depth=4 origin "refs/heads/penjor-build/$GITHUB_RUN_ID"
    test "$(git rev-parse FETCH_HEAD)" = "$SHA"
    git merge-base --is-ancestor "$GITHUB_SHA" "$SHA"
    test "$(git ls-remote origin refs/heads/jover | cut -f1)" = "$GITHUB_SHA"
    test -z "$(git ls-remote origin "refs/tags/$tag")"
    git show "$SHA:.github/jover-release.json" |
      jq -e --slurpfile record release/build.json '. == ($record[0] | del(.forkCommit))'
    notes="Penjor Code is an unofficial fork based on the T3 Code source. It is not affiliated with or endorsed by T3 Tools, Inc.

Upstream [$TAG](https://github.com/pingdotgg/t3code/releases/tag/$TAG) · [Source](https://github.com/$GITHUB_REPOSITORY/commit/$SHA)

Apple silicon only. Ad hoc signed and not notarized. Back up shared data before upgrading."
    releases="repos/$GITHUB_REPOSITORY/releases"
    id=$(gh api "$releases" -f tag_name="$tag" -f target_commitish="$SHA" -F draft=true -F prerelease=true \
      -f name="Penjor Code $VERSION" -f body="$notes" --jq .id)
    # A draft has no public download until all uploads and checks have succeeded.
    cleanup_draft() {
      if [[ "$(gh api "$releases/$id" --jq .draft)" == true ]]; then
        gh api --method DELETE "$releases/$id"
      fi
    }
    trap cleanup_draft ERR
    if [[ "$LINUX" == true ]]; then gh release upload "$tag" "release/$cli"; fi
    gh release upload "$tag" release/build.json release/SHA256SUMS "release/$stem.dmg" "release/$stem.zip"
    gh api "$releases/$id" --jq '.assets[] | [.digest,.name] | @tsv' | sort > uploaded
    (cd release && sha256sum * | awk '{print "sha256:"$1"\t"$2}' | sort) > expected
    diff -u expected uploaded
    git -c credential.helper='!gh auth git-credential' push --atomic origin "$SHA:refs/heads/jover" "$SHA:refs/tags/$tag"
    trap - ERR
    gh api --method PATCH "$releases/$id" -F draft=false -f make_latest=false --jq .html_url
    ;;
  *) exit 2 ;;
esac
