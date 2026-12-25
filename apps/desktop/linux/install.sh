#!/bin/sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
BIN_DIR="${HOME}/.local/bin"
ICON_DIR="${HOME}/.local/share/icons/hicolor/256x256/apps"
APP_DIR="${HOME}/.local/share/applications"

for required in vesten vesten.png vesten.desktop; do
  if [ ! -f "${SCRIPT_DIR}/${required}" ]; then
    echo "Missing required file: ${SCRIPT_DIR}/${required}" >&2
    exit 1
  fi
done

mkdir -p "${BIN_DIR}" "${ICON_DIR}" "${APP_DIR}"
install -m 0755 "${SCRIPT_DIR}/vesten" "${BIN_DIR}/vesten"
install -m 0644 "${SCRIPT_DIR}/vesten.png" "${ICON_DIR}/vesten.png"

case "${BIN_DIR}" in
  *" "*) EXEC_VALUE="\"${BIN_DIR}/vesten\"" ;;
  *) EXEC_VALUE="${BIN_DIR}/vesten" ;;
esac

awk -v exec_line="Exec=${EXEC_VALUE}" '{
  if ($0 == "Exec=vesten") {
    print exec_line
  } else {
    print $0
  }
}' "${SCRIPT_DIR}/vesten.desktop" > "${APP_DIR}/vesten.desktop"
chmod 0644 "${APP_DIR}/vesten.desktop"

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "${APP_DIR}" >/dev/null 2>&1 || true
fi

if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f "${HOME}/.local/share/icons/hicolor" >/dev/null 2>&1 || true
fi

echo "Installed Vesten binary to ${BIN_DIR}/vesten"
echo "Installed Vesten icon to ${ICON_DIR}/vesten.png"
echo "Installed desktop entry to ${APP_DIR}/vesten.desktop"

case ":${PATH}:" in
  *":${BIN_DIR}:"*) ;;
  *) echo "Add ${BIN_DIR} to your PATH to launch vesten from a terminal." ;;
esac
