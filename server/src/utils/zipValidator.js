const crypto = require('crypto');
const path = require('path');
const { BadRequestError } = require('./errors');

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;
const MAX_COMMENT_LENGTH = 65535;
const MAX_COMPRESSION_RATIO = 100;

/**
 * Normalize an archive entry path and reject any path traversal or unsafe patterns.
 */
function validateEntryPath(rawName) {
  if (typeof rawName !== 'string' || rawName.length === 0) {
    throw new BadRequestError('Archive contains an empty entry path', {}, 'UNSAFE_ARCHIVE_ENTRY');
  }
  if (rawName.includes('\0')) {
    throw new BadRequestError('Archive contains null bytes in path', {}, 'UNSAFE_ARCHIVE_ENTRY');
  }
  if (rawName.includes('\\')) {
    throw new BadRequestError('Archive entry must not contain backslashes', { entry: rawName }, 'UNSAFE_ARCHIVE_ENTRY');
  }
  if (rawName.startsWith('/') || /^[A-Za-z]:/.test(rawName)) {
    throw new BadRequestError('Archive entry must not use absolute paths', { entry: rawName }, 'UNSAFE_ARCHIVE_ENTRY');
  }

  const segments = rawName.split('/').filter((s) => s.length > 0);
  if (segments.some((seg) => seg === '..' || seg === '.')) {
    throw new BadRequestError('Archive entry contains path traversal', { entry: rawName }, 'ARCHIVE_PATH_TRAVERSAL');
  }

  const normalized = path.posix.normalize(rawName.replace(/\/+$/, ''));
  if (!normalized || normalized === '.' || normalized.startsWith('..')) {
    throw new BadRequestError('Archive entry resolves outside root', { entry: rawName }, 'ARCHIVE_PATH_TRAVERSAL');
  }

  return normalized;
}

/**
 * Locate End of Central Directory (EOCD) record in a ZIP buffer.
 */
function findEocdOffset(buffer) {
  const minOffset = Math.max(0, buffer.length - 22 - MAX_COMMENT_LENGTH);
  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) {
      const commentLen = buffer.readUInt16LE(offset + 20);
      if (offset + 22 + commentLen === buffer.length) {
        return offset;
      }
    }
  }
  return -1;
}

/**
 * Validate a ZIP archive buffer strictly from its Central Directory without extracting or executing anything.
 * Returns archive metadata, file manifest, and SHA-256 checksum.
 */
