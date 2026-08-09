import { io, type Socket } from "socket.io-client";

const SOCKET_URL =
  process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:3000";

/**
 * One connection per call site (kitchen dashboard, order status page),
 * not a shared singleton — the two subscribe with entirely different
 * credentials (staff JWT vs. customer session cookie) and have
 * independent lifecycles. `autoConnect: false` so the caller controls
 * exactly when the handshake happens (after mount, inside an effect).
 */
export function createSocket(): Socket {
  return io(SOCKET_URL, {
    withCredentials: true,
    autoConnect: false,
  });
}
