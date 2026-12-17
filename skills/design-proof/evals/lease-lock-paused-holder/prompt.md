---
tags: [skill-creator]
max_turns: 400
timeout_seconds: 7200
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash, Agent]
---

Design a lock service for our job workers and prove it's correct. A worker acquires the lock with a 30-second lease and can renew the lease before it expires; once a lease expires, another worker can take the lock. The one rule that matters: two workers must never both write to the shared storage as the lock holder, even when a worker pauses for a long garbage collection and resumes after its lease ran out. I won't be around to review claims, so treat the claims you draft as approved, and if two claims conflict, choose the option you would recommend and record why.
