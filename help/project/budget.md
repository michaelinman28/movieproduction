---
title: Budget
summary: Plan the project's money: a top sheet, categories and accounts, versions, globals and markups, with actuals beside the estimate and a cost report of where it's heading.
order: 16
---
The **Budget** page holds the project's budget: what each part of the production should cost, and what's been spent so far. Only company admins and the people they choose see it.

{{shots budget}}

## Turn budgeting on

Budgeting is off until it's turned on twice: once for the company, then for each project that uses it.

1. A company admin opens the company page, taps **Edit company**, turns on **Budget and spending** and taps **Save**.
2. On the project's **Overview**, a company admin taps **Edit project**, turns on **Budget and spending** and taps **Save**.
3. **Budget** appears in the project's menu for company admins and the people given access.

Turning either switch off hides the budget but keeps it, so turning it back on brings everything back.

## Start a budget

1. Open **Budget** in the project's menu.
2. Pick a **Template**: **Feature** (accounts numbered 31-00 to 89-00), **Indie (A to O)** (lettered categories, like a Google Sheet budget), **Commercial (AICP)** or **Blank**. The project's type picks one for you.
3. Change the **First version's name** if you like, and tap **Start budget**.

The template sets up the sections, categories, accounts and globals. You can change all of it afterwards.

## How a budget is laid out

- **Sections** are the groups on the top sheet, such as Above the line, Production and Post production.
- Each **category** (such as Camera) belongs to one section.
- Each category holds **accounts** (such as Camera package).
- In **Detailed**, each account holds **lines**: Amount × X × Rate, for example 5 days × 2 cameras × $650. A **group** gathers lines under one heading, and a **note** is a line of text with no money.

Every version shares the same sections, categories and accounts. Each version has its own lines, globals and markups.

## Budget pages

