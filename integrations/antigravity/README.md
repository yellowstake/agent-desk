# Agent Desk for Antigravity

Agent Desk connects Antigravity to Yellow Stake's hosted MCP server for source-cited U.S. insurance outreach planning. The plugin connects over HTTPS and needs no API key or separate Agent Desk account.

## Install from source

Clone the Agent Desk repository and install the plugin directory with the Antigravity CLI.

```sh
git clone https://github.com/yellowstake/agent-desk.git
agy plugin validate --strict ./agent-desk/integrations/antigravity
agy plugin install ./agent-desk/integrations/antigravity
agy plugin list
```

In Antigravity, select the enabled Agent Desk plugin. Try asking for Pennsylvania's configured calling hours and the source of each rule. For a clock-only check, supply a U.S. state and an ISO 8601 timestamp.

## Interpret rule checks

The server evaluates configured rule data and reports source citations. Consent, Do Not Call scrubs, exemptions, and rules outside the dataset require separate checks. Public state and time queries work with synthetic inputs. Any values sent to the plugin are processed by the hosted Agent Desk endpoint, so keep real lead information out of example prompts.

The plugin's configuration is MIT-licensed. Agent Desk's rules dataset uses CC BY 4.0. [Agent Desk web tool](https://yellowstake.com/tools/agent-desk) · [Source and licenses](https://github.com/yellowstake/agent-desk) · [Support](mailto:hello@yellowstake.com)
