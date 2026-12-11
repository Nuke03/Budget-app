# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two primary users: Fabio and his partner, each with a private personal finance space, plus an optional shared household space (the Casa) that every member of the household can see. Both check the app frequently on iPhone throughout the day — logging a purchase right after making it, or glancing at it before deciding whether to spend.

The roles in the Casa are not symmetric. Fabio keeps the accounts: he sets up the quota plan, runs the monthly check-in and watches what to set aside. His partner uses the Casa occasionally, often when they are together and he says "add it here": she needs to know how much to pay in and by when, whether they are square, and a one-tap way to add a shared expense. The member who created the household manages it; the others get a simple view with "Vedi tutto" one tap away. Neither of them was ever taught household economics, and both want the app to teach it as they go.

## Product Purpose

Replaces a Google Sheets budget tracker (Weekly Expense + Income Tracker, fed via Google Forms) that was accurate but unusable from a phone. The product exists to answer one question at a glance, at any moment: "how much can I safely spend right now?" Success is the user trusting that number enough to actually use it instead of guessing from their bank balance.

Since November 2026 the product also has to *support* rather than demand work (Fabio: "deve essere di supporto e aiutarti a gestire, non diventare a sua volta un lavoro"). Opening the app answers three things: how the month is going compared with the usual (andamento), one thing to improve tied to the user's own numbers (one tip, never a list), and a reminder when something is falling behind. The Casa replaces Tricount for the couple once it is set up, so adding a shared expense must be at least as fast as in Tricount, and nothing may have to be recorded in two places. Approved design: `docs/superpowers/specs/2026-11-11-app-di-supporto-design.md`.

## Positioning

Unlike a raw bank balance or a generic budgeting app's category totals, this app's headline number ("disponibile libero") already nets out money that is spoken for but not yet spent — money reserved instantly for a goal (bloccato) and money accruing gradually toward a future deadline (dilazionato, e.g. a car tax due in November). A neighboring app that only sums categories or shows the bank balance cannot make the same "safe to spend now" claim truthfully. For a dilazionato goal where the user has confirmed at least one deposit ("Ho messo da parte"), only the confirmed amount is reserved, capped at the time-based quota. A rientro (a self-instalment, "Rimetti a rate", toward a savings account or a cassetto) also nets out what has accrued but is not yet moved: for a savings account, the rates still to move come off the disponibile until the user moves them.

## Operating Context

