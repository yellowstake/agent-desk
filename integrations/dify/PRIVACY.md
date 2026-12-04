# Agent Desk Outreach Rules privacy

The plugin sends the state or District of Columbia code and, if supplied, a timestamp to two documented endpoints at `https://yellowstake.com/api/agent-desk/`. A timestamp represents the proposed call time and is optional. The plugin does not accept names, phone numbers, addresses, free-text consent, credentials, or lead records.

The plugin itself does not store input, add application logging, send analytics, or call any other service. Running Dify and its workflow logs is controlled by the workspace operator. Yellow Stake receives ordinary request metadata such as an IP address when its public API handles a request.

See [Yellow Stake privacy information](https://yellowstake.com/privacy) or contact `hello@yellowstake.com`.
