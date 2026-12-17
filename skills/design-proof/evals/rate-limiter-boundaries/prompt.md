---
tags: [skill-creator]
max_turns: 400
timeout_seconds: 7200
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash, Agent]
---

We need a per-API-key rate limiter: each key gets 100 requests per minute, can burst up to 20 requests at once, and requests we reject must not count against the key's limit. Design it and verify the design before we build it. I won't be around to review claims, so treat the claims you draft as approved, and if two claims conflict, choose the option you would recommend and record why.