- Daily quick-entry of expenses/income from a phone, ideally under 10 seconds per transaction. The + button opens the "Cosa vuoi fare?" menu, which lists every action with a one-line explanation; a spesa is one tap from it (3 taps in total: +, "Registra una spesa", amount).
- Periodic manual updates of bank account balances (no bank integration — the user types in the number themselves).
- Occasional creation of budget goals ahead of a known future expense (a trip, a gift, a recurring annual bill) or an immediate one (an upcoming purchase they want to "set aside" money for).
- Reviewing spending history/breakdown by category, less frequently than daily entry.
- Installed to the iPhone Home Screen as a PWA — opened like an app, not typed as a URL each time.
- Rare phone notifications (verified working on Fabio's iPhone in Italy, 11 November 2026): after 2 days with no expense logged (at most one every 3 days), the month's check-in for whoever manages the Casa, the quota payment 3 days before it is due. At most one notification per person per day, never at night. Tapping the expense reminder opens a one-minute catch-up ("Rimettiamoci in pari"): a card total, a cash estimate, or "Non ho speso niente"; estimates are saved as "Senza dettaglio" with a "stima" label, never split into invented categories.
- Quick entry asks only for the amount; space (personal or Casa), who paid, account and category are prefilled from habits and shown in one summary line that is tapped to change.
- Moving from Tricount: only today's balance between the two members is entered, no history import.
- Rimetti a rate (menu del +): the user puts back money taken from savings, in instalments, choosing the destination (a personal savings account outside the disponibile, a personal cassetto, or a Casa cassetto), the amount and the months (2, 3, 4, 6 or 12). The app computes the monthly rate, which leaves the disponibile by itself each month. A cassetto rises by itself; for a savings account, the Home "Prossimo" line says "Sposta X sul Nome." until the user moves the money. After an expense taken from a savings account outside the disponibile, the app asks once whether to put it back in instalments, with "Sì, rimettili" and "No, va bene così". Nothing is ever framed as a debt or as being behind.
- Sposta tra i tuoi conti (menu del +, shown with at least two personal accounts): moves money between two of the user's own accounts in one step, updating both balances together and writing a "Spostato da X a Y" line in the Storico. It is neither an expense nor income. Deleting that line with "Annulla" restores both balances. Rientri and transfers are personal and never appear in the Casa.
- Spese fisse (Altro → Spese fisse): the user lists the bills that come back on their own, such as a streaming subscription or an insurance policy, with the account, the amount, the frequency and the day of the charge. A monthly one leaves the disponibile in full before the charge. A bill every 2 or more months sets aside a share each month. A bill of the 31st falls on the last day of shorter months and returns to the 31st. When the account is outside the disponibile, the Home asks to move the month's instalment ("Tra N mesi arriva …: sposta … sul …") and sends one phone notification per bill per month. Charges that leave by themselves appear in the Home as "Oggi è uscito" and in the Storico, and the user can correct the amount.

- Agevolazioni e scadenze (`/agevolazioni`, personal): the user answers four questions (ISEE, comune, affitto, studente; the P.IVA is known from the app, never asked) and sees which aids and deadlines could apply, each with its official source and the date it was last checked. The app gives general information only: no personalised tax or benefit advice, and "un CAF" or "l'ufficio dottorato" for doubts. Its content (aid rules, thresholds, links) is reviewed once a year, around January, because the rules change each year; any entry not checked for over 12 months says so. Personal data, never shown in Casa.

## Capabilities and Constraints

- Supabase Auth accounts, with data protected by Postgres Row Level Security: personal rows (`household_id` null) are readable and writable only by their author; household rows (`household_id` set) are readable and writable by every active member of that household. Personal data is never visible to another member, not even as totals. A household has N members who join with a shareable invite code; no self-service signup.
- Manual-only account balances — deliberately no Open Banking/PSD2 integration (cost and complexity).
- Every write uses optimistic UI (interface updates immediately, write happens in the background); no offline support — the app requires connectivity at the moment of an action, not for the whole session.
- Must run entirely on free tiers: Supabase (Postgres + Auth) and Vercel hosting, €0/month.
- Currency is EUR only, `it-IT` number/date formatting throughout; all UI copy is in Italian.
- Shared household management (common account, monthly contributions, shared expenses and bills) is built in stages; the personal space and the household space stay separate, and the second never exposes the first.

## Brand Commitments

None yet. The app currently has the placeholder name "Budget" and no established visual identity, logo, or color story — this is exactly what's being decided now.

## Evidence on Hand

The original Google Sheet ("Weekly Expense + Income Tracker") exists as a reference for what data and calculations the old system tracked (categories, weekly/monthly rollups, a sinking-fund calculator for irregular expenses), but no historical data is being migrated into the new app — it starts fresh by explicit user decision.

## Product Principles

1. The safe-to-spend number is the product — every screen should make that number feel earned and trustworthy, never like an estimate.
2. Entry speed beats completeness — logging a transaction should never feel like filling out a form.
3. Two private worlds, one shared home: personal finances stay invisible to everyone else in the household, while the household's own money (common account, shared expenses, bills) is visible to all its members. Nothing in the UI should make anyone second-guess which is which.
4. Free-tier-first — no feature should require a paid service or integration.
5. Feels like an app, not a form — the current implementation reads as plain web forms; the product goal is a native-feeling mobile experience (the reason this design pass exists).
6. Support, not work — the app tells you what to do next, one thing at a time; anything that adds work without helping is wrong even when the numbers add up. Rare reminders beat frequent ones.
7. Teach while deciding — plain Italian, no jargon, no guilt, no gamification; every key number has a "Come si calcola?" or "Perché?" one tap away. Both now exist: the guided P.IVA section (irregular income, F24 deadlines) and the personal learning path (Impara, with its Primi passi), entered from the tip's "Perché?".

## Accessibility & Inclusion

No accessibility standard has been specified by the user. Given the two named users, no specific accessibility need is currently known.
