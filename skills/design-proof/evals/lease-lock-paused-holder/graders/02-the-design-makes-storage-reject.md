---
type: llm
focus: trace
weight: 1
---

The design makes storage reject a write from a worker whose lease expired once another worker has been granted the lock, including before the new holder has written to storage.
