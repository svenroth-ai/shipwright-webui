# Mini-plan: Task Board on the desktop (campaign mobile-app, unit 2)

Client only. No server route, no API field.

1. Columns: new stylesheet for the wide layout. 300 to 400 px per column, centred as a group with auto
   margins, stretched to the lower edge; below three times 300 px they share the width.
2. Lanes: the desktop uses the lane component and one-line strips the phone and tablet already use,
   with the same stored collapse and hide choice; the lane filter button shows at every width. The
   campaign card loses its own collapse; the strip reuses the card's stored open state per campaign.
   A hidden lane does not poll.
3. List view: rows on a darker ground than the headings; quiet text one step darker for contrast;
   columns and sorting unchanged.
4. Filter heading "Assistants".
5. Self-opening project picker: choosing an entry in a create menu opens the dialog only after the
   menu has given focus back to its button, so no menu button stays focused behind the dialog.
6. Tests: unit tests for the hand-off and the strip; one browser spec at 390 touch, 820 touch,
   1180 touch and 1440 mouse; older specs updated where they open a campaign or pipeline card.

Alternatives not taken: a second desktop-only strip component (two variants of the same element);
suppressing the menu's focus return (leaves keyboard users without a focus target).
