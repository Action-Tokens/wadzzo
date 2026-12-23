import { MediaType } from "@wadzzo/db";
import type { UploadEndpoint } from "@wadzzo/storage";
import { Box, ImageIcon, Music, Video } from "lucide-react";

/** The kinds of file a store item can be, and where each uploads. */
export const MEDIA_KINDS: {
  type: MediaType;
  label: string;
  icon: typeof ImageIcon;
  endpoint: UploadEndpoint;
  hint?: string;
}[] = [
  { type: MediaType.IMAGE, label: "Image", icon: ImageIcon, endpoint: "imageUploader" },
  { type: MediaType.VIDEO, label: "Video", icon: Video, endpoint: "videoUploader" },
  { type: MediaType.MUSIC, label: "Audio", icon: Music, endpoint: "musicUploader" },
  {
    type: MediaType.THREE_D,
    label: "3D",
    icon: Box,
    endpoint: "modelUploader",
    hint: "3D model: GLB or OBJ",
  },
];

/** The token picture: PNG or JPG, under 1 MB. */
export const MAX_THUMB = 1024 * 1024;
