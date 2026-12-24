// The player's look-alikes (shared/font-ts/like.ts) with what the user said of a name (choices.ts).
import * as Like from '../../../../../shared/font-ts/like';
import { likeFor, refusalsOf, refuserOf, setLike } from './choices';

export { _forgetLooks } from '../../../../../shared/font-ts/like';
export type { HereFont, LikeCtx, LikeOffer } from '../../../../../shared/font-ts/like';
export type LikeDeps = Omit<Like.LikeDeps, 'word'>;
const word: Like.LikeWord = { likeFor, refusalsOf, refuserOf, setLike };
export const offersFor = (asked: string, c: Like.LikeCtx, d: LikeDeps, max?: number): ReturnType<typeof Like.offersFor> => Like.offersFor(asked, c, { ...d, word }, max);
export const takeLike = (asked: string, c: Like.LikeCtx, d: LikeDeps): ReturnType<typeof Like.takeLike> => Like.takeLike(asked, c, { ...d, word });
