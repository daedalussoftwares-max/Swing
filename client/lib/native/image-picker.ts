/**
 * Image picker shim (replaces expo-image-picker).
 */
import {
  launchImageLibrary,
  type ImagePickerResponse,
} from 'react-native-image-picker';

type Asset = {
  uri: string;
  mimeType?: string;
  type?: 'image' | 'video';
  duration?: number;
};

type PickerResult = {
  canceled: boolean;
  assets: Asset[];
};

/**
 * Picking a photo needs no permission: Android uses the system Photo Picker
 * (PickVisualMedia) and iOS uses PHPicker, which only hand the app the one
 * photo the user chose. Asking for READ_MEDIA_IMAGES here would never show a
 * dialog (it isn't declared, by design — Google Play only allows it for apps
 * that need the whole library) and would block the picker. Kept so callers
 * stay unchanged.
 */
export async function requestMediaLibraryPermissionsAsync(): Promise<{
  granted: boolean;
}> {
  return { granted: true };
}

function mapResponse(response: ImagePickerResponse): PickerResult {
  if (response.didCancel || !response.assets?.length) {
    return { canceled: true, assets: [] };
  }
  return {
    canceled: false,
    assets: response.assets.map((a) => ({
      uri: a.uri ?? '',
      mimeType: a.type,
      type: a.type?.startsWith('video') ? 'video' : 'image',
      duration: a.duration,
    })),
  };
}

/**
 * Photos are always downscaled + re-encoded on the phone before upload:
 * longest side ≤ maxDimension (1600 px, or 1024 for square profile crops)
 * at JPEG quality ~0.8. That keeps uploads small (R2 storage, mobile data).
 * Location/camera metadata is removed by the server after upload
 * (r2storage.SanitizeImage), so privacy never depends on this step.
 */
export async function launchImageLibraryAsync(options: {
  mediaTypes?: string[];
  allowsEditing?: boolean;
  aspect?: [number, number];
  quality?: number;
  videoMaxDuration?: number;
  maxDimension?: number;
}): Promise<PickerResult> {
  const mediaType =
    options.mediaTypes?.includes('videos') &&
    options.mediaTypes?.includes('images')
      ? 'mixed'
      : options.mediaTypes?.includes('videos')
        ? 'video'
        : 'photo';

  const maxDimension = options.maxDimension ?? (options.aspect ? 1024 : 1600);
  const quality = Math.min(options.quality ?? 0.8, 0.8);
  const response = await launchImageLibrary({
    mediaType,
    quality: (Math.round(quality * 10) / 10) as 0 | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 0.9 | 1,
    maxWidth: maxDimension,
    maxHeight: maxDimension,
    includeExtra: false,
    selectionLimit: 1,
    videoQuality: 'medium',
  });
  return mapResponse(response);
}
