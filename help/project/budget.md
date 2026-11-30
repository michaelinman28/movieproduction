---
title: Budget
summary: Plan the project's money: a top sheet, categories and accounts, versions, globals and markups, with actuals beside the estimate.
order: 16
---
The **Budget** page holds the project's budget: what each part of the production should cost, and what's been spent so far. Only company admins and the people they choose see it.

{{shots budget}}

## Turn budgeting on

Budgeting is off until it's turned on twice: once for the company, then for each project that uses it.

1. A company admin opens the company page, taps **Edit company**, ticks **Use budgeting** and taps **Save**.
2. On the project's **Overview**, a company admin taps **Edit project**, ticks **Use budgeting** and taps **Save**.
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

## The top sheet

The **Top sheet** shows each section's categories with their **Estimate**, **Actual**, **Variance** (estimate minus actual, red when over) and share of the total. Under the sections come the **Subtotal**, each markup and the **Grand total**. Tap a category to open it in **Budget detail**.

## Fill in the budget

1. In **Budget detail**, choose **Simple** or **Detailed**. The page remembers your choice on this device.
2. To add a category, pick its **Section**, type a **Number** if you use them and a name in **New category**, then tap **Add category**.
3. Tap the category, then **Add account** in its form under the table. Name the account and tap **Save**.
4. Give the account its budget: tap the account and type **Units**, **Unit type** and **Rate** in its form under the table, then tap **Save**. Its **Estimate** is Units × Rate, and the form shows it as you type. In **Simple** you can also double-tap (or double-click) the Units or Rate cell in the table. For a flat amount, use Units 1 and Rate = the amount.
   - An account with several lines shows its total; switch to Detailed to change them.
   - When the account's line uses a global such as Shoot days, Units comes from the global and only Rate is typed.
5. In **Detailed**, tap an account and then **Add line**, **Add group** or **Add note**. Fill in the line's form and tap **Save**, or change its cells right in the table.

Account numbers can't repeat within a project's budget.

## Actuals

An account's form keeps the two apart: **Budget (in this version)** holds Units, Rate and the Estimate, and **Spent so far** holds what's been spent. Type the spending in **Actual so far** in the form, or in the account's **Actual** cell in the table. (Logging each expense with its receipt comes in a later phase; for now Actual is one running total per account.) Categories, sections and the top sheet add them up, and **Variance** shows what's left.

## Globals

A **global** is a number many lines share, such as Shoot weeks. Pick it in a line's **Global** and the line uses the global's value in place of its amount, so changing the global changes every line that uses it.

1. Open **Globals** and type a name and value, then tap **Add global**.
2. Set **Comes from** to **Shoot days on the schedule** to count the project's [shoot days](/help/project/shoot-days) instead of typing a value.

## Markups

A **markup** adds a percent on top, such as Contingency, a production fee or insurance. In **Markups**, add one with its **Percent**, then tap **Percent of** to pick the sections it's worked out from. With none picked, it's a percent of all sections.

## Versions

Keep several versions, such as a first draft, a bid and the approved budget.

- **Showing version** switches between them.
- **Copy to a new version** copies the lines, globals and markups into a new version.
- **Edit version** changes its name, **Status** (Draft, Bid, Approved or Revised), estimate date, currency and notes.
- **Make baseline** marks the version the project measures against. One version is the baseline.
- **Lock** stops anyone changing the version's lines, globals and markups until it's unlocked. Actuals can still be typed.
- **Delete version** deletes it and its lines. The categories and accounts stay for the other versions.

## Import and export

- **Export CSV** saves the version as a spreadsheet file, one row per line.
- **Import CSV** reads a spreadsheet saved as CSV: this page's own export, or a sheet laid out like a Google Sheet budget, with a letter row (A, B…) starting each category and columns such as Description, Units, Rate, Estimate and Actual. Categories and accounts the budget doesn't have yet are added, and total rows are skipped.

## Who can see the budget

A company admin opens **Who can see the budget** and taps a person's **Budget access**:

- **Manager**: sees and changes the whole budget.
- **Viewer**: sees the whole budget but can't change it.
- **Submitter**: for adding expenses (coming later); can't see the budget.

Company admins are always managers. Everyone else on the project sees no money at all. See [Who can see and change what](/help/permissions/who-can-see-and-change-what).
