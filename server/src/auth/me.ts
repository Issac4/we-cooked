import type { MeResponse } from '@wecooked/shared';
import type { CurrentUser } from '../env.js';

/** The signed-in member as the website sees them. */
export function toMe(user: CurrentUser): NonNullable<MeResponse['user']> {
  return { id: user.id, username: user.username, passwordResetAt: user.passwordResetAt };
}
