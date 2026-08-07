#!/usr/bin/env bash
set -euo pipefail

# Install OfficeLab agent as a systemd service on Ubuntu.
# Usage: sudo ./install-systemd.sh

INSTALL_DIR=/opt/officelab-agent
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Kør som root: sudo $0" >&2
  exit 1
fi

apt-get update
apt-get install -y python3 python3-venv python3-pip

mkdir -p "${INSTALL_DIR}"
cp -a "${SCRIPT_DIR}/." "${INSTALL_DIR}/"
cd "${INSTALL_DIR}"

python3 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install .

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "Opret/ret ${INSTALL_DIR}/.env før start"
fi

install -m 644 officelab-agent.service /etc/systemd/system/officelab-agent.service
systemctl daemon-reload
systemctl enable officelab-agent.service
echo "Start med: systemctl start officelab-agent && journalctl -u officelab-agent -f"
