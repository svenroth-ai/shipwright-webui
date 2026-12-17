/* The surface of a Settings card on a wide screen (no padding: the header row and the rows carry their own) (a phone restyles it, settings-pages.css). */
export const settingsCardStyle = {
  background: "var(--color-surface)",
  border: "1px solid var(--color-border)",
  borderRadius: "var(--radius-card)",
  boxShadow: "var(--shadow-sm)",
  padding: 0,
} as const;
