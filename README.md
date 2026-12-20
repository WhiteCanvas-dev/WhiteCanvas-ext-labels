**English** | [日本語](README.ja.md)

# Labels

Make your own labels such as "Watch status" with your own choices (Unwatched, In progress, Watched …), and give each item one of them.

## What it does

- Make, rename, reorder and remove labels and their choices (up to 10 labels, up to 10 choices per label, each with a name, color and mark; pick the mark from symbols such as ○ ● or emoji, or type your own)
- Give each item one choice per label (an item can have several labels at once, such as "Watch status" and "Quality")
- Show the labels as badges in the corner of the right panel preview and the viewer
- Filter with `label:Watched`

Nothing changes labels automatically: you set and clear them yourself. Labels are separate from star ratings and Quick Flag.

## How to use

1. Right-click an item and choose "Edit labels…" (or "Make labels…" in the Labels section of the right panel).
2. Use "+ Add label" to make a label and its choices, then press "Save". "+ Add sample (Watch status)" adds a label with Unwatched, In progress and Watched (change it as you like afterwards).
3. Right-click an item and choose the label name → a choice. Select several items first to set them all at once. "Clear" removes it.
4. You can also click a choice in the Labels section of the right panel. Clicking the chosen one again clears it.
5. Type `label:Watched` in the search bar to list the items with that choice. When two labels have a choice with the same name, add the label name, as in `label:"Watch status/Watched"`. Wrap any value that has spaces in `"`.

Removing a label or a choice also clears it from the items that had it (you see how many before saving). Renaming keeps the values on the items under the new name.

## Settings

Settings → Extensions → Labels.

| Setting | What it does | Default |
|---|---|---|
| Badge position | The preview corner where the badges appear | Top left |
| Show badges in the viewer too | Show the badges in the viewer as well | On |

## Notes

- Label names cannot contain `"` or `/`, and choice names cannot contain `"` (they have a meaning in the search bar)
- Grid thumbnails do not show the badges (only the right panel preview and the viewer can)
- After setting a label from the right-click menu, the open right panel's Labels section shows the new value once you select the item again (the corner badge changes right away)

## License

MIT
