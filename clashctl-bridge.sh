#!/usr/bin/env bash

source "$CLASHCTL_HOME/scripts/cmd/clashctl.sh" >/dev/null 2>&1 || exit 70

find_subscription() {
    PROFILE_URL=$1 "$BIN_YQ" -r '(.profiles // [])[] | select(.url == strenv(PROFILE_URL)) | .name' \
        "$CLASH_PROFILES_META" 2>/dev/null
}

import_subscription() {
    local link previous imported
    IFS= read -r link || return 1
    previous=$(find_subscription "$link")
    [ -z "$previous" ] || return 10

    # Keep clashctl's name source and naming lock, changing only the suffix.
    _sub_unique_name() {
        local base=$1 name=$1 number=1
        while _sub_has "$name"; do
            name="${base}(${number})"
            number=$((number + 1))
        done
        printf '%s' "$name"
    }

    # Some clashctl versions return 1 after adding without --use.
    clashctl sub add "$link" >/dev/null 2>&1 || :
    imported=$(find_subscription "$link") || return 1
    [ -n "$imported" ] || return 1
    printf '%s\n' "$imported"
}

case $1 in
    status)
        declare -F service_is_active >/dev/null || exit 70
        if service_is_active >/dev/null 2>&1; then printf 'on\n'; else printf 'off\n'; fi
        ;;
    on | off) clashctl "$1" >/dev/null 2>&1 ;;
    update) clashctl sub update "$2" >/dev/null 2>&1 ;;
    delete) clashctl sub del "$2" >/dev/null 2>&1 ;;
    import) import_subscription ;;
    *) exit 2 ;;
esac
