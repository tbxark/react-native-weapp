import { Image as RNImage } from 'react-native';
import { Directory, EncodingType, File, Paths } from 'expo-file-system';
import { SaveFormat } from 'expo-image-manipulator';
import * as Sharing from 'expo-sharing';
export const mediaSurface = { RNImage, Directory, EncodingType, File, Paths, SaveFormat, Sharing };
