import { MAX_AVATAR_BYTES } from "../../shared/avatar.ts";
import { apiFetch } from "./api.ts";

const SIZE = 256;

/**
 * Cuts the middle square out of a photo and makes it small. Drawing it again
 * also drops hidden data such as where the photo was taken.
 */
export async function makeAvatarImage(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    // JPEG has no transparency: it would turn black
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.drawImage(
      img,
      (img.naturalWidth - side) / 2,
      (img.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      SIZE,
      SIZE
    );
    for (const quality of [0.85, 0.6]) {
      const blob = await new Promise<Blob | null>((done) =>
        canvas.toBlob(done, "image/jpeg", quality)
      );
      if (blob && blob.size <= MAX_AVATAR_BYTES) return blob;
    }
    throw new Error("Too large");
  } catch {
    throw new Error("This picture cannot be used. Try another one.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Returns the value to save as the profile's avatar. */
export async function uploadAvatarImage(image: Blob, token: string): Promise<string> {
  const res = await apiFetch<{ avatar: string }>("/api/avatars", token, {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: image,
  });
  return res.avatar;
}
