import { type ImagePickerOptions, launchCameraAsync } from 'expo-image-picker';
export const cameraOptions: ImagePickerOptions = { mediaTypes: 'images', quality: 1 };
export const pickerSurface = { launchCameraAsync };
