/** The operator-route guard's refusal of a Shipwright 2.0 write, in words; null for any other code. */
export function swRefusalWords(code: unknown, reason: unknown): string | null {
  if (code !== "operator_route_refused") return null;
  // Plain http never sends the browser's Sec-Fetch-Site, which an open network profile asks for.
  if (reason === "sec_fetch_site_missing") {
    return "This needs a secure connection: open the Command Center over https (for example through tailscale serve) or on localhost, then try again. Nothing was changed.";
  }
  return "The Command Center refused this change from this address: open it from one of its trusted addresses.";
}
