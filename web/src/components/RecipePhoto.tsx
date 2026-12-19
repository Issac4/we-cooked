import { photoUrl } from '@wecooked/shared';
import { tintFor } from '../lib/recipes';
import { PotIcon } from './ui';

/** Cover photo, or a warm placeholder with a pot when there is none. */
export function RecipePhoto({
  id,
  photo,
  size = 'thumb',
  className = '',
  iconSize = 40,
}: {
  id: number;
  photo: string | null;
  size?: 'thumb' | 'full';
  className?: string;
  iconSize?: number;
}) {
  if (photo) {
    return <img src={photoUrl(photo, size)} alt="" loading="lazy" className={`object-cover ${className}`} />;
  }
  return (
    <div className={`wc-placeholder flex items-center justify-center text-[#8A7F6E] ${className}`} style={{ background: tintFor(id) }}>
      <PotIcon size={iconSize} />
    </div>
  );
}
