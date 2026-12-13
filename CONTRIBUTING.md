# Contributing to Reprocast

Try the [offline example](README.md) first. We welcome short reproduction steps, compatibility reports, documentation fixes and patches.

- Include your OS, Node version, exact command and sanitized output in issues. Never attach real credentials or unreviewed transcripts.
- For capture problems, tell us which display system and microphone backend you used. A synthetic example is ideal.
- For an MCP client, include the negotiated protocol version and whether both the tool and resource were visible.
- For code changes, add a regression test and run `node --test` from the checkout. Tests use Git and local HTTP servers. Keep them independent of paid APIs and recording devices.

Please describe the outcome you observed and any untested platforms in the pull request.
