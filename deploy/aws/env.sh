#!/bin/bash
# The relay's settings: /etc/switchboard/relay.env on the API host.
# Source of truth: the SSM SecureString /switchboard/prod/relay.env (us-east-1).
# Run from a laptop with the AWS CLI signed in (aws sso login) and SSH access
# to the host (Host switchboard-api in ~/.ssh/config). Values are read from
# stdin and never printed.
#
#   deploy/aws/env.sh set NAME          value on stdin, e.g.  printf %s "$X" | deploy/aws/env.sh set NAME
#   deploy/aws/env.sh unset NAME
#   deploy/aws/env.sh names             the variable names, without values
#   deploy/aws/env.sh push              copy the settings to the host and restart the relay with them
set -euo pipefail
PARAM=/switchboard/prod/relay.env
REGION=us-east-1
HOST=${SWITCHBOARD_HOST:-switchboard-api}

current() { aws ssm get-parameter --region "$REGION" --name "$PARAM" --with-decryption --query Parameter.Value --output text 2>/dev/null || true; }

store() {
  local tmp new=0
  tmp=$(mktemp)
  chmod 600 "$tmp"
  aws ssm get-parameter --region "$REGION" --name "$PARAM" >/dev/null 2>&1 || new=1
  python3 -c 'import json,sys; print(json.dumps({"Name":sys.argv[1],"Value":sys.stdin.read().strip()+"\n","Type":"SecureString","Overwrite":True}))' "$PARAM" > "$tmp"
  aws ssm put-parameter --region "$REGION" --cli-input-json "file://$tmp" >/dev/null
  rm -f "$tmp"
  [ "$new" = 1 ] && aws ssm add-tags-to-resource --region "$REGION" --resource-type Parameter --resource-id "$PARAM" --tags Key=project,Value=switchboard
  return 0
}

case "${1:-}" in
  set)
    name=${2:?name}
    [[ "$name" =~ ^[A-Z][A-Z0-9_]*$ ]] || { echo "bad name: $name" >&2; exit 1; }
    value=$(cat)
    [[ "$value" != *$'\n'* ]] || { echo "the value has a newline" >&2; exit 1; }
    [ -n "$value" ] || { echo "empty value on stdin" >&2; exit 1; }
    { current | grep -v "^$name=" | grep -v '^$' || true; printf '%s=%s\n' "$name" "$value"; } | store
    echo "set $name"
    ;;
  unset)
    name=${2:?name}
    { current | grep -v "^$name=" || true; } | store
    echo "unset $name"
    ;;
  names)
    current | cut -d= -f1
    ;;
  push)
    current | ssh "$HOST" 'sudo install -m 600 -o root -g root /dev/stdin /etc/switchboard/relay.env && sudo /usr/local/bin/switchboard-deploy --force'
    ;;
  *)
    sed -n '2,13p' "$0"
    exit 1
    ;;
esac
