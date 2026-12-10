/** Shared (client + server) upload validation rules. */
export const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
export const DEFAULT_MAX_UPLOAD_MB = 200;

export type UploadValidationError =
  | { code: "not_pdf"; message: string }
  | { code: "too_large"; message: string }
  | { code: "empty"; message: string };

export function validateUploadMeta(
  file: { name: string; size: number; type?: string },
  maxBytes: number,
): UploadValidationError | null {
  if (file.size === 0) return { code: "empty", message: "The file is empty." };
  const looksPdf = /\.pdf$/i.test(file.name) || file.type === "application/pdf";
  if (!looksPdf) return { code: "not_pdf", message: "Only PDF files are supported." };
  if (file.type && file.type !== "application/pdf" && file.type !== "application/x-pdf" && file.type !== "") {
    return { code: "not_pdf", message: `Unsupported file type (${file.type}).` };
  }
  if (file.size > maxBytes) {
    return {
      code: "too_large",
      message: `File is ${(file.size / 1024 / 1024).toFixed(1)} MB; the limit is ${Math.round(maxBytes / 1024 / 1024)} MB.`,
    };
  }
  return null;
}

/** Checks the "%PDF-" signature within the first 1024 bytes (as the PDF spec allows). */
export function hasPdfSignature(head: Uint8Array): boolean {
  const limit = Math.min(head.length - PDF_MAGIC.length, 1024);
  for (let i = 0; i <= limit; i++) {
    let match = true;
    for (let j = 0; j < PDF_MAGIC.length; j++) {
      if (head[i + j] !== PDF_MAGIC[j]) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}
