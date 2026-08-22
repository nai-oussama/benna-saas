"use client";

import { useId, useRef, useState } from "react";
import { ImageIcon, Loader2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api/client";
import {
  ACCEPTED_IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  uploadImage,
} from "@/lib/api/uploads";
import { useAuth } from "@/lib/auth/auth-context";
import { cn } from "@/lib/utils";

/**
 * An image field that takes a file *or* a URL, because both are real
 * workflows: someone photographing a dish on their phone has a file, and
 * someone whose photos already live in a CDN has a link. Uploading writes
 * into the same string the text box holds, so everything downstream —
 * the form payload, the DTO, the database column — stays one URL and
 * knows nothing about how it got there.
 *
 * The upload happens immediately on picking a file, not on form submit:
 * the preview is the confirmation that the right image was chosen, and it
 * can't be shown until the file exists somewhere the browser can load.
 */
export function ImageUploadField({
  label,
  value,
  onChange,
  disabled = false,
  helpText,
  previewClassName,
}: {
  label: string;
  value: string;
  onChange: (url: string) => void;
  disabled?: boolean;
  helpText?: string;
  previewClassName?: string;
}) {
  const { token } = useAuth();
  const fieldId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Tracked separately from `value` so a broken URL shows the placeholder
  // instead of a broken-image icon, and so pasting a new URL clears it.
  const [isBroken, setIsBroken] = useState(false);

  async function handleFile(file: File | undefined) {
    if (!file || !token) return;
    setError(null);

    // Checked here as well as server-side, purely so a 6 MB photo fails
    // instantly instead of after uploading all 6 MB of it.
    if (file.size > MAX_IMAGE_BYTES) {
      setError(
        `That image is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`,
      );
      return;
    }

    setIsUploading(true);
    try {
      const uploaded = await uploadImage(file, token);
      setIsBroken(false);
      onChange(uploaded.url);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Couldn't upload that image.",
      );
    } finally {
      setIsUploading(false);
      // Cleared so picking the *same* file again still fires onChange —
      // an input keeps its value otherwise and the second pick is silent.
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${fieldId}-url`}>{label}</Label>

      <div className="flex items-start gap-3">
        <div
          className={cn(
            "flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted",
            previewClassName,
          )}
        >
          {value && !isBroken ? (
            // eslint-disable-next-line @next/next/no-img-element -- arbitrary remote or self-hosted URLs; next/image would need every host allow-listed.
            <img
              src={value}
              alt=""
              className="size-full object-cover"
              onError={() => setIsBroken(true)}
            />
          ) : (
            <ImageIcon aria-hidden className="size-5 text-muted-foreground" />
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Input
            id={`${fieldId}-url`}
            type="url"
            placeholder="Paste an image URL, or upload a file"
            disabled={disabled || isUploading}
            value={value}
            onChange={(event) => {
              setIsBroken(false);
              setError(null);
              onChange(event.target.value);
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              id={`${fieldId}-file`}
              type="file"
              accept={ACCEPTED_IMAGE_TYPES.join(",")}
              className="sr-only"
              disabled={disabled || isUploading}
              onChange={(event) => void handleFile(event.target.files?.[0])}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || isUploading}
              onClick={() => inputRef.current?.click()}
            >
              {isUploading ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Upload />
              )}
              {isUploading ? "Uploading…" : "Upload image"}
            </Button>
            {value ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled || isUploading}
                onClick={() => {
                  setIsBroken(false);
                  onChange("");
                }}
              >
                <X />
                Remove
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {error ? (
        <p className="text-xs text-destructive">{error}</p>
      ) : isBroken && value ? (
        <p className="text-xs text-destructive">
          That URL didn&apos;t load as an image.
        </p>
      ) : helpText ? (
        <p className="text-xs text-muted-foreground">{helpText}</p>
      ) : (
        <p className="text-xs text-muted-foreground">
          PNG, JPEG or WebP, up to {MAX_IMAGE_BYTES / 1024 / 1024} MB.
        </p>
      )}
    </div>
  );
}
