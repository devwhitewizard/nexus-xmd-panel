const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { env } = require('../config/env');
const { BadRequestError } = require('./errors');

function getStorageRoot() {
  return path.resolve(env.customBots.storageDir);
}

function resolvePrivatePath(storageKey) {
  if (typeof storageKey !== 'string' || !storageKey || storageKey.includes('..') || path.isAbsolute(storageKey)) {
    throw new BadRequestError('Invalid storage key', {}, 'INVALID_STORAGE_KEY');
  }
  const root = getStorageRoot();
  const resolved = path.resolve(root, storageKey);
  if (!resolved.startsWith(root + path.sep)) {
    throw new BadRequestError('Storage key escapes private storage root', {}, 'INVALID_STORAGE_KEY');
  }
  return resolved;
}

/**
 * Store a validated archive buffer in private disk storage outside web directories.
 */
async function saveArchiveBuffer(botId, versionNumber, buffer) {
  const randomSuffix = crypto.randomBytes(8).toString('hex');
  const storageKey = path.posix.join(String(botId), `v${versionNumber}-${randomSuffix}.zip`);
  const targetPath = resolvePrivatePath(storageKey);
  await fs.promises.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o750 });
  await fs.promises.writeFile(targetPath, buffer, { mode: 0o640 });
  return { storageKey };
}

/**
 * Check whether an archive artifact exists in private storage.
 */
async function archiveExists(storageKey) {
  try {
    const targetPath = resolvePrivatePath(storageKey);
    await fs.promises.access(targetPath, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  getStorageRoot,
  resolvePrivatePath,
  saveArchiveBuffer,
  archiveExists,
};

