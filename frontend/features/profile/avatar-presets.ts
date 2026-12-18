import { Asset } from 'expo-asset';

import { avatarGroups } from '../../../miniprogram/utils/avatar-presets';
import type { AvatarAsset } from '@/types/auth';

// Metro requires static image references, including for the web export.
export const avatarSources: Record<string, number> = {
  'girl-braids': require('../../../miniprogram/assets/avatars/girl-braids.jpg'),
  'girl-sundress': require('../../../miniprogram/assets/avatars/girl-sundress.jpg'),
  'girl-earmuffs': require('../../../miniprogram/assets/avatars/girl-earmuffs.jpg'),
  'girl-beret': require('../../../miniprogram/assets/avatars/girl-beret.jpg'),
  'girl-buns': require('../../../miniprogram/assets/avatars/girl-buns.jpg'),
  'girl-ponytail': require('../../../miniprogram/assets/avatars/girl-ponytail.jpg'),
  'girl-glasses': require('../../../miniprogram/assets/avatars/girl-glasses.jpg'),
  'girl-strawhat': require('../../../miniprogram/assets/avatars/girl-strawhat.jpg'),
  'girl-bow': require('../../../miniprogram/assets/avatars/girl-bow.jpg'),
  'boy-shirt': require('../../../miniprogram/assets/avatars/boy-shirt.jpg'),
  'boy-cap': require('../../../miniprogram/assets/avatars/boy-cap.jpg'),
  'boy-glasses': require('../../../miniprogram/assets/avatars/boy-glasses.jpg'),
  'boy-headphones': require('../../../miniprogram/assets/avatars/boy-headphones.jpg'),
  'boy-beanie': require('../../../miniprogram/assets/avatars/boy-beanie.jpg'),
  'boy-overalls': require('../../../miniprogram/assets/avatars/boy-overalls.jpg'),
  'boy-headband': require('../../../miniprogram/assets/avatars/boy-headband.jpg'),
  'boy-bowtie': require('../../../miniprogram/assets/avatars/boy-bowtie.jpg'),
  'boy-raincoat': require('../../../miniprogram/assets/avatars/boy-raincoat.jpg'),
  cat: require('../../../miniprogram/assets/avatars/cat.jpg'),
  bunny: require('../../../miniprogram/assets/avatars/bunny.jpg'),
  panda: require('../../../miniprogram/assets/avatars/panda.jpg'),
  puppy: require('../../../miniprogram/assets/avatars/puppy.jpg'),
  koala: require('../../../miniprogram/assets/avatars/koala.jpg'),
  penguin: require('../../../miniprogram/assets/avatars/penguin.jpg'),
  fox: require('../../../miniprogram/assets/avatars/fox.jpg'),
  bear: require('../../../miniprogram/assets/avatars/bear.jpg'),
  chick: require('../../../miniprogram/assets/avatars/chick.jpg'),
  sunflower: require('../../../miniprogram/assets/avatars/sunflower.jpg'),
  cactus: require('../../../miniprogram/assets/avatars/cactus.jpg'),
  tulip: require('../../../miniprogram/assets/avatars/tulip.jpg'),
  daisy: require('../../../miniprogram/assets/avatars/daisy.jpg'),
  clover: require('../../../miniprogram/assets/avatars/clover.jpg'),
  strawberry: require('../../../miniprogram/assets/avatars/strawberry.jpg'),
  succulent: require('../../../miniprogram/assets/avatars/succulent.jpg'),
  sakura: require('../../../miniprogram/assets/avatars/sakura.jpg'),
  orange: require('../../../miniprogram/assets/avatars/orange.jpg'),
  'snow-peak': require('../../../miniprogram/assets/avatars/snow-peak.jpg'),
  sunset: require('../../../miniprogram/assets/avatars/sunset.jpg'),
  cottage: require('../../../miniprogram/assets/avatars/cottage.jpg'),
  rainbow: require('../../../miniprogram/assets/avatars/rainbow.jpg'),
  lighthouse: require('../../../miniprogram/assets/avatars/lighthouse.jpg'),
  moonlight: require('../../../miniprogram/assets/avatars/moonlight.jpg'),
  island: require('../../../miniprogram/assets/avatars/island.jpg'),
  balloon: require('../../../miniprogram/assets/avatars/balloon.jpg'),
  windmill: require('../../../miniprogram/assets/avatars/windmill.jpg'),
};

export { avatarGroups };

export async function loadPreset(id: string): Promise<AvatarAsset> {
  const [asset] = await Asset.loadAsync(avatarSources[id]);
  return { uri: asset.localUri || asset.uri, fileName: id + '.jpg', mimeType: 'image/jpeg' };
}
