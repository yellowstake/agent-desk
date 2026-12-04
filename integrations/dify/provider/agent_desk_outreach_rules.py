from typing import Any

from dify_plugin import ToolProvider


class AgentDeskProvider(ToolProvider):
    def _validate_credentials(self, credentials: dict[str, Any]) -> None:
        """The public rules API does not require credentials."""
