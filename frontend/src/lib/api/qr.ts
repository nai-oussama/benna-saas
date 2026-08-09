import { api } from "./client";
import type { QrScanResult } from "./types";

export const qrApi = {
  // The session cookie is set by the backend as a side effect of this
  // call (Set-Cookie on the response) — nothing to store client-side.
  scan: (qrToken: string) =>
    api.post<QrScanResult>(`/qr/${qrToken}/scan`, undefined),
};
