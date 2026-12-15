export function landingHeaderAccount(input: { clerk: boolean; signedIn: boolean }): "dashboard" | "sign-in" | "waiting" {
  if (!input.clerk) return "waiting";
  if (input.signedIn) return "dashboard";
  return "sign-in";
}

export function landingHeroAccount(input: { clerk: boolean; signedIn: boolean }): "dashboard" | "sign-up" | "none" {
  if (!input.clerk) return "none";
  if (input.signedIn) return "dashboard";
  return "sign-up";
}
