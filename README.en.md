# Light Notes

Organize Markdown notes, reading highlights and checklists with colored tags inside NextTodo. No image uploads, task access or extra permissions.

Light Notes 1.20.0 and later require NextTodo v1.11.1643 or later (plugin API 1.13). If you sync, update NextTodo on all devices first, including your server if you self-host. Existing notes and tags need no migration.

## How to use

1. Open Light Notes in the sidebar or under More on your phone. Choose New and start writing right away. The list uses your first line until you choose Add title and enter a title.
2. Tap the title or text to edit in place. The body uses NextTodo’s description editor. Bold, highlights, strikethrough, underlines, headings, links and checked items show as you type, with markers like `**` dimmed. Use the toolbar for lists and text formatting. Swipe sideways for more tools. Tap Done or tap outside to return to reading, where you can check off items and open links.
3. Star a note to keep it at the top. Search matches both titles and text. On your phone, swipe right on the list to open the NextTodo sidebar. This also works with search results, tag filters or an empty library. When reading or editing a note, use the system back button or gesture to return to the list.
4. Long-press or right-click a note to copy Markdown, star or unstar it, or delete it after confirmation. Discarding unsaved changes keeps the saved version.
5. Once your edits are saved, tap the settings gear at the top right of Light Notes, choose Export all notes, then Save ZIP. Each Markdown file starts with a comment containing the original title, modification time (Unix milliseconds) and star. Check the destination after saving. If saving is unavailable, choose Copy merged Markdown and paste it elsewhere. For long backups, copy manually from the text box.
6. Long-press the NextTodo app icon or right-click its tray or menu bar icon and choose **Quick note**. On Android you can also drag it to your home screen; on iPhone and iPad, NextTodo opens first. The icon menu is not available on HarmonyOS or the web. Quick note has the same live formatting and editing tools. The title is optional. Tap **Save** or press Ctrl/⌘ + Enter. The window closes after the note is saved; the shortcut does not autosave. If saving fails, the text stays in the window so you can retry or copy it.

## Settings

Tap the settings gear at the top right of Light Notes:

- **Storage estimate** shows the space used by saved data and the percentage of the limit.
- **Export all notes** lets you save a ZIP or copy merged Markdown.
- **Manage note tags** is specific to Light Notes. Choose **New tag** or tap a tag to edit its name, parent and color. Tap the rainbow swatch to open the color picker. Drag across the hue bar and color area or enter HEX or RGB values. Tap the swatch again to collapse the picker. Check the preview, then choose **Create** or **Save**, or press Enter in a text field.
- **Organize subtags:** Create Safety, then edit Water safety, tap **Parent tag** and search for Safety. Choose it to include existing notes automatically. The number under the parent name counts subtags. The total on the right includes notes with subtags and counts each note once. Tap the colored arrow to expand or collapse a group. Choose **Add subtag** in an expanded group to create another. Library search appears when you have subtags or more than 12 tags.
- **Move or delete:** Tags have at most two levels. Change a tag’s parent to move it or choose **No parent** to make it independent. A tag with subtags cannot have a parent. Deleting a tag requires confirmation, keeps all notes and makes its subtags independent.

## FAQ

**Why do long notes show raw Markdown?** NextTodo limits live formatting to 20,000 characters per note body. Some emoji count as two characters while editing. When the editor or reading view exceeds its formatting limit, it shows the full source instead. This limit does not truncate the Markdown you save, copy or export.

**How do tags work?** While editing or using Quick note, choose **＋** below the title. The picker shows standalone tags first, followed by parents grouped with their subtags. Tap the arrow to expand or collapse a group. Searching for a parent also finds its subtags. Tap a tag to add or remove just that tag, not its parent or subtags. Type a new name and press Enter to create and attach a top-level tag. The window closes after that single action; choose **＋** again to add another tag. Selected tags sit side by side below the title and wrap only when needed. The × removes a tag from this note only. Remember to choose **Save** in Quick note. Tags are separate from Markdown; typing `#work` does not create a tag. Note details and list cards show tags in the order they were added. Removing and adding a tag moves it to the end, and both views use the same order.

Tags use the colored text and tinted backgrounds of NextTodo task labels. Choose the default, one of 14 system colors or a custom color. Each note in the list shows all its tags, wrapping to additional lines as needed. In the reading view, tap the title, text or a tag to edit in place. On your phone, the top-left back label reads **Note details** after opening a note.

**How do I filter by tag?** Choose Safety below search to see notes tagged Safety or any of its subtags. A second row appears only for groups. Choose Water safety to see just notes tagged Water safety, or **All Safety** to see the whole group again. You can also tap a tag directly on a note in the list. Search titles and text within the current selection. **Untagged** shows notes without tags and **All** clears the tag filter.

Tap the down arrow at the far right of either row to see tags that didn’t fit. An outline marks the active filter, and the arrow is highlighted if the selected tag is in the popup. When you return to the list or reopen Light Notes, tags used most recently on this device appear first within their level.

**Are tags included in exports?** Organizing tags changes neither the note’s edit time nor its copied Markdown. ZIP backups include tag IDs in each note’s metadata comment and the tag library, including parent links and unused tags, in `tags.json`. Merged Markdown includes the library in a trailing comment. Existing notes need no conversion. If you sync, update Light Notes to 1.19.0 or later on all devices before organizing subtags. Older versions may drop parent links when saving the library. Avoid editing tags on multiple devices at once.

**Where are notes saved?** NextTodo saves notes in plugin storage. Saved appears briefly. If you see Unsaved, retry or copy your text before leaving. When account sync is enabled, notes sync with it. Avoid editing one note on multiple devices at once.

**How much can I store?** Notes and tags share 5 MB (5,242,880 bytes). Storage estimate at the top of settings counts UTF-8 bytes of keys and JSON values last read or saved, excluding unsaved drafts. A brief notice appears at 4 MB (80%) and a backup warning at 4.75 MB (95%). Markdown images display as alt text only. Back up important notes before uninstalling.
