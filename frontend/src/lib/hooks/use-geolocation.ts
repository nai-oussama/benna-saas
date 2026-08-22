"use client";

import { useCallback, useState } from "react";

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export type GeolocationStatus =
  | "idle"
  | "unsupported"
  | "locating"
  | "granted"
  | "denied"
  | "unavailable";

interface UseGeolocationResult {
  coords: Coordinates | null;
  status: GeolocationStatus;
  /** Triggers the browser permission prompt. Never called automatically. */
  request: () => void;
}

/**
 * Location is opt-in and request-scoped: nothing is read until the visitor
 * presses "Use my location", and the coordinates live in component state
 * for the length of the visit only — they're sent to the API to compute a
 * distance and never stored, here or server-side.
 *
 * The distinct denied/unavailable statuses exist because they need
 * different copy: one is a decision the visitor can reverse in their
 * browser, the other is a device failure they can only retry.
 */
export function useGeolocation(): UseGeolocationResult {
  const [coords, setCoords] = useState<Coordinates | null>(null);
  const [status, setStatus] = useState<GeolocationStatus>("idle");

  const request = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setStatus("unsupported");
      return;
    }

    setStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoords({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setStatus("granted");
      },
      (error) => {
        setStatus(
          error.code === error.PERMISSION_DENIED ? "denied" : "unavailable",
        );
      },
      // A street-level fix is plenty for "how far is this restaurant", and
      // the low-accuracy provider answers in a second or two instead of
      // waiting on a GPS lock.
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  }, []);

  return { coords, status, request };
}
