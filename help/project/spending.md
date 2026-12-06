---
title: Spending
summary: Log expenses against the budget, approve them, commit money to vendors with purchase orders, and keep track of petty cash. Crew with Submitter access add their own from their phone.
order: 17
---
The **Spending** page holds the project's expenses: what was bought, from whom, how it was paid and which budget account it comes out of. Approved and paid expenses add to that account's **Actual** on the [Budget](/help/project/budget) page.

{{shots spending}}

**Spending** is in the project's menu while budgeting is on, for company admins and anyone given budget access. Managers see and change every expense, Viewers can only read them, and Submitters see just their own. See [Who can see the budget](/help/project/budget#who-can-see-the-budget).

## Expenses, POs and Petty cash

Three buttons at the top right of Spending switch between **Expenses**, **POs** ([purchase orders](#purchase-orders)) and **Petty cash**. A link to a purchase order or a float switches to it for you. The line under the heading counts the expenses, what's approved, how many are waiting, and the purchase orders and petty cash floats.

The floating button at the bottom right follows the view: **New expense** on Expenses, **New PO** (or **Request a PO**) on POs and **Give a float** on Petty cash.

### Cards or Table

Expenses and POs open as **Cards** every time, newest first. Each card shows what it was for, the date, who was paid, the amount, its status and its account (a PO card also shows how much is still open). The first 5 show, and 5 more load as you scroll to the bottom (or tap **Show more**). Tap **Table** beside **Cards** to see them as a table instead, with filters, totals and full screen. A link that finds expenses or POs for you, such as an account's Actual or Committed on the Budget page or **Show it** for expenses that need an account, opens the table.

## Add an expense

1. Open **Spending** in the project's menu.
2. Tap the floating **New expense** button at the bottom right. A blank **New expense** form opens under the table.
3. Fill it in, then tap **Save expense** (**×** closes it without adding anything):
   - **What was it for?**: for example "Gas for the grip truck".
   - **Date**: when it was spent (today to start with).
   - **Amount**: the whole amount, tax included. Type a refund as a negative amount, such as **-24**. Sums like **40 + 12.50** work too.
   - **Tax (part of the amount)**: how much of the amount was tax, if you want to keep it.
   - **Paid by**: card, cash, check, bank transfer, an app (Venmo, Zelle), petty cash or other.
   - **Paid to**: a vendor, or someone on the project team. Pick **New vendor…** to add one you haven't paid before (see [Vendors](/help/company/vendors)).
   - **Account**: the budget category or account it comes out of. A Submitter can leave it blank for a budget manager to pick.
   - **Budget line (optional)**: once an account is picked, the line in that account it pays for, such as one person's fee (see [Tag an expense to a budget line](#tag-an-expense-to-a-budget-line)).
   - **Purchase order (optional)**: the purchase order it pays, if there is one (see **Pay a purchase order** under [Purchase orders](#purchase-orders)). This shows once the project has an approved purchase order.
   - **Petty cash float (optional)**: the float it was paid from, for a receipt bought with petty cash (see [Petty cash](#petty-cash)). Picking one sets **Paid by** to **Petty cash**. This shows once someone holds an open float you can see.
   - **Notes**: anything else, such as where the receipt is. Type **@** to mention someone (see [Mention people and things in notes](/help/project/project-notes-and-journal#mention-people-and-things-in-notes)).
4. Tap **Save expense**.

Budget managers can also start an expense from its account or line on the Budget page, with the account, line and who was paid already filled in. See **Add an expense from the budget** under [Actuals](/help/project/budget#actuals).

### Open an expense's form

Tap an expense's card, or its row in the table, to open its form under it; the page scrolls down to it. Tap **×** at the top of the form to close it. The **‹** and **›** arrows in the bar at the top step to the previous and next expense. The same goes for purchase orders, petty cash floats and funding sources.

You can also change any of these straight in the table: tap **Paid to**, **Account**, **Budget line**, **PO**, **Status** or **Paid by** to pick from a list, or double-tap (or double-click) any other cell to type.

### Add and fill in expenses in the table (full screen)

To enter a batch of expenses, such as a stack of receipts, work right in the table:

1. Tap the **Full screen** icon (four corners) at the right of the table's toolbar. The table fills the screen.
2. Tap **+ Add expense** in the table's toolbar, beside the Refresh icon (just **+** on a phone). A new row for today appears, ready to type what it was for.
3. Type the description and press **Enter** (or tap away). Then tap or double-tap each cell in the row to fill in the rest.
4. Repeat for each expense. Tap the **Refresh** icon to load changes other people made.
5. Tap the **Full screen** icon again (or press **Esc** on a keyboard) to go back. Full screen stays on if you reload the page.

In full screen each row has a trash can at the far left. Tap it to delete that expense (it asks first). Budget managers can delete any expense; anyone else only their own until it's reviewed.

Full screen has no forms, so to approve an expense or see its History, leave full screen and tap it.

### Find expenses

In **Table**, type in **Quick filter** above the table to show only the expenses with that word anywhere in them, such as a vendor or **drone**. Each column also has its own filter under its header. **Clear filters** above the table takes them all off. Tap the round arrow (**Refresh**) at the right of the table's toolbar to load expenses other people added or changed. See [Filter and sort](/help/working/tables#filter-and-sort).

### Expenses that need an account

An expense with no **Account** isn't in any **Actual** on the budget yet. When there are some, a line above the table says how many, such as "2 expenses need an account". Tap **Show them** to filter the table to just those, then pick each one's **Account**. Tap **Clear filters** to see everything again.

### Possible duplicates

When two expenses have the same date, amount and **Paid to**, they may be the same receipt logged twice. Both show a red **⚠** before their description in the table, and the expense's form says "Possible duplicate" with a link to the other one. It's only a warning. If they really are two purchases, a budget manager taps **Not a duplicate** at the end of the warning in either one's form, and the warning goes from both. The form then says "Checked: not a duplicate", with **Undo** to bring the warning back. Changing that expense's date, amount or **Paid to** clears the check, so it's looked at again. If it is the same receipt twice, reject or delete the extra one. Rejected expenses don't count as duplicates.

### Open an expense's account or line on the Budget page

In the table, **Account** and **Budget line** have a small open arrow (›) beside their name. Tap it to open the [Budget](/help/project/budget) page with its table filtered to that account and the account or line selected. The page shows the filtered table first, with the row's form open below it. If the expenses table is in full screen, the budget table opens in full screen too; if not, it doesn't. Tap **‹ Back to Spending** to return. A person in **Paid to** opens on the Team page the same way, and a **PO** opens in the purchase orders table (see **Open a purchase order from an expense** under [Purchase orders](#purchase-orders)). The expense's form has the same links under each box. Budget managers and viewers see these links; Submitters can't open the budget.

**Paid to**, **Account** and **Budget line** can be long lists, so tapping one opens the list with a search box at the top: type part of a name, such as **camera** or **D1**, then tap the one you want.

### See what's left of the budget as you code an expense

Budget managers and viewers see each account's and line's budget while picking, so there's no need to go back to the Budget page:

- In the **Account** and **Budget line** lists, each name shows what's left of its budget at the right, such as **$40 left** or **$25 over**. It's amber once the account reaches the warning level of the [budget alerts](/help/project/budget#budget-alerts) (80% unless changed) and red at the over level.
- Under the picked account or line in the form: its budget, what's spent or committed, and what's left, such as "Budget $200 · $160 spent or committed (80%) · $40 left". While you type an amount it adds what's left once this expense is approved: "After this one: $15 left".
- In the table, rest the pointer on an **Account** or **Budget line** (on a computer) to see the same line.

The budget is the baseline version's, as on the [cost report](/help/project/budget#the-cost-report). Purchase orders show the same in their lists and form. Submitters don't see any money.

## Approve expenses

Each expense has a **Status**:

- **Submitted**: waiting for a budget manager. It doesn't count in the budget yet.
- **Approved**: counts in its account's **Actual**.
- **Paid**: approved and paid out. Also counts.
- **Rejected**: doesn't count. It stays in the list, struck through.

An expense a budget manager adds can start as Approved or Paid. One a Submitter adds always starts as Submitted, and every budget manager gets an [alert](/help/working/alerts).

To review one:

1. Tap the alert, or tap the expense in the table.
2. Check its account and amount, then tap **Approve** or **Reject** at the top of its form. Once it's approved, **Mark paid** appears there too.

The person who submitted it gets an alert saying it was approved, rejected or marked paid. The form shows who reviewed it and when. Managers can also change **Status** in the table or the form at any time.

## Add your own expenses (Submitters)

Crew given **Submitter** access see **Spending** in the menu, titled **My expenses**. They can't see the budget or anyone else's expenses.

1. On your phone, open the project and tap **Spending**.
2. Tap the round **+** button.
3. Type what it was for and the amount, pick the date, who you paid and how, and the account if you know it, then tap **Save expense**.

You can change or delete your expense while it's **Submitted**. Once a budget manager has approved, rejected or marked it paid, only a manager can change it.

## The total row

The last row of the expenses table, **Total (not counting rejected)**, adds up the **Amount** of every expense you can see except rejected ones. It follows the filters, so filter **Status** to Approved and Paid to see what's been spent, or **Account** to see one account's spending.

## How expenses reach the budget

On the [Budget](/help/project/budget#actuals) page, an account's **Actual** is anything typed straight into it plus its approved and paid expenses. Once an account has approved expenses, its Actual cell in the table can't be typed in (it shows where the number comes from when you hold the pointer over it), and its Details form shows the **Typed actual** and the expenses separately. Tap the arrow beside an **Actual** to open this page showing just its expenses with the table filtered to them (see [Actuals](/help/project/budget#actuals)).

A budget account with expenses can't be deleted. Move its expenses to another account first.

## Tag an expense to a budget line

An account can hold several lines, such as **DP** and **DP prep** under Director of photography. To see what each line has cost, tag the expense to its line:

1. Tap the expense in the table, then pick its **Account**.
2. Pick the line in **Budget line (optional)**, then tap **Save expense**. In the table, tap the **Budget line** cell instead.

The list shows the lines of the baseline version (or the newest version when none is the baseline). Lines with the same name are numbered, such as **Driver (2)**. Picking another account clears the line, since each line belongs to one account.

A tagged line shows its own **Actual** and **Variance** on the [Budget](/help/project/budget#actuals) page. The tag follows the line into every version copied from it, so a new version shows the same actuals. If a version doesn't have the line (it was deleted there, or the version was started from a template), the money still counts in the account's Actual, and the account's form says how much of it isn't on a line.

## Purchase orders

A purchase order (PO) is money promised to a vendor before the bill comes, such as a camera package booked for the shoot. Once a budget manager approves it, what it still has open shows as **Committed** on the [Budget](/help/project/budget#actuals) page, so the budget shows that money as spoken for before anything is spent.

{{shots purchase-orders}}

Tap **POs** at the top of Spending to see them, as cards or a table (see [Cards or Table](#cards-or-table)). Each PO gets a number in order, **PO-001**, **PO-002** and so on, which never changes.

### Add a purchase order

1. On **POs**, tap the floating **New PO** button (Submitters see **Request a PO**). A blank form opens: type **What's it for?** and the **Amount**, pick the **Vendor** and the date, and tap **Create PO** (or **Request PO**).
2. Its full form opens under the table. Pick the **Account** (and the **Budget line**, if it pays for one line), and add any **Notes**, such as the quote number.
3. Tap **Save PO**.

A new PO is **Requested**: it doesn't count anywhere yet. Submitters can change or delete their own while it's Requested, and see only the POs they requested.

### Approve a purchase order

A PO's **Status** is one of:

- **Requested**: waiting for a budget manager. Nothing is committed.
- **Approved**: its open amount counts as **Committed** on the budget.
- **Closed**: done with. Whatever wasn't billed stops counting as Committed.
- **Cancelled**: never used. It stays in the list, struck through, and isn't in the totals.

To approve one, a budget manager selects it and taps **Approve** at the top of its form. A PO needs its vendor and account before it can be approved. **Cancel PO** sits beside Approve for one you won't use. Managers can also change **Status** in the table or the form.

### Pay a purchase order

When the bill comes, add it as an expense against the PO:

1. Tap the PO in the table and tap **Add expense against this PO** (under **Expenses against it**). The PO must be approved.
2. A **New expense** form opens, filled in with the PO's description, vendor, account and line. Beside **Amount** it shows what's **Open on this PO**.
3. Type the amount, then tap **Save expense**.

You can also pick the PO on any expense, in its **Purchase order (optional)** box or the table's **PO** column; picking one fills in its vendor, account and line.

Once the expense is approved, it moves from the PO's open amount to the account's **Actual**, so nothing is counted twice. The PO's **Billed** column adds up its approved and paid expenses, and **Open** is the amount less what's billed (never below zero). When the job is finished, tap **Close PO** to release whatever is still open.

A PO with expenses against it can't be deleted; close or cancel it instead.

### Print or save a PO as a PDF

To send a vendor the purchase order:

1. Tap the PO in the table to open its form.
2. Tap **Print or save as PDF**, the link at the top of the form beside **×** (**Print / PDF** on a phone). Your device's print screen opens.
3. Print it, or choose to save it as a PDF. On an iPad, tap the **Share** icon in the print screen and **Save to Files** (or send it straight from there).

It prints on one US Letter page in the usual purchase order layout: the company and production, the PO #, date and status, the vendor's name, contact, address, phone and email, the description with its account and line, the total, the PO's notes, a line asking for the PO number on every invoice, and lines for who authorized it and the vendor's acceptance. A PO that isn't approved yet prints marked **Draft: not approved**. Save or undo any changes in the form first.

### Full screen

The purchase orders table has its own full screen, which works like the expenses' (see **Add and fill in expenses in the table** under [Add an expense](#add-an-expense)). Only one of the two tables is full screen at a time.

1. Tap the **Full screen** icon (four corners) at the right of the purchase orders table's toolbar.
2. Tap **+ Add PO** (or **+ Request PO**) in the toolbar (just **+** on a phone) to add a row, and type its description; fill in the rest of the row.
3. Tap the round arrow (**Refresh**) to load changes other people made, and **Columns** at the top right to choose the columns you see.
4. Each row has a trash can at the far left to delete it (it asks first).
5. On an approved PO, tap **+ Expense**. Full screen closes and the **New expense** form opens, filled in from the PO, as in **Pay a purchase order** above.
6. Tap the **Full screen** icon again (or press **Esc**) to go back.

### Open a purchase order from an expense

An expense's **PO** cell has a small open arrow beside it. Tap it to see that purchase order in the purchase orders table, filtered to just it, with its form open below (from full screen, the purchase orders open in full screen with its row highlighted). **Clear filters** above the table shows them all again. On the [Budget](/help/project/budget) page, a **Committed** amount opens the same way, filtered to the approved POs in that row.

## Petty cash

A petty cash float is cash handed to one person on the production, such as the art department or a PA, to pay for small things. A budget manager gives the cash, tops it up when receipts come in, and takes back what's left at the end. Each receipt is an expense on the float, coded to a budget account like any other, so it reaches the account's **Actual** once approved. The cash itself isn't spending: only the receipts are.

{{shots petty-cash}}

Tap **Petty cash** at the top of Spending. The floats open as cards every time: each shows who holds it, its number and what it's for, the cash **on hand** at the right, a bar of how much of the float is spent, and **Add receipt** and **Details** buttons. Tap a card's name or **Details** to open its form under the cards. Tap **Table** to see them as a table instead. Each float gets a number in order, **PC-01**, **PC-02** and so on. The table shows, for each float:

- **Given**: all the cash handed over, top-ups included.
- **Receipts**: the expenses on it, not counting rejected ones.
- **Returned**: cash handed back.
- **On hand**: what the holder should still have: given, less receipts, less returned.

The holder sees only their own floats, under **My petty cash**, with every receipt on them. Budget managers and viewers see them all.

### Give someone a float (budget managers)

1. On **Petty cash**, tap the floating **Give a float** button. In the blank form, pick who holds it in **Held by**. Only people with budget access are listed; **Submitter** is enough (see [Who can see the budget](/help/project/budget#who-can-see-the-budget)).
2. Type **What's it for?** (for example "Art department") and the **Cash given**.
3. Tap **Give float**. Its full form opens under the table.

### Add a receipt

The holder (or a budget manager) adds each receipt as an expense on the float:

1. Tap the float, then **Add a receipt** (under **Receipts**).
2. A **New expense** form opens with the float picked and **Paid by** set to **Petty cash**. Beside **Amount** it shows what's **On hand on this float**.
3. Type what it was for and the amount, pick who was paid and the account, then tap **Save expense**.

You can also pick the float on any expense, in its **Petty cash float (optional)** box or the table's **Petty cash** column. A Submitter can only use a float they hold. Their receipts wait for a budget manager to approve, like any expense (see [Approve expenses](#approve-expenses)). A rejected receipt doesn't come off the float.

### Top up, take back and close a float (budget managers)

The float's form lists every bit of cash under **Cash given and returned**, with its date:

1. To top it up (usually by the amount of the receipts the holder turned in), pick **Cash given**, type the amount and tap **Add**.
2. When cash comes back, pick **Cash returned** instead.
3. Change a date, amount or note right in the list, or tap the trash can to delete one.

A float can be closed only when nothing is on hand: record the cash returned, or add the missing receipts, then tap **Close float**. A closed float takes no more receipts or cash; **Reopen float** opens it again. A float with receipts can't be deleted; close it instead.

### Petty cash in full screen

1. Tap the **Full screen** icon (four corners) at the right of the Petty cash table's toolbar.
2. Budget managers tap **+ Give float** (just **+** on a phone), then tap who holds it in the list (type to search). A float named New float is added; type what it's for right in the row. Add the cash given in its details, after you leave full screen.
3. Tap the round arrow (**Refresh**) to load changes other people made.
4. Leave full screen and tap a float to open its form.
5. Tap the **Full screen** icon again (or press **Esc**) to go back.

Only one Spending table is full screen at a time. See also [Full screen and Refresh](/help/working/tables#full-screen-and-refresh).

## Vendors

Who gets paid is kept on the company's [Vendors](/help/company/vendors) page, shared by every project. People on the project team aren't vendors: pick them under **People on the project** in **Paid to**.
