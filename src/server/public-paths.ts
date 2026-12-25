/** Paths a visitor may open or call without an account. */
export const publicPaths: RegExp[] = [
  /^\/$/,
  /^\/preview(?:\/|$)/,
  /^\/sign-in(?:\/|$)/,
  /^\/sign-up(?:\/|$)/,
  /^\/api\/health$/,
  /^\/api\/preview\/ask$/,
  /^\/api\/notifications\/reminder$/,
  /^\/api\/stripe\/webhook$/,
];

export function isPublicPath(path: string): boolean {
  return publicPaths.some((pattern) => pattern.test(path));
}
