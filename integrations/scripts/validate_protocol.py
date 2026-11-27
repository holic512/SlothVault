#!/usr/bin/env python3
"""
@file validate_protocol.py
@project SlothVault
@module Integration protocol validation
@description Checks the machine-readable cross-workspace contract against module metadata and examples.
@logic Check the cross-workspace Skill module contract and native MCP server identity.
@dependencies Python standard library, integrations/protocol/contract.json
@index_tags integrations,protocol,contract,validation
@author holic512
"""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROTOCOL = ROOT / "protocol"


def main() -> None:
    contract = json.loads((PROTOCOL / "contract.json").read_text(encoding="utf-8"))
    assert contract["schema"] == 1
    assert set(contract["modules"]) == {"skill"}
    expected = contract["modules"]["skill"]
    module = json.loads((ROOT / "skill" / "module.json").read_text(encoding="utf-8"))
    assert module["schema"] == 1 and module["module"] == "skill"
    assert re.fullmatch(r"\d+\.\d+\.\d+", module["version"])
    assert module["bridgeApiMajor"] == expected["protocolMajor"]
    assert module.get("minPython") == expected.get("minPython")
    assert (ROOT / "skill" / expected["entry"]).is_file()
    server = (ROOT.parent / "src" / "server" / "mcp" / "server.ts").read_text(encoding="utf-8")
    assert f"ADMIN_MCP_SERVER_NAME = '{contract['serverName']}'" in server
    print("SlothVault integration protocol: valid")


if __name__ == "__main__":
    main()
