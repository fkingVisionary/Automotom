# @ecosystem/research-sources

The live sources literature research reads (M4): [OpenAlex](https://openalex.org) and [Crossref](https://www.crossref.org), over HTTPS.

- A request names a provider and a path, never a URL: only `https://api.openalex.org/works[/W…]` and `https://api.crossref.org/works` can be reached. Redirects are refused.
- Requests carry a generic user agent (`EAE-research/1`) and nothing that identifies the operator: no e-mail address, no `mailto` parameter.
- Each request has a timeout (30 s) and a response cap (8 MiB); failures are `SourceUnavailable` with a fixed code (`source-refused`, `source-timeout`, `source-unreachable`, `source-too-large`), never the request.
- No retries: a failed call fails its research attempt, which the steward may retry within the mandate's budget.

The adapter never reaches the database. The worker's gateway (`modules/experiments`, `research.ts`) reserves every call against the mandate's budget before making it and records the response it got; verification replays those records. In Node.js, the process's proxy settings apply when it is started with `NODE_USE_ENV_PROXY=1`.
