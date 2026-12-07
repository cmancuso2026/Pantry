/**
 * Normalizes an uploaded photo: honours EXIF orientation, then strips all metadata
 * (EXIF/GPS/ICC comments), caps the long edge at 2000px, and re-encodes
 * (PNG stays PNG so screenshots stay crisp; everything else becomes JPEG).
 */
import sharp, { type Metadata } from "sharp";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_EDGE = 2000;

export class ImageError extends Error {}

export async function processImage(input: Buffer): Promise<{ data: Buffer; contentType: string; width: number; height: number }> {
  if (input.length > MAX_UPLOAD_BYTES) throw new ImageError("Each photo must be 10 MB or smaller.");
  let meta: Metadata;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw new ImageError("Couldn't read this photo. Try a JPEG or PNG (on iPhone, a screenshot of the photo works).");
  }
  if (!meta.format || !["jpeg", "png", "webp", "heif", "gif", "tiff"].includes(meta.format)) {
    throw new ImageError("Unsupported image type. Use JPEG, PNG, or HEIC.");
  }
  const png = meta.format === "png";
  let pipeline = sharp(input, { failOn: "error" }).rotate().resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true });
  pipeline = png ? pipeline.png({ compressionLevel: 9 }) : pipeline.jpeg({ quality: 85, mozjpeg: true });
  try {
    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
    return { data, contentType: png ? "image/png" : "image/jpeg", width: info.width, height: info.height };
  } catch {
    throw new ImageError("Couldn't process this photo. Try a JPEG or PNG.");
  }
}
