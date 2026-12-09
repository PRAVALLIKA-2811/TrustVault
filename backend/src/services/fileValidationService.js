import path from 'path';
import AdmZip from 'adm-zip';

export const ALLOWED_FILE_TYPES = {
  '.pdf': {
    mimeTypes: ['application/pdf'],
    canonicalMime: 'application/pdf',
    resourceType: 'raw'
  },
  '.docx': {
    mimeTypes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/octet-stream'
    ],
    canonicalMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    resourceType: 'raw'
  },
  '.txt': {
    mimeTypes: ['text/plain'],
    canonicalMime: 'text/plain',
    resourceType: 'raw'
  },
  '.png': {
    mimeTypes: ['image/png'],
    canonicalMime: 'image/png',
    resourceType: 'image'
  },
  '.jpg': {
    mimeTypes: ['image/jpeg'],
    canonicalMime: 'image/jpeg',
    resourceType: 'image'
  },
  '.jpeg': {
    mimeTypes: ['image/jpeg'],
    canonicalMime: 'image/jpeg',
    resourceType: 'image'
  },
  '.webp': {
    mimeTypes: ['image/webp'],
    canonicalMime: 'image/webp',
    resourceType: 'image'
  },
  '.gif': {
    mimeTypes: ['image/gif'],
    canonicalMime: 'image/gif',
    resourceType: 'image'
  }
};

/**
 * Validates and sanitizes client-supplied filenames, explicitly rejecting path traversal,
 * directory separators, null bytes, and control characters.
 */
export function validateFilename(rawName) {
  if (typeof rawName !== 'string' || rawName.trim().length === 0) {
    return { valid: false, error: 'Filename is required.' };
  }

  // Reject null bytes and ASCII control characters
  if (/[\x00-\x1f\x7f]/.test(rawName)) {
    return { valid: false, error: 'Invalid filename: control or null characters are forbidden.' };
  }

  // Reject explicit directory traversal, URL-encoded traversal, or path separator characters
  if (
    rawName.includes('..') ||
    rawName.includes('/') ||
    rawName.includes('\\') ||
    /%2f|%5c|%00/i.test(rawName)
  ) {
    return { valid: false, error: 'Invalid filename: path traversal or directory separators are forbidden.' };
  }

  // Reject Windows drive prefix like C:
  if (/^[a-zA-Z]:/.test(rawName)) {
    return { valid: false, error: 'Invalid filename: drive prefixes are forbidden.' };
  }

  const trimmed = rawName.trim();
  if (trimmed.length > 255) {
    return { valid: false, error: 'Filename exceeds maximum length of 255 characters.' };
  }

  const ext = path.extname(trimmed).toLowerCase();
  if (!ext || !ALLOWED_FILE_TYPES[ext]) {
    return {
      valid: false,
      error: 'Unsupported file type. Allowed formats: PDF, DOCX, TXT, PNG, JPG, JPEG, WEBP, GIF.'
    };
  }

  return { valid: true, safeName: trimmed, ext };
}

function startsWithBytes(buffer, bytes) {
  if (!buffer || buffer.length < bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (buffer[i] !== bytes[i]) return false;
  }
  return true;
}

function verifyPdfSignature(buffer) {
  // %PDF-
  return startsWithBytes(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d]);
}

function verifyPngSignature(buffer) {
  return startsWithBytes(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
}

function verifyJpegSignature(buffer) {
  return startsWithBytes(buffer, [0xff, 0xd8, 0xff]);
}

function verifyGifSignature(buffer) {
  if (!buffer || buffer.length < 6) return false;
  const header = buffer.subarray(0, 6).toString('ascii');
  return header === 'GIF87a' || header === 'GIF89a';
}

function verifyWebpSignature(buffer) {
  if (!buffer || buffer.length < 12) return false;
  return (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function verifyDocxSignature(buffer) {
  // DOCX is an OpenXML ZIP container starting with PK\x03\x04
  if (!startsWithBytes(buffer, [0x50, 0x4b, 0x03, 0x04])) {
    return false;
  }
  try {
    const zip = new AdmZip(buffer);
    const entryNames = zip.getEntries().map((e) => e.entryName);
    const hasContentTypes = entryNames.includes('[Content_Types].xml');
    const hasWordContent = entryNames.some((name) => name.startsWith('word/'));
    return hasContentTypes && hasWordContent;
  } catch {
    return false;
  }
}

function verifyTxtContent(buffer) {
  if (!buffer || buffer.length === 0) return false;
  // Reject binary null bytes
  if (buffer.includes(0x00)) return false;

  // Reject common executable/archive magic headers masquerading as .txt
  if (
    startsWithBytes(buffer, [0x4d, 0x5a]) || // MZ (PE/EXE)
    startsWithBytes(buffer, [0x7f, 0x45, 0x4c, 0x46]) || // ELF
    startsWithBytes(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d]) || // PDF
    startsWithBytes(buffer, [0x50, 0x4b, 0x03, 0x04]) // ZIP
  ) {
    return false;
  }

  // Ensure valid UTF-8 text without fatal decode errors
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    decoder.decode(buffer);
    return true;
  } catch {
    return false;
  }
}

/**
 * Verifies extension, declared MIME type, file size, and actual binary magic bytes.
 */
export function validateUploadedFile(file, maxFileSize) {
  if (!file) {
    return { valid: false, error: 'No document file was provided.' };
  }

  if (!file.buffer || file.size <= 0 || file.buffer.length <= 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }

  if (file.size > maxFileSize || file.buffer.length > maxFileSize) {
    return {
      valid: false,
      error: `File exceeds maximum allowed size of ${Math.round(maxFileSize / (1024 * 1024))} MB.`
    };
  }

  const nameCheck = validateFilename(file.originalname);
  if (!nameCheck.valid) {
    return nameCheck;
  }

  const spec = ALLOWED_FILE_TYPES[nameCheck.ext];
  const declaredMime = String(file.mimetype || '').toLowerCase().trim();
  if (!spec.mimeTypes.includes(declaredMime)) {
    return {
      valid: false,
      error: `MIME type "${declaredMime}" does not match extension "${nameCheck.ext}".`
    };
  }

  let signatureValid = false;
  switch (nameCheck.ext) {
    case '.pdf':
      signatureValid = verifyPdfSignature(file.buffer);
      break;
    case '.png':
      signatureValid = verifyPngSignature(file.buffer);
      break;
    case '.jpg':
    case '.jpeg':
      signatureValid = verifyJpegSignature(file.buffer);
      break;
    case '.gif':
      signatureValid = verifyGifSignature(file.buffer);
      break;
    case '.webp':
      signatureValid = verifyWebpSignature(file.buffer);
      break;
    case '.docx':
      signatureValid = verifyDocxSignature(file.buffer);
      break;
    case '.txt':
      signatureValid = verifyTxtContent(file.buffer);
      break;
    default:
      signatureValid = false;
  }

  if (!signatureValid) {
    return {
      valid: false,
      error: `File content signature does not match declared ${nameCheck.ext.toUpperCase()} format.`
    };
  }

  return {
    valid: true,
    safeName: nameCheck.safeName,
    ext: nameCheck.ext,
    mimeType: spec.canonicalMime,
    resourceType: spec.resourceType
  };
}
