import { Asset } from 'expo-asset';

import { avatarGroups } from '../../../miniprogram/utils/avatar-presets';
import type { AvatarAsset } from '@/types/auth';

// Metro requires static image references, including for the web export.
export const avatarSources: Record<string, number> = {
  'girl-braids': require('../../assets/avatars/girl-braids.jpg'),
  'girl-sundress': require('../../assets/avatars/girl-sundress.jpg'),
  'girl-earmuffs': require('../../assets/avatars/girl-earmuffs.jpg'),
  'girl-beret': require('../../assets/avatars/girl-beret.jpg'),
  'girl-buns': require('../../assets/avatars/girl-buns.jpg'),
  'girl-ponytail': require('../../assets/avatars/girl-ponytail.jpg'),
  'girl-glasses': require('../../assets/avatars/girl-glasses.jpg'),
  'girl-strawhat': require('../../assets/avatars/girl-strawhat.jpg'),
  'girl-bow': require('../../assets/avatars/girl-bow.jpg'),
  'boy-shirt': require('../../assets/avatars/boy-shirt.jpg'),
  'boy-cap': require('../../assets/avatars/boy-cap.jpg'),
  'boy-glasses': require('../../assets/avatars/boy-glasses.jpg'),
  'boy-headphones': require('../../assets/avatars/boy-headphones.jpg'),
  'boy-beanie': require('../../assets/avatars/boy-beanie.jpg'),
  'boy-overalls': require('../../assets/avatars/boy-overalls.jpg'),
  'boy-headband': require('../../assets/avatars/boy-headband.jpg'),
  'boy-bowtie': require('../../assets/avatars/boy-bowtie.jpg'),
  'boy-raincoat': require('../../assets/avatars/boy-raincoat.jpg'),
  cat: require('../../assets/avatars/cat.jpg'),
  bunny: require('../../assets/avatars/bunny.jpg'),
  panda: require('../../assets/avatars/panda.jpg'),
  puppy: require('../../assets/avatars/puppy.jpg'),
  koala: require('../../assets/avatars/koala.jpg'),
  penguin: require('../../assets/avatars/penguin.jpg'),
  fox: require('../../assets/avatars/fox.jpg'),
  bear: require('../../assets/avatars/bear.jpg'),
  chick: require('../../assets/avatars/chick.jpg'),
  sunflower: require('../../assets/avatars/sunflower.jpg'),
  cactus: require('../../assets/avatars/cactus.jpg'),
  tulip: require('../../assets/avatars/tulip.jpg'),
  daisy: require('../../assets/avatars/daisy.jpg'),
  clover: require('../../assets/avatars/clover.jpg'),
  strawberry: require('../../assets/avatars/strawberry.jpg'),
  succulent: require('../../assets/avatars/succulent.jpg'),
  sakura: require('../../assets/avatars/sakura.jpg'),
  orange: require('../../assets/avatars/orange.jpg'),
  'snow-peak': require('../../assets/avatars/snow-peak.jpg'),
  sunset: require('../../assets/avatars/sunset.jpg'),
  cottage: require('../../assets/avatars/cottage.jpg'),
  rainbow: require('../../assets/avatars/rainbow.jpg'),
  lighthouse: require('../../assets/avatars/lighthouse.jpg'),
  moonlight: require('../../assets/avatars/moonlight.jpg'),
  island: require('../../assets/avatars/island.jpg'),
  balloon: require('../../assets/avatars/balloon.jpg'),
  windmill: require('../../assets/avatars/windmill.jpg'),
};

export { avatarGroups };

export async function loadPreset(id: string): Promise<AvatarAsset> {
  const [asset] = await Asset.loadAsync(avatarSources[id]);
  return { uri: asset.localUri || asset.uri, fileName: id + '.jpg', mimeType: 'image/jpeg' };
}