function validateZipArchive(buffer, {
  maxUploadBytes = 10 * 1024 * 1024,
  maxUncompressedBytes = 50 * 1024 * 1024,
  maxFiles = 500,
  entryPoint = null,
} = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new BadRequestError('Uploaded archive is empty', {}, 'EMPTY_ARCHIVE');
  }
  if (buffer.length > maxUploadBytes) {
    throw new BadRequestError(
      `Archive exceeds maximum upload size of ${maxUploadBytes} bytes`,
      { sizeBytes: buffer.length, maxUploadBytes },
      'ARCHIVE_TOO_LARGE'
    );
  }
  if (buffer.length < 22 || buffer.readUInt32LE(0) !== LOCAL_FILE_SIGNATURE) {
    throw new BadRequestError('Invalid ZIP archive format', {}, 'INVALID_ARCHIVE_FORMAT');
  }

  const eocdOffset = findEocdOffset(buffer);
  if (eocdOffset < 0) {
    throw new BadRequestError('Corrupt or unsupported ZIP archive (missing EOCD)', {}, 'INVALID_ARCHIVE_FORMAT');
  }

  const diskNumber = buffer.readUInt16LE(eocdOffset + 4);
  const centralDirDisk = buffer.readUInt16LE(eocdOffset + 6);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (diskNumber !== 0 || centralDirDisk !== 0) {
    throw new BadRequestError('Multi-disk ZIP archives are not supported', {}, 'UNSUPPORTED_ARCHIVE_STRUCTURE');
  }
  if (totalEntries === 0) {
    throw new BadRequestError('ZIP archive contains no entries', {}, 'EMPTY_ARCHIVE');
  }
  if (totalEntries > maxFiles) {
    throw new BadRequestError(
      `Archive contains too many entries (${totalEntries} > ${maxFiles})`,
      { totalEntries, maxFiles },
      'ARCHIVE_TOO_MANY_FILES'
    );
  }
  if (centralDirOffset + centralDirSize > eocdOffset) {
    throw new BadRequestError('Corrupt ZIP central directory bounds', {}, 'INVALID_ARCHIVE_FORMAT');
  }

  let cursor = centralDirOffset;
  let totalUncompressedBytes = 0;
  let fileCount = 0;
  const seenFiles = new Set();
  const files = [];

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > eocdOffset || buffer.readUInt32LE(cursor) !== CENTRAL_DIR_SIGNATURE) {
      throw new BadRequestError('Corrupt ZIP central directory entry', { index: i }, 'INVALID_ARCHIVE_FORMAT');
    }

    const versionMadeBy = buffer.readUInt16LE(cursor + 4);
    const flags = buffer.readUInt16LE(cursor + 8);
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const externalAttrs = buffer.readUInt32LE(cursor + 38);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const entryEnd = cursor + 46 + fileNameLen + extraLen + commentLen;
    if (entryEnd > centralDirOffset + centralDirSize) {
      throw new BadRequestError('ZIP entry extends beyond central directory', { index: i }, 'INVALID_ARCHIVE_FORMAT');
    }
    if (localHeaderOffset + 30 > centralDirOffset || buffer.readUInt32LE(localHeaderOffset) !== LOCAL_FILE_SIGNATURE) {
      throw new BadRequestError('ZIP local file header mismatch', { index: i }, 'INVALID_ARCHIVE_FORMAT');
    }

    if ((flags & 0x0001) !== 0) {
      throw new BadRequestError('Encrypted ZIP entries are not allowed', {}, 'ENCRYPTED_ARCHIVE_REJECTED');
    }
    if (compressionMethod !== 0 && compressionMethod !== 8) {
      throw new BadRequestError(
        `Unsupported ZIP compression method (${compressionMethod})`,
        { compressionMethod },
        'UNSUPPORTED_ARCHIVE_COMPRESSION'
      );
    }

    const rawName = buffer.toString('utf8', cursor + 46, cursor + 46 + fileNameLen);
    const isDirectory = rawName.endsWith('/');

    // Reject Unix symlinks: (externalAttrs >>> 16) & 0o170000 === 0o120000
    const unixMode = (externalAttrs >>> 16) & 0o170000;
    const hostOs = versionMadeBy >> 8;
    if ((hostOs === 3 || hostOs === 19 || unixMode !== 0) && unixMode === 0o120000) {
      throw new BadRequestError('Symbolic links are not allowed in archives', { entry: rawName }, 'ARCHIVE_SYMLINK_REJECTED');
    }

    const normalized = validateEntryPath(rawName);

    if (!isDirectory) {
      if (compressedSize === 0 && uncompressedSize > 0) {
        throw new BadRequestError('Suspicious zero-compressed-size entry detected', { entry: normalized }, 'ARCHIVE_BOMB_DETECTED');
      }
      if (
        uncompressedSize > 1024 * 1024 &&
        compressedSize > 0 &&
        uncompressedSize / compressedSize > MAX_COMPRESSION_RATIO
      ) {
        throw new BadRequestError(
          'Suspicious compression ratio detected (potential archive bomb)',
          { entry: normalized },
          'ARCHIVE_BOMB_DETECTED'
        );
      }

      totalUncompressedBytes += uncompressedSize;
      if (totalUncompressedBytes > maxUncompressedBytes) {
        throw new BadRequestError(
          `Uncompressed archive size exceeds limit (${maxUncompressedBytes} bytes)`,
          { totalUncompressedBytes, maxUncompressedBytes },
          'ARCHIVE_BOMB_DETECTED'
        );
      }

      if (seenFiles.has(normalized)) {
        throw new BadRequestError('Duplicate file path in archive', { entry: normalized }, 'DUPLICATE_ARCHIVE_ENTRY');
      }
      seenFiles.add(normalized);
      fileCount += 1;
      files.push({ path: normalized, sizeBytes: uncompressedSize });
    }

    cursor = entryEnd;
  }

  if (fileCount === 0) {
    throw new BadRequestError('ZIP archive contains no files', {}, 'EMPTY_ARCHIVE');
  }

  let entryPointVerified = false;
  if (entryPoint) {
    const normalizedEntry = validateEntryPath(entryPoint);
    if (!seenFiles.has(normalizedEntry)) {
      throw new BadRequestError(
        `Configured entry point "${normalizedEntry}" was not found in the ZIP archive`,
        { entryPoint: normalizedEntry },
        'ENTRY_POINT_NOT_FOUND'
      );
    }
    entryPointVerified = true;
  }

  const sha256Checksum = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    archiveFormat: 'zip',
    fileSizeBytes: buffer.length,
    uncompressedSizeBytes: totalUncompressedBytes,
    fileCount,
    sha256Checksum,
    entryPointVerified,
    files: files.slice(0, 200),
  };
}

module.exports = {
  validateZipArchive,
  validateEntryPath,
};

