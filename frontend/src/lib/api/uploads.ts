import { ApiError } from "./client";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000/api/v1";

export interface UploadedImage {
  /** Absolute URL, ready to store in logoUrl / coverImageUrl / imageUrl. */
  url: string;
  fileName: string;
  bytes: number;
}

/** Mirrors UploadsService's signature list — used for the file picker's
 * `accept` attribute so the OS dialog greys out what the API would
 * reject anyway. */
export const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * Deliberately not routed through `api.post` in client.ts: that helper
 * always sets Content-Type: application/json and JSON.stringifies the
 * body. A multipart upload needs the browser to set Content-Type itself,
 * boundary and all — setting it by hand is the classic way to get a
 * silently unparseable request.
 */
export async function uploadImage(
  file: File,
  token: string,
): Promise<UploadedImage> {
  const body = new FormData();
  body.append("file", file);

  const response = await fetch(`${API_BASE_URL}/uploads/image`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body,
    credentials: "include",
  });

  const json = (await response.json().catch(() => null)) as unknown;

  if (!response.ok) {
    const errorBody = json as {
      statusCode?: number;
      message?: string | string[];
      error?: string;
    } | null;
    const rawMessage = errorBody?.message ?? response.statusText;
    throw new ApiError(
      response.status,
      Array.isArray(rawMessage) ? rawMessage.join(", ") : rawMessage,
      errorBody?.error ?? "UploadFailed",
    );
  }

  // Same { success, data } envelope as every other endpoint.
  if (json !== null && typeof json === "object" && "data" in json) {
    return (json as { data: UploadedImage }).data;
  }
  return json as UploadedImage;
}
