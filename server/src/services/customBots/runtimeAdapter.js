const { env } = require('../../config/env');
const { AppError } = require('../../utils/errors');

/**
 * Abstract interface for isolated custom-bot execution runtimes.
 * Implementations MUST isolate each customer bot in a separate sandbox/container
 * with strict CPU, memory, storage, and network controls—never inside Express.
 */
class CustomBotRuntimeAdapter {
  constructor({ key, name, capabilities = {} }) {
    this.key = key;
    this.name = name;
    this.capabilities = {
      deploy: false,
      stop: false,
      restart: false,
      status: false,
      logs: false,
      remove: false,
      reconcile: false,
      ...capabilities,
    };
  }

  isAvailable() {
    return false;
  }

  getHealth() {
    return {
      runtimeKey: this.key,
      name: this.name,
      available: this.isAvailable(),
      capabilities: { ...this.capabilities },
    };
  }

  assertSupported(operation) {
    if (!this.isAvailable() || !this.capabilities[operation]) {
      throw new AppError(
        `Custom bot runtime "${this.key}" is unavailable or does not support "${operation}"`,
        503,
        'CUSTOM_BOT_RUNTIME_UNAVAILABLE',
        { runtimeKey: this.key, operation }
      );
    }
  }

  async deploy() {
    this.assertSupported('deploy');
  }

  async stop() {
    this.assertSupported('stop');
  }

  async restart() {
    this.assertSupported('restart');
  }

  async getStatus() {
    this.assertSupported('status');
  }

  async getLogs() {
    this.assertSupported('logs');
  }

  async remove() {
    this.assertSupported('remove');
  }
}

class DisabledCustomBotRuntimeAdapter extends CustomBotRuntimeAdapter {
  constructor() {
    super({
      key: 'disabled',
      name: 'Disabled Custom Bot Runtime (No Isolated Runtime Configured)',
      capabilities: {
        deploy: false,
        stop: false,
        restart: false,
        status: false,
        logs: false,
        remove: false,
        reconcile: false,
      },
    });
  }

  getHealth() {
    return {
      ...super.getHealth(),
      reason: 'CUSTOM_BOT_RUNTIME_ENABLED is false and no isolated container/sandbox runtime is configured.',
      requirements: [
        'Provision an isolated container/microVM runtime (e.g., Docker with rootless/gVisor, Firecracker, Kubernetes, or a verified Pterodactyl custom-bot egg with SFTP/file transfer).',
        'Configure CPU, memory, storage, and egress network limits per customer deployment.',
        'Ensure zero access to host filesystem, Express process, PostgreSQL DATABASE_URL, or platform secrets.',
        'Implement and verify deploy, stop, restart, status, logs, remove, and reconcile operations.',
      ],
    };
  }
}

let activeAdapter = new DisabledCustomBotRuntimeAdapter();

function getRuntimeAdapter() {
  if (!env.customBots.runtimeEnabled) {
    return new DisabledCustomBotRuntimeAdapter();
  }
  return activeAdapter;
}

function setRuntimeAdapter(adapter) {
  activeAdapter = adapter || new DisabledCustomBotRuntimeAdapter();
}

module.exports = {
  CustomBotRuntimeAdapter,
  DisabledCustomBotRuntimeAdapter,
  getRuntimeAdapter,
  setRuntimeAdapter,
};

