# Dispatch Check

Shipping dates, pre-dispatch inspections, sign-off and carrier records for HVAC units.

**Try it:** open `app/index.html` in Chrome or Edge. It starts in test mode with made-up data.

| Folder | What it is |
|---|---|
| `app` | The app itself. This is the folder you upload to Cloudflare. |
| `supabase` | Database setup files and the photo service |
| `docs` | 1 Setup, 2 Testing, 3 Connecting your main system, 4 Future ideas |

No build tools are needed. The files in `app/vendor` are open-source libraries: Supabase client, jsPDF and jsPDF-AutoTable (MIT licence). The Overpass font is under the SIL Open Font Licence.

**Rule checks (for developers):** run `npm install`, then `npm test`.
