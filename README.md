<p align="center">
  <img src="assets/yourtr-logo.svg" alt="YourTR logo" width="128" height="128" />
</p>

<h1 align="center">YourTR</h1>

<p align="center">Local First ITR Filing Assistant.</p>

<p align="center"><a href="https://github.com/dragenox/yourTR">Comming Soon</a></p>

## Descritption
**Disclaimer: AI-assisted, human-directed open-source development.**

YourTR is a local-first Indian Income Tax Return (ITR) preparation assistant that simplifies tax filing through a guided, step-by-step experience. It helps individuals organise financial documents, import bank statements, categorise transactions, reconcile income, identify deductions, determine applicable ITR forms, compare tax regimes, and calculate taxes. All personal financial data and processing remain securely on the user's device.

It runs a Node.js service and a browser interface on `127.0.0.1`. It does not create an account, ask for PAN, connect to a bank or submit a return.

## Start the app

Requirements: Node.js 24 or newer and npm.

```sh
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. The service uses port `4174`. For a production-style local run:

```sh
npm run build
npm start
```

Then open `http://127.0.0.1:4174`.

## What works in this first build

- Anonymous saved workspace or a synthetic sample workspace.
- AY 2026–27 profile and return eligibility questionnaire.
- Salary, bank-interest and domestic-dividend inputs.
- Old and new regime estimates, including the standard deduction, limited manual 80C claim, section 87A rebate and 4% cess.
- Local CSV staging for common bank statement columns. Original row values remain alongside corrected values.
- Narration-based category suggestions that never change taxable income by themselves.
- Transaction edits, review status, duplicate-file detection, import undo and restore.
- Review summary and browser print-to-PDF handoff.
- SQLite persistence at `~/.yourtr/yourtr.sqlite`.

The service uses Node.js `node:sqlite` through Drizzle ORM. The browser sends data only to the local YourTR service during ordinary use.

## Current limits

This build supports a restricted estimate for AY 2026–27 only. It does not calculate house property, capital gains, foreign income, business or presumptive income, family pension, special-rate income, most deductions, advance-tax interest or late-filing fees. Return-form routing remains a preparation aid. Confirm the applicable form and final values with current official guidance before filing.

The SQLite database is stored locally but is not encrypted by this build. The app does not claim protection against another person who can access the same computer or its files. Use a device account you control and enable the operating system’s storage protection. Database encryption and supported backup/restore are planned before a broader public release.

## Development checks

```sh
npm run typecheck
npm test
npm run build
```

The test suite uses synthetic tax cases and CSV rows only.
