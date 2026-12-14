import React from 'react';
import type { BiomeId, EncounterType, MainClassId } from '../../shared/types.js';
import { getBiomeArt, getBoonArt, getCardArt, getClassArt } from '../assets/manifest.js';

export interface AssetImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  kind: 'class' | 'biome' | 'card' | 'boon';
  assetKey: string;
}

export const AssetImage: React.FC<AssetImageProps> = ({ kind, assetKey, alt, ...rest }) => {
  let src: string;
  switch (kind) {
    case 'class':
      src = getClassArt(assetKey as MainClassId);
      break;
    case 'biome':
      src = getBiomeArt(assetKey as BiomeId);
      break;
    case 'card':
      src = getCardArt(assetKey as EncounterType);
      break;
    case 'boon':
    default:
      src = getBoonArt(assetKey);
      break;
  }

  return <img src={src} alt={alt ?? assetKey} loading="eager" {...rest} />;
};

export default AssetImage;
