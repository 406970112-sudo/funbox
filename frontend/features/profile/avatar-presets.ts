import { Asset } from 'expo-asset';

import { avatarGroups } from '../../../miniprogram/utils/avatar-presets';
import type { AvatarAsset } from '@/types/auth';

// Metro requires static image references, including for the web export.
export const avatarSources: Record<string, number> = {
  'girl-braids': require('../../../miniprogram/assets/avatars/girl-braids.jpg'),
  'girl-sundress': require('../../../miniprogram/assets/avatars/girl-sundress.jpg'),
  'girl-earmuffs': require('../../../miniprogram/assets/avatars/girl-earmuffs.jpg'),
  'boy-shirt': require('../../../miniprogram/assets/avatars/boy-shirt.jpg'),
  'boy-cap': require('../../../miniprogram/assets/avatars/boy-cap.jpg'),
  'boy-glasses': require('../../../miniprogram/assets/avatars/boy-glasses.jpg'),
  cat: require('../../../miniprogram/assets/avatars/cat.jpg'),
  bunny: require('../../../miniprogram/assets/avatars/bunny.jpg'),
  panda: require('../../../miniprogram/assets/avatars/panda.jpg'),
  sunflower: require('../../../miniprogram/assets/avatars/sunflower.jpg'),
  cactus: require('../../../miniprogram/assets/avatars/cactus.jpg'),
  tulip: require('../../../miniprogram/assets/avatars/tulip.jpg'),
};

export { avatarGroups };

export async function loadPreset(id: string): Promise<AvatarAsset> {
  const [asset] = await Asset.loadAsync(avatarSources[id]);
  return { uri: asset.localUri || asset.uri, fileName: id + '.jpg', mimeType: 'image/jpeg' };
}
