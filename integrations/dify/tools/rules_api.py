import json
from datetime import datetime
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

BASE_URL = "https://yellowstake.com/api/agent-desk"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def state_rules(state: object) -> dict:
    return _request("state-rules", state, {})


def calling_window(state: object, at: object) -> dict:
    params = {}
    if at is not None and at != "":
        if not isinstance(at, str) or len(at) > 40:
            return {"error": "Use an ISO 8601 timestamp with an explicit time zone."}
        try:
            instant = datetime.fromisoformat(at.strip())
            if instant.utcoffset() is None:
                raise ValueError
        except ValueError:
            return {"error": "Use an ISO 8601 timestamp with an explicit time zone."}
        params["at"] = instant.isoformat()
    return _request("calling-window", state, params)


def _request(path: str, state: object, params: dict[str, str]) -> dict:
    code = state.strip().upper() if isinstance(state, str) else ""
    if len(code) != 2 or not (code.isascii() and code.isalpha()):
        return {"error": "Use a two-letter U.S. state or District of Columbia code."}

    query = urlencode({"state": code, **params})
    request = Request(
        f"{BASE_URL}/{path}?{query}",
        headers={
            "Accept": "application/json",
            "User-Agent": "YellowStake-AgentDesk-Dify/0.0.1 (+https://yellowstake.com/tools/agent-desk)",
        },
    )
    try:
        with build_opener(NoRedirect()).open(request, timeout=8) as response:
            result = json.load(response)
    except HTTPError as error:
        if error.code == 400:
            return {"error": "Agent Desk rejected the state code or timestamp."}
        if error.code == 429:
            return {"error": "Agent Desk rate limited the request. Try again later."}
        return {"error": "Agent Desk did not return a usable response."}
    except (URLError, TimeoutError, ValueError):
        return {"error": "Agent Desk did not return a usable response."}

    if not isinstance(result, dict) or result.get("state") != code:
        return {"error": "Agent Desk returned an unexpected response."}
    return result
