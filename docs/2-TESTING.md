# Testing with a few deliveries

## Part 1: practice run with made-up data (about 20 minutes)

Open the test version. Records stay in that one browser, so a tablet and a computer will not see each other's changes. Do not enter real customer information.

1. **Sam** (shipper): read the reminder, then open **TM 1035 AHU-1**, where nothing has been done yet. You can also select **New project** and create your own.
2. Select **Change date** and leave the reason empty. The app should refuse. Add a reason, save, and look at the date history. Once the date is confirmed, **Continue to inspection** appears.
3. Start the inspection. Mark one item **N/A** and one **Needs attention**, answer the rest, and select **Finish and review**.
4. The unit page now lists **Needs attention**, **Completed** and **Not applicable** separately. **Ready for dispatch** should not work yet.
5. Select **Mark as fixed** and say how. You can take a photo for the record, but it is optional. Then select **Ready for dispatch** and sign.
6. On the dashboard, **TM 1024 AHU-1** is signed off and ships today, so it shows **Record dispatch** and a reminder. Open it and try to dispatch it without a photo of the loaded unit.
7. **Morgan** (manager): open **TM 1020 RTU-1**, which has a loose belt. Approve an exception for one item only. The other items should still block dispatch.
8. **Vic** (view-only): open **TM 1024 ERV-2**, which is already dispatched. Review it and download the PDF.
9. **PHI** (administrator): add a check, then start a new inspection to see it appear.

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
