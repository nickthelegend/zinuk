import { Buffer } from "buffer";
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat, type Action } from "expo-image-manipulator";

/**
 * A photo for a post, made small enough to keep the feed quick.
 *
 * The photo is cropped square, shrunk and saved as a JPEG of at most
 * {@link MAX_BYTES}. Zinuk's API stores it under its sha256, and the coin the
 * post launches records that same hash (`media_hash`), so anyone can check
 * the image a coin points at is the one that was posted.
 */
export const MAX_BYTES = 400_000;

export type Photo = { uri: string; bytes: Uint8Array; size: number; width: number; height: number; mime: string; poster?: string; seconds?: number };

const LADDER: readonly (readonly [number, number])[] = [
  [1080, 0.82],
  [960, 0.74],
  [800, 0.68],
  [640, 0.6],
  [480, 0.5],
];

export class PhotoError extends Error {}

export async function pickPhoto(from: "library" | "camera"): Promise<Photo | null> {
  if (from === "camera") {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new PhotoError("Zinuk needs the camera to take a photo. Allow it in Settings, or choose one from your photos.");
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 1, exif: false };
  const result =
    from === "camera"
      ? await ImagePicker.launchCameraAsync(options).catch((error: unknown) => {
          const text = error instanceof Error ? error.message : String(error);
          throw new PhotoError(/simulator|not available|unavailable/i.test(text) ? "This device has no camera. Choose a photo instead." : text);
        })
      : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.[0]) return null;
  return shrink(result.assets[0]);
}

async function shrink(asset: { uri: string; width: number; height: number }): Promise<Photo> {
  const side = Math.min(asset.width, asset.height);
  const crop: Action[] =
    asset.width !== asset.height && side > 0
      ? [{ crop: { originX: Math.floor((asset.width - side) / 2), originY: Math.floor((asset.height - side) / 2), width: side, height: side } }]
      : [];
  for (const [px, quality] of LADDER) {
    const width = side > 0 ? Math.min(px, side) : px;
    const out = await manipulateAsync(asset.uri, [...crop, { resize: { width } }], { compress: quality, format: SaveFormat.JPEG, base64: true });
    if (!out.base64) continue;
    const bytes = new Uint8Array(Buffer.from(out.base64.replace(/^data:[^,]*,/, ""), "base64"));
    if (bytes.length <= MAX_BYTES) return { uri: out.uri, bytes, size: bytes.length, width: out.width, height: out.height, mime: "image/jpeg" };
  }
  throw new PhotoError(`That photo is too detailed to post (over ${Math.round(MAX_BYTES / 1000)} kB even small). Try another.`);
}

/** The bytes behind a URL (Zinuk's own art, or a link someone pasted), for upload by hash. */
export async function bytesOf(url: string): Promise<{ bytes: Uint8Array; mime: string }> {
  const response = await fetch(url);
  if (!response.ok) throw new PhotoError(`Could not load that image (${response.status}).`);
  const mime = (response.headers.get("content-type") ?? "").split(";")[0]!.trim();
  if (!/^image\/(jpeg|png|webp)$|^video\/(mp4|webm|quicktime)$/.test(mime)) throw new PhotoError(`That link is ${mime || "not an image"}; Zinuk takes JPEG, PNG, WebP or a video clip.`);
  return { bytes: new Uint8Array(await response.arrayBuffer()), mime };
}

/** The largest clip Zinuk's API stores (apps/api/src/store.ts MAX_CLIP). */
export const MAX_CLIP = 60 * 1024 * 1024;

/** A video clip from the library, as bytes ready to store by hash. */
export async function pickClip(): Promise<Photo | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], allowsEditing: false, quality: 1 });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  const response = await fetch(asset.uri);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const mime = (asset.mimeType ?? response.headers.get("content-type") ?? "video/mp4").split(";")[0]!;
  if (!/^video\/(mp4|webm|quicktime)$/.test(mime)) throw new PhotoError(`That file is ${mime}; Zinuk takes MP4, WebM or MOV clips.`);
  if (bytes.length > MAX_CLIP) throw new PhotoError("That clip is over 60 MB. Trim it and try again.");
  const frame = await posterFrame(asset.uri).catch(() => null);
  return { uri: asset.uri, bytes, size: bytes.length, width: frame?.width ?? asset.width, height: frame?.height ?? asset.height, mime, poster: frame?.poster, seconds: frame?.seconds };
}

/**
 * A JPEG still of a clip (its frame at half a second, at most 720 px wide),
 * so the feed and the coin page show the clip before it plays. Web only: the
 * browser decodes the clip into a canvas. Native posts go up without one and
 * the screens fall back to the coin's own art.
 */
async function posterFrame(uri: string): Promise<{ poster: string; seconds: number; width: number; height: number } | null> {
  if (typeof document === "undefined") return null;
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = uri;
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error("clip could not be decoded"));
  });
  const seconds = Number.isFinite(video.duration) ? video.duration : 0;
  video.currentTime = Math.min(0.5, seconds / 2);
  await new Promise<void>((resolve) => {
    video.onseeked = () => resolve();
  });
  const scale = Math.min(1, 720 / (video.videoWidth || 720));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx || !canvas.width || !canvas.height) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return { poster: canvas.toDataURL("image/jpeg", 0.8), seconds: Math.round(seconds), width: canvas.width, height: canvas.height };
}
