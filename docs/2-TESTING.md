# Testing with a few deliveries

## Part 1: practice run with made-up data (about 20 minutes)

Open the test version. Records stay in that one browser, so a tablet and a computer will not see each other's changes. Do not enter real customer information.

1. **Sam Shipper:** read the reminder, then open **RTU-2**, which ships on the next business day.
2. Change its shipping date without a reason. It should refuse. Add a reason, then look at the date history.
3. Start the inspection. Mark one item **N/A** and one **Needs attention**, and add a photo.
4. Try to sign off. The app should tell you what is missing.
5. Resolve the problem, finish the other checks and sign.
6. Open **AHU-3**, which is already inspected. Try to dispatch it without a photo of the loaded unit.
7. **Morgan Manager:** open **RTU-1**, which has a loose belt. Approve an exception for one item only. The other items should still block dispatch.
8. **Vic Viewer:** open **ERV-1**, which is already dispatched. Review it and download the PDF.
9. **Alex Admin:** add a check, then start a new inspection to see it appear.

**Reset test data** brings back the original records.

## Part 2: pilot with three real deliveries (live version)

Finish `1-SETUP.md` first.

| Delivery | Choose | What it tests |
|---|---|---|
| 1 | A simple unit | The basic flow, on the tablet at the dock |
| 2 | A project with two units on different dates | Separate records and dates |
| 3 | A unit with ship-loose parts, or a date likely to move | Date changes, problems and photos |

Keep your current paper or spreadsheet process running alongside for these three.

## What to write down

- How long the inspection took
- Checks that were unclear, missing or never useful
- Any item where people marked **N/A** every time
- Whether Wi-Fi dropped at the loading dock
- Whether one business day was enough time to fix problems
- Anything you wrote on paper because the app had no place for it

## Ready to go wider when

- Three units in a row were dispatched with no paper backup needed
- You could answer "who checked this, and when?" from the app alone
- The checklist has not changed in the last two deliveries
