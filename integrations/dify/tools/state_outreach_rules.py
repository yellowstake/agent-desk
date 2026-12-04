from collections.abc import Iterator
from typing import Any

from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage

from tools.rules_api import state_rules


class StateOutreachRulesTool(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Iterator[ToolInvokeMessage]:
        yield self.create_json_message(state_rules(tool_parameters.get("state")))
