export const ENGAGEMENT_POINTS = {
  POST_CREATED: 5,
  LIKE_GIVEN: 2,
  LIKE_RECEIVED: 3,
  COMMENT_GIVEN: 3,
  COMMENT_RECEIVED: 4,
};

const VIRTUAL_EMAIL_SUFFIX = '@virtual.ig.local';

export function isVirtualUserDoc(user) {
  if (!user) return false;
  if (user.isVirtual === true || user.isFake === true) return true;
  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  return email.endsWith(VIRTUAL_EMAIL_SUFFIX);
}

export function isRealUserDoc(user) {
  return !isVirtualUserDoc(user);
}

// MongoDB aggregation expression: 1 for real user, 0 for seeded virtual/fake user.
export function buildIsRealUserExpr(prefix = '') {
  const f = (name) => (prefix ? `$${prefix}.${name}` : `$${name}`);
  return {
    $cond: [
      {
        $or: [
          { $eq: [f('isVirtual'), true] },
          { $eq: [f('isFake'), true] },
          {
            $regexMatch: {
              input: { $ifNull: [f('email'), ''] },
              regex: '@virtual\\.ig\\.local$',
              options: 'i',
            },
          },
        ],
      },
      0,
      1,
    ],
  };
}

export function buildHasCheckMarkExpr(prefix = '') {
  const f = (name) => (prefix ? `$${prefix}.${name}` : `$${name}`);
  return {
    $cond: [{ $eq: [f('checkMark'), true] }, 1, 0],
  };
}

export function buildScoreExpr(prefix = '') {
  const f = (name) => (prefix ? `$${prefix}.${name}` : `$${name}`);
  return {
    $ifNull: [f('recommendationScore'), 0],
  };
}

export function compareRankedUsers(a, b) {
  const realDiff = (isRealUserDoc(b) ? 1 : 0) - (isRealUserDoc(a) ? 1 : 0);
  if (realDiff !== 0) return realDiff;
  const checkDiff = (b?.checkMark ? 1 : 0) - (a?.checkMark ? 1 : 0);
  if (checkDiff !== 0) return checkDiff;
  const scoreDiff = (Number(b?.recommendationScore) || 0) - (Number(a?.recommendationScore) || 0);
  if (scoreDiff !== 0) return scoreDiff;
  return 0;
}
