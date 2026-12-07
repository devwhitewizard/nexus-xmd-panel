# Isolated Runtime & Limitations

## Current Status

`CUSTOM_BOT_RUNTIME_ENABLED=false` by default, activating `DisabledCustomBotRuntimeAdapter`. Any customer deployment attempt returns `503 CUSTOM_BOT_RUNTIME_UNAVAILABLE` **before** any wallet debit occurs.

## Security Boundaries

Uploaded customer code must **never** run inside:
- The Express application process
- A shared unrestricted Node.js process
- A shell command built from untrusted input
- A privileged container

## Requirements to Enable Real Custom Bot Deployment

1. Provision an isolated container/microVM runtime (e.g., rootless Docker/gVisor, Firecracker, Kubernetes, or a verified Pterodactyl egg with SFTP/file transfer).
2. Enforce CPU (`min_cpu_millicores`), memory (`min_memory_mb`), storage (`min_storage_mb`), and network egress limits.
3. Isolate each customer deployment with zero access to `DATABASE_URL` or platform secrets.
4. Implement and verify `deploy`, `stop`, `restart`, `getStatus`, `getLogs`, `remove`, and `reconcile` in a `CustomBotRuntimeAdapter` subclass.

