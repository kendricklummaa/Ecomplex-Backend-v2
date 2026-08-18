/**
 * iabTokenHelper.js
 * Always returns tokens in the response body.
 * The frontend decides whether to use them based on cookie availability.
 * This covers both IAB (detected by UA) and incognito (undetectable server-side).
 */
const getIabTokens = (req, { accessToken, refreshToken }) => {
  // Always include tokens in body — frontend ignores them if cookies work fine
  return { accessToken, refreshToken };
};

module.exports = { getIabTokens };