#!/usr/bin/env bash
# C-19-7 : reach the demo server with the values of deploy/aws/target.env, from the PM's Mac. Claude Code never runs this.
#
#   deploy/aws/remote.sh ssh        log in (first connection : accepts and remembers the host key)
#   deploy/aws/remote.sh setup      send server-setup.sh and run it with sudo (once ; safe to repeat)
#   deploy/aws/remote.sh status     Caddy · PostgreSQL state, the slot in use (C-19-11) and the deployed commit
#   deploy/aws/remote.sh rollback   put the previous release back in use (slots.sh rollback ; no DB load)
#   deploy/aws/remote.sh drill      practice a failed deploy (slots.sh drill) : it must fail and change nothing
#   deploy/aws/remote.sh dns        does the domain's A record point at the server IP yet (dig, from this Mac)
#   deploy/aws/remote.sh open       open https://DOMAIN/ in the browser
#   deploy/aws/remote.sh allow-email EMAIL    add EMAIL to the sign-in list (used only if open sign-up is turned off)
#   deploy/aws/remote.sh remove-email EMAIL   take EMAIL off the sign-in list
#   deploy/aws/remote.sh allowed-emails       show the sign-in list
#   deploy/aws/remote.sh model-upload FOLDER  C-19-13 : put the 2nd judgement model (service/second_stage.json) in
#                                             /opt/guardrail/models/<name>/ ; checked by sha256 here and on the server
set -euo pipefail
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
. "$SCRIPT_DIR/lib.sh"

load_target "$SCRIPT_DIR/target.env"
# python -m storage on the server, as user guardrail (peer authentication), from the deployed release.
storage_cli() {
    ssh "${SSH_OPTS[@]}" "$SSH_DEST" "cd /opt/guardrail/app && sudo runuser -u guardrail -- env -i PATH=/usr/bin:/bin \
LANG=C.UTF-8 GUARDRAIL_DB_URL='$GUARDRAIL_DB_URL' /opt/guardrail/venv/bin/python -B -m storage $*"
}
case "${1:-}" in
    ssh)
        exec ssh "${SSH_OPTS[@]}" "$SSH_DEST" ;;
    setup)
        scp "${SSH_OPTS[@]}" "$SCRIPT_DIR/server-setup.sh" "$SSH_DEST:/tmp/guardrail-server-setup.sh"
        ssh "${SSH_OPTS[@]}" "$SSH_DEST" 'sudo bash /tmp/guardrail-server-setup.sh && rm -f /tmp/guardrail-server-setup.sh' ;;
    status)
        # C-19-11 : the services run in two slots ; slots.sh names the one in use and each unit's state.
        ssh "${SSH_OPTS[@]}" "$SSH_DEST" 'systemctl is-active caddy postgresql; \
            sudo bash /opt/guardrail/app/deploy/aws/slots.sh status 2>/dev/null; \
            cat /opt/guardrail/app/DEPLOY_INFO.json 2>/dev/null | head -n 4 || echo "아직 배포 안 됨"' ;;
    rollback)
        ssh "${SSH_OPTS[@]}" "$SSH_DEST" 'sudo bash /opt/guardrail/app/deploy/aws/slots.sh rollback' ;;
    drill)
        ssh "${SSH_OPTS[@]}" "$SSH_DEST" 'sudo bash /opt/guardrail/app/deploy/aws/slots.sh drill' ;;
    dns)
        resolved=$(dig +short "$GUARDRAIL_DOMAIN" A | tail -n 1)
        if [[ "$resolved" == "$GUARDRAIL_SERVER_IP" ]]; then
            say "DNS 반영됨 : $GUARDRAIL_DOMAIN → $resolved"
        else
            die "아직 아니다 : $GUARDRAIL_DOMAIN → ${resolved:-없음} (서버 $GUARDRAIL_SERVER_IP). 몇 분 뒤 다시"
        fi ;;
    open)
        open "https://$GUARDRAIL_DOMAIN/" ;;
    allow-email|remove-email)
        # Checked here before it reaches a remote command line : letters, digits and ._%+- only.
        valid_email "${2:-}" || die "이메일 모양이 아니다 : ${2:-없음}"
        storage_cli "$1" "'$2'" ;;
    allowed-emails)
        storage_cli allowed-emails ;;
    model-upload)
        # C-19-13 (DM-125) : the model never goes into git or the bundle. The files named in service/second_stage.json
        # are checked here against their sha256, sent to a temporary folder, installed root-owned and readable by the
        # guardrail group only, checked again on the server, and only then put in place (the old copy is replaced).
        folder="${2:-}"
        [[ -n "$folder" && -d "$folder" ]] || die "모델 폴더가 없다 : ${folder:-없음}"
        config="$SCRIPT_DIR/../../service/second_stage.json"
        manifest=$(python3 -c 'import json, sys; c = json.load(open(sys.argv[1])); print(c["name"]); [print(v, k) for k, v in sorted(c["files"].items())]' "$config") \
            || die "service/second_stage.json 을 읽지 못했다"
        name=$(printf '%s\n' "$manifest" | head -n 1)
        sums=$(printf '%s\n' "$manifest" | tail -n +2)
        [[ "$name" =~ ^[A-Za-z0-9._-]+$ ]] || die "모델 이름 모양이 아니다 : $name"
        files=()
        while read -r digest file; do
            [[ "$file" =~ ^[A-Za-z0-9._-]+$ ]] || die "파일 이름 모양이 아니다 : $file"
            [[ -f "$folder/$file" ]] || die "폴더에 $file 이 없다"
            local_sum=$(shasum -a 256 "$folder/$file" 2>/dev/null || sha256sum "$folder/$file")
            [[ "${local_sum%% *}" == "$digest" ]] || die "$file 의 sha256 이 설정과 다르다 (다른 모델이거나 손상)"
            files+=("$folder/$file")
        done <<< "$sums"
        say "보낼 모델 : $name (${#files[@]} 파일, sha256 일치)"
        tmp=$(ssh "${SSH_OPTS[@]}" "$SSH_DEST" 'mktemp -d /tmp/guardrail-model.XXXXXX')
        scp "${SSH_OPTS[@]}" "${files[@]}" "$SSH_DEST:$tmp/"
        printf '%s\n' "$sums" | sed 's/ /  /' | ssh "${SSH_OPTS[@]}" "$SSH_DEST" "cat > $tmp/SHA256SUMS"
        ssh "${SSH_OPTS[@]}" "$SSH_DEST" "sudo bash -euo pipefail -c '
            install -d -m 755 -o root -g root /opt/guardrail/models
            rm -rf /opt/guardrail/models/$name.new
            install -d -m 750 -o root -g guardrail /opt/guardrail/models/$name.new
            cd $tmp && sha256sum -c --quiet SHA256SUMS
            for f in \$(cut -d\" \" -f3 SHA256SUMS); do install -m 640 -o root -g guardrail \"\$f\" /opt/guardrail/models/$name.new/; done
            cd /opt/guardrail/models/$name.new && sha256sum -c --quiet $tmp/SHA256SUMS
            rm -rf /opt/guardrail/models/$name && mv /opt/guardrail/models/$name.new /opt/guardrail/models/$name
            rm -rf $tmp'" || die "서버에서 설치 · sha256 확인 실패 (설치된 모델은 그대로)"
        say "설치됨 : /opt/guardrail/models/$name (root 소유, guardrail 읽기). 게이트웨이는 시작할 때 읽는다 — 명령서의 재시작 순서대로" ;;
    *)
        sed -n '2,16p' "$0"; exit 2 ;;
esac
