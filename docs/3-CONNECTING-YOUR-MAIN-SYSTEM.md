# Connecting to your main system later

Nothing is connected today. The app is prepared for it in three ways:

- Every project and unit has a permanent ID that never changes, even if it is renamed.
- Projects and units each have a **Main system reference** field. Fill it in during the pilot to make linking easy later.
- Every unit and project has its own web address, such as `https://YOUR-APP/#unit-UNIT-ID` or `#project-PROJECT-ID`.

## The options

| | What you get | Work needed |
|---|---|---|
| **1. Link only** | A button on your project page opens the unit here. People sign in as usual. | Smallest: store the unit ID or address in your system |
| **2. Live status** (likely best) | Your project page shows status, inspection progress, sign-off and carrier details from this app. | Moderate: a small read-only service with its own key |
| **3. Two-way sync** | Projects and units are created once in your system and appear here. Dispatch status flows back. | Largest: rules for which system wins when both change |

A sensible order is option 1 during the pilot, then option 2 once the workflow settles.

## For your developer

- The database is standard PostgreSQL. The view `unit_overview` returns one row per unit with status, dates, checklist counts, sign-off, carrier details, IDs and main-system references. It is the natural source for option 2.
- All changes go through database functions that check roles and rules. An integration should use them and not write to tables directly.
- No API key for outside systems exists yet. It should be read-only and used only from your server, never from a web page.

## What I need to know before choosing

1. What language or framework is your main system built with?
2. Which database does it use?
3. Where is it hosted?
4. How do people log in to it?
5. Does it have an API, which is a way for other apps to exchange data with it?
6. Who maintains it, and can they make changes?
