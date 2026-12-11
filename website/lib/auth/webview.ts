/**
 * Google blocks sign-in inside apps' built-in browsers ("disallowed_useragent"), so we detect the
 * common ones and ask the visitor to open the page in their real browser instead.
 */
const IN_APP_BROWSERS: readonly [string, RegExp][] = [
  ["Instagram", /Instagram/i],
  ["Facebook", /FBAN|FBAV|FB_IAB|FBIOS/i],
  // before Messenger: WeChat's user agent says "MicroMessenger"
  ["WeChat", /MicroMessenger/i],
  ["Messenger", /Messenger/i],
  ["LinkedIn", /LinkedInApp/i],
  ["X", /Twitter(?:Android|iPhone)?\b|\bTwitter for/i],
  ["TikTok", /musical_ly|Bytedance|TikTok/i],
  ["Snapchat", /Snapchat/i],
  ["Pinterest", /Pinterest/i],
  ["Line", /\bLine\//i],
];

/** The app's name when `userAgent` is an in-app browser, otherwise null. */
export function inAppBrowser(userAgent: string): string | null {
  for (const [name, pattern] of IN_APP_BROWSERS) if (pattern.test(userAgent)) return name;
  // Android WebView marks itself with "; wv)"
  if (/Android.*;\s*wv\)/i.test(userAgent)) return "this app";
  return null;
}
