# Saving to an account

Signed-in people's calendar entries and latest plan are saved on the site itself, so they open on any device.

| What | Where it is kept |
|---|---|
| Calendar entries (date, title, category, amount, notes) | The free Cloudflare D1 database `drift-ai-usage`, and this browser |
| The latest plan (business type, numbers for Plan A and B, which one is open) | The same database, and this browser |
| Business name, bots' looks, websites | This browser only. A name typed into a calendar entry is saved with that entry |
| Notes and chat history | Kept in this browser. Messages to the online AI are sent to answer them |
| Anything a guest does | This browser only |

- **No setup.** It uses the database already connected to the site as `DRIFT_USAGE_DB`. Four tables are made on first use: `drift_calendar`, `drift_calendar_gone`, `drift_plans`, `drift_saved_changes`. The AI allowance tables are not touched.
- **Who can read it.** Only the signed-in person through the site. The person is stored as a scrambled id, not as an email. The entries themselves are plain text, so whoever owns the Cloudflare account can read them.
- **The right account.** Every request names the account its page was opened for. If someone else has signed in since, it is refused and the change stays in the browser.
- **Two devices or tabs.** Opening the workspace fetches a newer plan. When both sides changed, it asks which one to keep. A page that stays open learns of another device's plan when it next saves its own or reloads, and of another device's calendar entries when it reloads. Tabs of the same browser follow each other at once. For one calendar entry, the last one saved wins, even if it was typed earlier on a device that was offline.
- **Lost answers.** An entry that was saved without the browser hearing so appears once, and one deleted meanwhile does not come back. For this, the ids of deleted entries are kept, without their contents. When a deletion gets no clear answer, the page asks the account what it has. If it can't, the entry returns to the list marked "May already be deleted from your account", and the account's list decides at the next reload.
- **Limits per day.** 400 changes a person and 8,000 for the whole site, 500 entries a person. Past a limit the page says so. A new or changed entry stays in the browser; a refused deletion puts the entry back in the list. A deletion that is retried when the page opens stays hidden until it goes through.
- **Cost.** $0. The free plan stops with an error at its limits and never bills.
- **Undo a release.** Rolling the site back to a version without saving leaves the tables alone. Until saving is back, people can't delete entries that were saved to their account (they return to the list), and entries made on another device don't appear. Plan changes made meanwhile are noticed and saved once it is back.
- **Restore.** D1 keeps 7 days of history on the free plan. A restore rewinds the whole database, including the AI allowance counts. Later edits are undone and deleted entries can come back. Entries saved after that point also leave the browsers that had them, because an entry missing from the account counts as deleted on another device. A browser with a newer plan asks which one to keep. Export `drift_calendar` and `drift_plans` first.

Not built: a "delete all my data" button. Entries can be deleted one at a time. The saved plan can be replaced but not removed from the page.
