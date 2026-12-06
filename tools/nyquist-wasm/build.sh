#!/usr/bin/env bash
# Builds assets/js/nyquist.js (an ES module) + assets/js/nyquist.wasm: Audacity 2.4.2's libnyquist (Nyquist +
# XLISP + the nyx host interface) compiled with Emscripten, with Audacity's Nyquist runtime
# (the nyquist/*.lsp files and rawwaves) embedded at /nyquist.
#
#   tools/nyquist-wasm/build.sh            build (downloads the Audacity 2.4.2 source once)
#   NYQ_SRC=/path/to/audacity-Audacity-2.4.2 tools/nyquist-wasm/build.sh
#   JOBS=8 tools/nyquist-wasm/build.sh
#
# Needs emcc (Debian: apt install emscripten). The sources list comes from Audacity's own
# cmake-proxies/libnyquist/CMakeLists.txt, minus nothing: sound file I/O and audio playback are
# satisfied by the failing stand-ins in stubs/.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/eas-tools/nyquist"
jobs="${JOBS:-$(nproc)}"
tag="Audacity-2.4.2"

if [[ -z "${NYQ_SRC:-}" ]]; then
    NYQ_SRC="$cache/audacity-$tag"
    if [[ ! -d "$NYQ_SRC/lib-src/libnyquist" ]]; then
        mkdir -p "$cache"
        echo "downloading $tag source"
        curl -sL --fail -o "$cache/$tag.tar.gz" "https://github.com/audacity/audacity/archive/refs/tags/$tag.tar.gz"
        tar -xzf "$cache/$tag.tar.gz" -C "$cache" \
            "audacity-$tag/lib-src/libnyquist" "audacity-$tag/nyquist" "audacity-$tag/cmake-proxies/libnyquist"
    fi
fi

lib="$NYQ_SRC/lib-src/libnyquist"
build="$cache/build"
mkdir -p "$build/obj"

mapfile -t sources < <(sed -n 's/^ *\${TARGET_ROOT}\/\([^ ]*\.c\(pp\)\?\)$/\1/p' \
    "$NYQ_SRC/cmake-proxies/libnyquist/CMakeLists.txt")
if (( ${#sources[@]} < 200 )); then
    echo "only ${#sources[@]} sources found in CMakeLists.txt; the list format changed" >&2
    exit 1
fi

includes=(
    -I"$here/stubs"
    -I"$lib"
    -I"$lib/nyquist/cmt" -I"$lib/nyquist/cmupv/src" -I"$lib/nyquist/ffts/src" -I"$lib/nyquist/nyqsrc"
    -I"$lib/nyquist/nyqstk" -I"$lib/nyquist/nyqstk/include" -I"$lib/nyquist/tran" -I"$lib/nyquist/xlisp"
    -I"$lib/nyquist/sys/unix"
)
cflags=(
    -O2 -DCMTSTUFF -DEXT -DXL_LITTLE_ENDIAN
    -Wno-everything
    -Wno-error=implicit-function-declaration -Wno-error=implicit-int -Wno-error=int-conversion
    -Wno-error=incompatible-function-pointer-types -Wno-error=return-type
)

export build lib
export cflags_s="${cflags[*]}" includes_s="${includes[*]}"

# clang 19 crashes compiling cmupv.c (the phase vocoder) at -O1 and above, so it gets -O0
echo "compiling ${#sources[@]} libnyquist sources with $jobs jobs"
printf '%s\n' "${sources[@]}" | xargs -P "$jobs" -I{} bash -c '
    rel="{}"; out="$build/obj/$(echo "$rel" | tr "/" "_").o"; opt=""
    [[ "$rel" == */cmupv.c ]] && opt="-O0"
    if [[ "$rel" == *.cpp ]]; then em++ $cflags_s $opt -std=gnu++11 $includes_s -c "$lib/$rel" -o "$out"
    else emcc $cflags_s $opt -std=gnu89 $includes_s -c "$lib/$rel" -o "$out"; fi'
emcc "${cflags[@]}" -I"$here/stubs" -c "$here/stubs.c" -o "$build/obj/eas_stubs.o"
emcc "${cflags[@]}" "${includes[@]}" -c "$here/glue.c" -o "$build/obj/eas_glue.o"

runtime="$build/runtime"
rm -rf "$runtime"
mkdir -p "$runtime/rawwaves"
cp "$NYQ_SRC"/nyquist/*.lsp "$runtime/"
cp "$NYQ_SRC"/nyquist/rawwaves/* "$runtime/rawwaves/" 2>/dev/null || true

exports='["_nyq_begin","_nyq_end","_nyq_set_input","_nyq_get_audio","_nyq_label_time","_nyq_label_text","_nyx_set_audio_params","_nyx_set_audio_name","_nyx_eval_expression","_nyx_get_audio_num_channels","_nyx_get_int","_nyx_get_double","_nyx_get_string","_nyx_get_num_labels","_nyx_get_error_str","_nyx_stop","_malloc","_free"]'

echo "linking"
em++ -O2 "$build"/obj/*.o -o "$build/nyquist.js" \
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=NyquistModule -sENVIRONMENT=web,worker,node \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sMAXIMUM_MEMORY=2GB -sSTACK_SIZE=8MB \
    -sSUPPORT_LONGJMP=emscripten -sERROR_ON_UNDEFINED_SYMBOLS=1 \
    -sEXPORTED_FUNCTIONS="$exports" \
    -sEXPORTED_RUNTIME_METHODS='["ccall","cwrap","UTF8ToString","stringToNewUTF8","HEAPF32","ENV"]' \
    -sFORCE_FILESYSTEM=1 \
    --embed-file "$runtime@/nyquist"

cp "$build/nyquist.js" "$build/nyquist.wasm" "$repo/assets/js/"
ls -la "$repo/assets/js/nyquist.js" "$repo/assets/js/nyquist.wasm"
