# Agent Desk Outreach Rules for Dify

Look up cited U.S. insurance outreach rules in a Dify workflow. Use the calling-window tool to evaluate a proposed time against the configured state and federal hours. Results are for planning and cover the dimensions returned by each tool. Verify consent and applicable Do Not Call restrictions separately before contacting a lead.

## Setup

Install **Agent Desk Outreach Rules** from Dify Marketplace when the listing is available. You can also build a local package from this directory using the official Dify plugin CLI.

```sh
dify plugin package integrations/dify
```

Add either tool to a Dify Workflow, Chatflow, or Agent. The plugin needs outbound HTTPS access to `yellowstake.com`. It uses the two public JSON endpoints below and requires no account or API key.

| Tool | Public endpoint | Example inputs |
| --- | --- | --- |
| State outreach rules | `GET /api/agent-desk/state-rules` | `state=PA` |
| Calling window check | `GET /api/agent-desk/calling-window` | `state=FL`, `at=2026-12-01T19:45:00-05:00` |

Both tools return the API response as structured JSON, including source citations when available. Use a two-letter U.S. state code or `DC`. With no timestamp, the calling-window tool uses the current time.

The plugin accepts only a jurisdiction code and, for the calling-window tool, an optional time. Keep lead records, phone numbers, names and consent text out of these tool inputs.

- [Agent Desk documentation](https://yellowstake.com/tools/agent-desk)
- [Source repository](https://github.com/yellowstake/agent-desk/tree/main/integrations/dify)
- Maintainer contact `hello@yellowstake.com`

The plugin source is MIT licensed. The underlying rules data is licensed separately under CC BY 4.0.