**Budget** opens with the version you're looking at in a chip at the top right (for example **First draft · Baseline ▾**), and a line under the heading with the version, how many categories and accounts it has, and when budget alerts go off (for example **alerts at 80% and 100%**). Then come four tiles: the budget's **Budget** (grand total), **Spent**, **Committed** (still open on approved purchase orders) and **Remaining** (what's free to spend), then the budget table. Links under the heading take you to the budget's other pages:

- **Top sheet**: the top sheet on its own page, to read or print.
- **Cost report**: also in the **Money** area.
- **Spending**: expenses, purchase orders and petty cash.

**Budget setup** is the **Setup** button at the top right (for budget managers; people who can only see the budget get a **Budget setup ›** link). It holds categories and accounts, top sheet sections, globals, markups, budget alerts and who can see the budget, each as a card that starts folded: tap a card to open it. Tap **Done** at the top to go back to the budget.

## The top sheet

The **Top sheet** (its own page, from **Top sheet ›** on Budget) is laid out like a document: the company and project at the top, the **Grand total** at the right, then each section's categories with their **Estimate**, **Actual**, **Variance** (estimate minus actual, red when over) and share of the total. Once the project has purchase orders it also shows **Committed** and **Remaining** (see **Committed and Remaining** under [Actuals](#actuals)). Under the sections come the **Subtotal**, each markup and the **Grand total**. Tap a category to find it in the budget table.

### Print or save the top sheet as a PDF

1. Tap **Print or save as PDF** (**Print / PDF** on a phone) at the top right of the page.
2. The top sheet prints on its own page, with the company, project, version, its status and today's date at the top.
3. To get a PDF on an iPad, tap the **Share** icon in the print screen and choose **Save to Files**, or pick **Save as PDF** as the printer on a computer.

It prints the version you're looking at. A locked or baseline version says so beside its name.

## The cost report

{{shots cost-report}}

The top sheet says what the film should cost. The **Cost report** says what it's now going to cost, so you can see early which accounts are heading over. Check it every week while you're spending.

The line under the page heading says how far over or under the whole budget is heading, and whether contingency covers it. Four tiles come next:

- **Projected final**: what the film is now going to cost (actual + committed + estimate to complete).
- **Variance**: budget minus projected; red and negative when it's heading over.
- **Over their line**: how many accounts are heading over, with the first names.
- **Contingency left**: the contingency markup's budget, less whatever the sections are heading over by.

**Budget vs. projected, by section** draws one bar per top sheet section, all on one scale: **Spent** (dark green), **Committed** (light green) and **Estimate to complete** (striped), with a black mark at the section's budget. A section heading over says by how much in red.

Then the table. For each category and account it shows:

- **Budget**: the estimate in the baseline version (see [Versions](#versions)). It stays the same whichever version you're looking at.
- **Actual**: what's been spent, the same as in the budget table (approved and paid expenses, petty cash receipts included, plus any actual typed in).
- **Committed**: what approved purchase orders still have open.
- **To complete**: what's still to spend beyond actual and committed.
- **Projected**: Actual + Committed + To complete, what the account is going to cost.
- **Over / under**: Budget minus Projected. Red means it's heading over.
- **Used**: actual and committed as a share of the budget, as a bar with the percentage. It turns amber when the account reaches the warning level of the [budget alerts](#budget-alerts) (80% unless you change it) and red at the over level (100%).

Sections, categories, the **Subtotal**, markups and the **Grand total** add up as on the top sheet. Markups such as contingency are projected as the same percent of the projected cost.

### Your own estimate to complete

**To complete** starts out automatic, shown in grey: what's left of the budget after actual and committed, never less than zero. So an account that's already over projects at what it's cost so far. When you know better, type your own (budget managers only):

1. Double-tap (or double-click) the account's **To complete** cell.
2. Type what's still to spend, such as three more days of a camera rental, and tap away. It turns bold, and **Projected** and **Over / under** follow it.
3. To go back to automatic, clear the cell.

You can also type it in **To complete (cost report)** in the account's form in the budget table.

### Find what you need

- Accounts are grouped by section, then category, and each group row adds up its accounts. Tap a group's arrow to fold or open it.
- To group differently, drag a column header (such as **Section** or **Over / under**) into the bar above the table. Tap the **×** on a group in the bar to stop grouping by it, and with no groups the accounts list on their own.
- Type in the boxes under the headers to filter: part of a name, or an amount such as `>1000`. To see only what's heading over, type `<0` under **Over / under**. **Section** and **Category** filter with a list to tick. A red pill above the table counts the accounts heading over, and an amber one the accounts at the warning level (such as **3 at 80%+**).
- The **Total** row at the bottom adds up what's showing. Categories without a section aren't counted.
- Tap an account's name to find it in the budget table, or the arrow in an **Actual** or **Committed** amount to see its expenses or purchase orders on the [Spending](/help/project/spending) page.
- **Refresh** loads the latest spending, and **Full screen** shows just the report. Esc or the icon leaves it.

### Print or save the cost report as a PDF

1. Tap **Print or save as PDF** (**Print / PDF** on a phone) at the top right of the page.
2. It prints landscape. The grand total is under the title. Accounts with nothing budgeted or spent are left off, and so are empty categories, empty sections and markups that come to nothing. The totals still include them. To complete amounts a budget manager typed are marked *, and an amount over budget is red, in parentheses.
3. To get a PDF on an iPad, tap the **Share** icon in the print screen and choose **Save to Files**, or pick **Save as PDF** as the printer on a computer.

If no version is the baseline yet, the report compares with the version you're looking at and says so. Show the approved budget, then tap **Version actions** and **Make baseline** to fix that.

## Budget alerts

Budget managers and company admins get an [alert](/help/working/alerts) under the bell when an account is getting close to its budget, so nobody has to watch the cost report all day:

- **Budget at 80% or more**: the account's actual and committed have reached 80% of its budget.
- **Budget at 100% or more**: they've reached all of it. Spending on an account with no budget counts as over too.
- **Projected to go over budget**: the cost report's **Projected** is over the budget, usually because someone typed an estimate to complete. This is the earliest warning.

The budget is the baseline version's, as on the [cost report](#the-cost-report). Viewers and submitters don't get these alerts.

Each account alerts once for each level. If the account drops back below a level (a bigger budget, an expense rejected), that alert goes away, and crossing the level again makes a new one. If an account jumps past both levels at once, only the over-budget alert shows as unread.

Tap the alert to open the **Cost report** with that account highlighted. The alert shows where the account is now, such as "$8,500 of $10,000 spent or committed (85%)".

In the budget table and the cost report, an account at the warning level shows its **Actual** or **Used** in amber, and one at the over level in red.

### Change the levels

1. Open **Budget alerts** near the bottom of the Budget page.
2. Type the **Warn at** percent (leave it empty for no warning) and the **Over budget at** percent. The warning must be below the over level.
3. Tick or untick **Also alert when an account's projected cost goes over its budget**.
4. Tap **Save**. Alerts that no longer apply go away, and new ones appear straight away.

Only budget managers change these; viewers can see them.

## Fill in the budget

The table is where you build the budget. Double-tap (or double-click) a cell to type in it; it saves as soon as you finish. Tapping a row only selects it, so you can work down the table without a form opening.

1. In the budget table, tap **Simple** or **Detailed** in the middle of the table's top bar (on a phone or iPad in portrait, they sit on their own row). The page remembers your choice on this device. **Simple** shows the money columns: the number, **Units** and **Rate**, then **Estimate**, **Actual**, **Committed**, **Remaining** and **Used** (a bar of how much of the estimate is spent or promised: amber at the budget alerts' warning level, red when over). **Detailed** adds **Section**, **Unit type**, **Role**, **Filled by**, **Vendor**, **Variance** and **Notes**; in **Simple** you can show any of them with the **Columns** button (the bars icon in the table's top bar).
2. To add a category, open **Budget setup** (the **Setup** button) and tap the floating **New…** button, then **Category** (it also adds a **Section**, **Global** or **Markup**); or open **Categories and accounts** (tap its heading: **Categories and accounts**, **Sections**, **Globals**, **Markups**, **Budget alerts** and **Who can see the budget** are folded each time you open the page), pick its **Section**, type a **Number** if you use them and a name in **New category**, then tap **Add category**. The new category shows highlighted in the table. Under it are **Sections**, then **Globals** and **Markups**.
3. Tap the **+** on a row to add below it:
   - On a category: **Account in this category**.
   - On an account: **Line**, **Group of lines** or **Note**.
   - On a group: **Line in this group** or **Note in this group**.
   - On a line: another **Line** or **Note** beside it.

   The new row appears and you type its name straight away. The same menu has **Delete this…** at the bottom, so you can remove a row without opening its form. On an account or line it also has **Expense**, which starts an expense for that row (see **Add an expense from the budget** under [Actuals](#actuals)).
4. Or tap the floating **Add to budget** button (bottom right; press and drag it to move it) and pick **Add line**, **Add group** or **Add note**. A blank form opens under the table (a full screen form on a phone):
   1. Pick the **Account** it goes in. For a line or a note, pick **In group** too if it belongs in one of that account's groups.
   2. Type its **Description**. A line also has **Amount**, **Unit type**, **X (times)**, **Rate**, **Global**, **Role** and **Vendor**, and shows its **Total** as you type.
   3. Tap **Create line** (or **Create group**, **Create note**). The new row is highlighted in the table and its form opens. If the table was on **Simple**, it switches to **Detailed** so you can see the new row.

   The button shows only to people who can change the budget, and not while the version is locked.

### Deleting a category or account

A category or account can only be deleted while it's empty, so money is never lost by accident:

- An **account** can't have any lines in any version of the budget (a locked or baseline version included) or any expenses, and its typed **Actual** must be blank or zero.
- A **category** can't have any accounts that still have lines, expenses or an actual. Its empty accounts are deleted with it.

To delete one, tap **+** on its row and then **Delete this account** (or **Delete this category**), or use **Delete** at the bottom of its Details form. If it isn't empty yet, the option is greyed out and says why, for example "It has 2 lines". Delete those lines in **Detailed** first (in every version that has them), or clear the Actual.
4. In **Simple**, type an account's **Units** and **Rate** in its row. Its **Estimate** is Units × Rate. For a flat amount, use Units 1 and Rate = the amount.
5. In **Detailed**, type each line's **Amount**, **X** and **Rate** (for example 5 days × 2 cameras × $650), and pick a **Global** or **Phase** if you need one.

To see one part of the budget, tap the **Section** filter at the top of the table and tick the sections you want. Each category shows with all of its accounts and lines, since they belong to the category's section.

To see one category or account, tap the filter under **Category, account or line**. Untick **(Select all)**, then tick the categories or accounts you want (type in **Search values** to find one). Each shows with everything under it. Tap **Clear** to see the whole budget again.

Account numbers can't repeat within a project's budget. Lines don't need typing: in **Detailed** each line gets its account's number plus its place, so the lines under account 23 are 23.1, 23.2 and so on (23.101 after 23.100). Move or delete a line and the numbers follow. Notes aren't numbered. In **Simple**, an account whose amount comes from lines added in **Detailed** shows **1 line ›** or **2 lines ›** (or however many) in its Units cell, with its total in Estimate. Tap it to switch to **Detailed** with that account in view, where you change each line. Units and Rate you type in **Simple** stay editable there, even after you rename the account. When a line uses a global such as Shoot days, its **Amount** shows the global's value in grey italics and can't be typed; change the global instead. **X** is a separate multiplier on top (for example 2 cameras) and is usually 1.

## Moving rows

Each row has a grip (six dots) at the left of its name. To move a row:

1. Press and hold the grip, then drag up or down. A label beside your finger says where the row will go, such as **Before Our home** or **First in Camera**.
2. Let go to drop it there. Near the top or bottom of the table, it scrolls for you.
3. To cancel, drag back to where the row started, or press Escape on a keyboard.

A category moves among categories, and takes the section of the category it lands next to. An account can move to any category, and a line to any account; drop it on an account's row to make it that account's first line. Line numbers follow the new order. Category and account numbers don't change when you drag them. When an account moves to another category, a box above the table offers the next number there (for example **Change to C3**); tap it, or tap **Keep** to leave the number as it is. If the table is sorted by a column, clear the sort first.

## Notes and @ mentions

Every category, account and line has **Notes**, in the table and in its Details form. Type **@** in a note to mention a person, scene, shoot day or anything else on the project, the same way as [in other notes](/help/project/project-notes-and-journal#mention-people-and-things-in-notes). A person you mention gets an [alert](/help/working/alerts) if they can see the budget; anyone else isn't told. Copying a version doesn't alert people again. A budget note that mentions something also shows in that item's **Mentioned in** section and on the **Project notes** page, but only to people who can see the budget. Tapping it opens the line in the right version.

## Typing sums

Any number box in the budget (Units, Amount, X, Rate, Actual, a global's value, a markup's percent) takes simple math. Type **100 + 200** and it saves **300**. You can use + (add), - (subtract), * or x (times), / (divide) and brackets, such as **5 * 650** or **(1200 + 300) / 2**. Only the result is kept, so the box shows 300 the next time you open it.

## Totals row

The last row of the table, **Total**, adds up **Estimate**, **Actual** and **Variance**. It stays in view as you scroll. When the version has markups it reads **Total before markups**, since markups are added on the top sheet. When you filter the table, it adds up only the rows you can see, counting each category once.

Tap the round arrow (**Refresh**) at the top right of the table at any time to load the latest numbers, such as expenses approved since you opened the page.

## Full screen

To work on just the table:

1. In the budget table, tap the full screen button (four corners) at the top right of the table. The table fills the screen, with the version's name and total above it and **Columns** at the right of that row.
2. Switch between **Simple** and **Detailed** in the middle of the table's top bar.
3. Double-tap a cell to change it, and tap **+** on a row to add or delete rows. There are no Details forms in full screen, so everything is done in the table.
4. Tap the round arrow (**Refresh**) to load the latest numbers, such as expenses approved since you opened it. **Refreshing…** shows at the bottom of the screen, then **Up to date**. Reloading the page in the browser keeps full screen on too.
5. Tap the full screen button (four corners, at the right of the table's top bar) again, or press Escape on a keyboard, to go back to the page.

## Details form

Every field in the table is also in the row's form, along with its notes, history and buttons to add or delete. Tap a row to open its form under the table; the **+** at the right of its name adds or deletes rows. Tap **Save** to keep changes, and **×** at the top of the form to go back to the row in the table.

An account's form keeps the two kinds of numbers apart: **Budget (in this version)** holds Units, Unit type, Rate, Role and the Estimate, and **Spent so far** holds the actual.

## Roles: who a line pays for

A line can name the **Role** it pays for, such as 1st Assistant Director or Gaffer. Pick it in the line's **Role** cell or in its form.

**Filled by** shows who on the project's [Team](/help/project/team) holds that role, and links to them. It reads **Unfilled** when no one does yet, which helps when you're crewing up. Who holds a role is set on the Team page, not in the budget. Naming a role doesn't let that person see the budget.

### When more than one person has the role

Say two people have the Producer role and you have two Producer lines, each paid differently. Pick who each line pays:

1. Tap the line's **Filled by** cell. It reads "Anyone:" followed by everyone with the role.
2. Pick a person, or **Anyone in the role** to go back to everyone.

You can also pick in the line's form, under **Filled by**. If only one person has the role, there's nothing to pick: Filled by shows them.

Changing a line's role clears the person you picked. If that person later loses the role on the Team page, the line keeps them and shows **(no longer in role)** in red, so you can pick again. If they leave the project, the line goes back to anyone in the role.

## Vendors on budget lines

A line that pays a company rather than a person, such as a camera rental or a location fee, can name its **Vendor**. Tap the line's **Vendor** cell (in **Simple**, an account's own row) to pick from the company's [Vendors](/help/company/vendors), or pick it in the line's form. A line pays a vendor or a person, not both: picking a vendor clears **Filled by**'s pick, and picking a person clears the vendor.

When you start an expense from the line, its vendor fills in **Paid to** (see **Add an expense from the budget** under [Actuals](#actuals)).

## Actuals

An account's **Actual** is what's been spent so far. It comes from two places:

- **Expenses** logged on the [Spending](/help/project/spending) page. Approved and paid ones add to their account's Actual by themselves.
- **A typed amount**: type it in **Actual so far** in the form, or in the account's **Actual** cell in the table, as in a spreadsheet.

In **Detailed**, a line shows an **Actual** too when expenses are tagged to it (see [Tag an expense to a budget line](/help/project/spending#tag-an-expense-to-a-budget-line)), and a group adds up its lines. The account's Actual still counts everything, tagged or not.

Once an account has approved expenses, its **Actual** cell can't be typed in. Its form shows **Typed actual** and the expenses separately, with a link to them on the Spending page. Categories, sections and the top sheet add everything up, and **Variance** shows what's left.

### Assigned expenses

A category's, account's or line's Details form has an **Assigned expenses** section, closed to start with, like **History**. Tap it to see every expense coded to that category or account (a category includes its accounts' expenses) or tagged to that line, newest first, with its date, status, who was paid and amount. It says how many are approved or paid and how much they add to the **Actual**; the rest show "(not in the Actual)". Tap an expense to open it on the [Spending](/help/project/spending) page, or **See them in the Spending table** to see the ones in the Actual there. Budget managers also see **Add expense** at the top of the section (see the next part).

### Add an expense from the budget

Budget managers can start an expense straight from the account or line it pays for, so it comes filled in:

1. Tap the **+** on an account's or line's row and tap **Expense**, or tap **Add expense** in its form's **Assigned expenses** section.
2. The [Spending](/help/project/spending) page opens with a **New expense** form already filled in:
   - **Description**: the row's name.
   - **Account**: the account (for a line, the account it's in).
   - **Budget line**: the line, when you started from a line.
   - **Paid to**: the line's **Vendor**, or else the person the line pays, when it has one in **Filled by** (or only one person holds its role).
   - **Date**: today. It's added as **Submitted**.
3. Type the **Amount**. Beside it the form shows what's **Left on this line** (or account): its Estimate less its Actual and anything Committed. If the amount is more than that, it says by how much.
4. Change anything else, then tap **Save expense**. Nothing is saved until you do; **Cancel** drops it.
5. Tap **‹ Back to Budget** to return. The row's **Actual** includes the expense once it's approved.

If the budget table is in full screen, Spending opens in full screen too, and instead of a form the expense is added straight away as a new row in the table, filled in the same way, with its **Amount** cell open to type in. A note above the table says what's left on the line or account. Like any table row, it's saved as you go; it doesn't count in the **Actual** until it's approved.

Categories and notes don't offer **Expense**: an expense goes on an account.

### Committed and Remaining

Once the project has [purchase orders](/help/project/spending#purchase-orders), the budget table and the top sheet show two more columns:

- **Committed**: what approved purchase orders coded to the row still have open, that is, promised to a vendor but not billed yet.
- **Remaining**: the Estimate less the Actual and the Committed: what's still free to spend. It shows red when it's below zero.

Tap the small arrow beside a **Committed** amount to see the purchase orders in it on the Spending page, with their table filtered to them (in full screen if the budget table is). An account's or line's form says how much is committed, with the same link. When an expense against a purchase order is approved, its amount moves from Committed to Actual. Closing a purchase order takes whatever it still has open off Committed.

### See the expenses in an Actual

When a category, account or line has approved or paid expenses, its **Actual** in the table has a small open arrow beside the amount.

1. Tap the arrow.
2. The [Spending](/help/project/spending) page opens with its table filtered to those expenses: **Status** set to Approved and Paid, and **Account** (and **Budget line**, for a line) set to the row you tapped. The **Total** row adds them up. An account's or category's typed amount isn't an expense, so it isn't in that total.
3. If the budget table is in full screen, the expenses table opens in full screen too; if not, it doesn't. Budget and Spending share one full screen setting, so **‹ Back to …** (or the menu) opens the other page in whichever mode you were last in.
4. Change those filters like any others, or tap **Clear filters** above the table to see every expense. Tap **‹ Back to Budget** to return.

## Globals

A **global** is a number many lines share, such as Shoot weeks. Pick it in a line's **Global** and the line uses the global's value in place of its amount, so changing the global changes every line that uses it.

1. Open **Globals** and type a name and value, then tap **Add global**.
2. Set **Comes from** to **Shoot days on the schedule** to count the project's [shoot days](/help/project/shoot-days) instead of typing a value.

## Markups

A **markup** adds a percent on top, such as Contingency, a production fee or insurance. In **Markups**, add one with its **Percent**, then tap **Percent of** to pick the sections it's worked out from. With none picked, it's a percent of all sections.

## Versions

Keep several versions, such as a first draft, a bid and the approved budget.

- The version chip at the top right of each budget page (for example **First draft · Baseline ▾**) switches between them: tap it and pick a version. A lock shows on a locked one.
- **Edit version details** at the bottom of that list opens the version's form: its name, **Status** (Draft, Bid, Approved or Revised), estimate date, currency and notes.
- **Version actions**, beside the chip, opens the rest:
    - **Copy to a new version** copies the lines, globals and markups into a new version.
    - **Make baseline** marks the version the project measures against: the **Budget** column of the [cost report](#the-cost-report). One version is the baseline.
    - **Lock** stops anyone changing the version's lines, globals and markups until it's unlocked. Actuals can still be typed.
    - **Delete version** deletes it and its lines. The categories and accounts stay for the other versions.

## Import and export

**Export CSV** (the down arrow) and **Import CSV** (the up arrow) are buttons in the budget table's top bar, beside **Columns**. **Import CSV** shows only while the version isn't locked.

- **Export CSV** saves the version as a spreadsheet file, one row per line.
- **Import CSV** reads a spreadsheet saved as CSV: this page's own export, or a sheet laid out like a Google Sheet budget, with a letter row (A, B…) starting each category and columns such as Description, Units, Rate, Estimate and Actual. Categories and accounts the budget doesn't have yet are added, and total rows are skipped.

## Who can see the budget

A company admin opens **Who can see the budget** and taps a person's **Budget access**:

- **Manager**: sees and changes the whole budget.
- **Viewer**: sees the whole budget but can't change it.
- **Submitter**: adds their own expenses and requests purchase orders on the [Spending](/help/project/spending) page; can't see the budget or anyone else's expenses.

Funding is more private than the budget: only managers see where the money comes from on the [Money in](/help/project/money-in) page, and viewers see just the cash totals.

Company admins are always managers. Everyone else on the project sees no money at all. See [Who can see and change what](/help/permissions/who-can-see-and-change-what).
