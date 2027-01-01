/**
 * Whether this is a phone or tablet, going by more than the pointer media
 * query: Android phones that take a pen report a fine pointer, so the query
 * alone kept Enter sending there. Used by chat's useChatComposerState to leave
 * Enter as a line break. A laptop with a touch screen does not count.
 */
export function isPhoneOrTablet(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) return true;
  // iPads and phones asking for the desktop site hide it in the user agent.
  const isTouch = navigator.maxTouchPoints > 1;
  const isApple = /Macintosh/.test(navigator.userAgent);
  return isTouch && (isApple || Math.min(window.screen.width, window.screen.height) <= 600);
}
