---
title: Money in
summary: Track where the money comes from (investors, loans, grants, sponsors, tax credits, pre-sales, crowdfunding, your own money), what's been pledged and received, and the cash you have against what you've spent.
order: 18
---
The **Money in** page shows where the production's money comes from and how much cash you have. It puts the money that's come in beside the money that's gone out on the [Spending](/help/project/spending) page, so you can see early if you'll run short.

{{shots money-in}}

**Money in** is in the project's menu while budgeting is on. Funding is private: only company admins and people with **Manager** budget access see the funding sources and their terms. People with **Viewer** access see the cash position only, never who put in what, since a viewer may be one of your investors. Submitters don't see the page. See [Who can see the budget](/help/project/budget#who-can-see-the-budget).

## At the top

Three tiles under the heading sum it up: **Pledged** (from sources marked **Pledged** or **Signed**), **Received** (and what share of the pledges that is) and **Cash on hand** (received minus spent). People who can't see the funding sources see **Received**, **Cash on hand** and **Free cash** instead.

Then come **Funding sources** (each with a bar of what it has paid of what it pledged, over its table), **All payments** and, at the bottom, **The cash position**.

## The cash position

The boxes at the top of **Cash position** add it all up:

- **Received**: money that has come in from all your funding sources.
- **Spent**: paid expenses, actuals typed straight into the budget, and petty cash handed out (less any cash handed back). Receipts on a petty cash float don't count again, since the cash already left when the float was given.
- **Cash on hand**: received less spent.
- **Bills and open POs**: approved expenses not paid yet, and what approved purchase orders still have open. Both are money you owe now.
- **Free cash**: cash on hand less bills and open POs. If it's below zero, a red line says by how much.
- **Still expected**: money due from sources marked **Pledged** or **Signed** that hasn't come in yet, with a date or without.

### The chart and the week-by-week table

The chart shows the cash at the end of each week. The solid line is what happened; the dashed line from this week on is the forecast, which adds money still expected on its date and takes off the bills and open POs this week. Tap or hover a week for its numbers. A red dot marks a week the cash goes below zero, and a line under the boxes names the first week the forecast runs short.

The table under the chart has the same weeks, with **Received**, **Paid out**, **Expected in**, **Due now** and **Cash at week end**:

- The first row holds actuals typed straight into the budget, which have no date.
- Money expected on a date that's already passed counts in this week, since it's still owed.
- The last row holds money expected with no date yet.

Tap the **Full screen** icon to see the whole table, and **Refresh** to load the latest.

## Funding sources

{{shots funding-sources}}

### Add a funding source

1. Open **Money in** in the project's menu.
2. Tap the floating **New source** button at the bottom right. A blank form opens with every field: type the **Source** (for example "Aunt May" or "State film grant"), pick its **Kind** and type the amount **Pledged**, then the rest:
   - **Status**: **In talks** (not counted yet), **Pledged**, **Signed**, or **Declined** (nothing more is expected from it). The **Pledged** total under the table counts only Pledged and Signed sources, and the heading shows how much of it is signed, for example "$17,000 signed of $28,900 pledged".
   - **Contact**, **Phone** and **Email**: who to talk to.
   - **Terms and notes**: the deal, such as the equity share, the interest on a loan, conditions on a grant, or when it's paid back. Type **@** to mention someone; only budget managers can be alerted (see [Mention people and things in notes](/help/project/project-notes-and-journal#mention-people-and-things-in-notes)).
3. Tap **Create source**. Its form stays open, now with its **Payments**.

### Cards or Table

Funding sources open as **Cards** every time: each card shows the source's kind, contact, status, a bar of what it has paid of what it pledged, and its next payment due. Tap a card to open its form. Tap **Table** at the top right of the section to see them as a table instead. Either way, **‹ ›** in the bar at the top of an open form step to the source before or after.

The kinds are **Investor (equity)**, **Loan**, **Grant**, **Sponsor or product placement**, **Tax credit or rebate**, **Pre-sale**, **Crowdfunding**, **Own money** and **Other**.

Tap a source (its card or its row) to open its form, change anything and tap **Save source**. You can change any of these straight in the table too: tap **Kind** or **Status** to pick from a list, or double-tap (or double-click) a cell to type. Tap a **Next due** date to see that source's payments.

### Work in full screen

Tap the **Full screen** icon at the right of the table's toolbar to see just the sources, and change them right in the table:

- **+ Add source** (just **+** on a phone) adds a row and starts typing its name.
- The **trash can** at the left of a row deletes it. It's grey for a source that money has come in from, which can't be deleted.
- **Payments** on a row opens that source's payments in full screen, with **+ Add payment**. A new payment starts with the amount not scheduled yet (or the last payment's amount), ready for you to type the date it's expected. Tap **‹ Funding sources** to go back to the sources, still in full screen.

### Payments

Each source's money comes in as one or more payments. Open a source, then under **Payments**:

1. Tap **Add payment**. A blank payment form opens, with the amount not scheduled yet filled in.
2. Type the **Amount** and the date it's **Expected on** (leave it empty if there's no date yet). If the money is already in, pick **Received** in **Status** and type the **Received on** date (empty means today). Add a **Note** if you like.
3. Tap **Create payment**.

Tap a payment in the table to open its form: change anything and tap **Save payment**, or tap **Delete payment**. When an expected payment arrives, tap its **received today** button, or pick **Received** in its **Status** (today becomes its received date). You can also change any payment straight in its table, or tap the trash can to delete it.

The table of sources shows each one's **Received**, **Expected** (payments set up but not in yet), **Not scheduled** (pledged but not set up as a payment yet) and **Next due**.

A tax credit or rebate usually arrives months after wrap, once the costs are audited. Add it as a source with a payment expected then, so the forecast doesn't count on it during the shoot.

## All payments

**All payments** lists every payment from every source, oldest first, so you can see what money is coming in and when. It's the same payments as each source's own **Payments** table: a change in one shows in the other.

It opens as **Cards** every time (amount, source, when it's due and its note); tap **Table** for the table. Tap a payment, card or row, to open its form under the list, change anything and tap **Save payment**. To add one, tap **New payment** at the top right of the section, pick the **Source** it comes from, fill in the rest and tap **Create payment**.

In the table:

- **When** says where each payment stands: **Received**, **Overdue**, **Next 30 days**, **Later**, **No date**, or **Not counted** (its source is In talks or Declined). Tap the **When** filter and tick **Overdue** and **Next 30 days** to see what to chase.
- Tap the green arrow beside a source to open it: its details under **Funding sources**, or in full screen, the **Funding sources** table in full screen showing just that source. Tap **‹ All payments** to come back.
- Tap the green arrow beside an amount to open that payment in its source's **Payments** table, highlighted. From full screen it opens in full screen, with **‹ All payments** to come back.
- Pick **Received** in a payment's **Status** cell when the money arrives, or double-tap (or double-click) an amount, date or note to change it.

All payments has full screen too, with a trash can on each row and **+ Add payment** (just **+** on a phone): pick the source it comes from, and the new row starts with what that source hasn't scheduled yet (or its last payment's amount), ready for you to type the date it's expected.

### Delete a funding source

Tap **Delete source** at the bottom of its details. A source that money has come in from can't be deleted, since that's the record of it: mark it **Declined** instead, or delete its received payments first if they were entered by mistake.
