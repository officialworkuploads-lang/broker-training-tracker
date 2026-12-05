# Broker Training & Project Familiarisation Tracker

A free, zero-setup standalone web application implementing the complete **RM-Wise Matrix, Attendance Register, Daily RM Reporting & VP Sales Management Dashboard**.

## Key Features
- **Strict 6/6 Completion Rule**: Tracks Milestones **A–F** (3 PPT Trainings + 3 Physical Site Visits). Only `6/6` is classified as **FULLY TRAINED**; `0–5/6` stays **PENDING**.
- **VP Sales Dashboard**:
  - Live KPIs (Assigned, Initiated, Fully Trained, Pending, Completion %, Total Attendances)
  - **RM-Wise Category Achievement Matrix**: Shows exact count & % each RM achieved in every category (A, B, C, D, E, F) + clickable per-RM Executive VP Report
  - Visual SVG Charts (RM Completion Bar Chart, Milestone A–F Funnel, RM-Wise Coverage Heatmap)
  - **1-Click 4-Sheet Excel Export (`.xls`)** & **Printable VP Management Review Report** with Sign-Off block
- **Google-Form-Style RM Submission Portal (`?mode=form`)**:
  - Tab 1: Log Milestone (A–F) with mandatory Date, Attendee Count, Evidence/Visit Log & Supporting Attendee Register (Names & Mobiles)
  - Tab 2: Daily RM End-of-Day Report (auto-fills today's counts & pending broker follow-ups)
  - Tab 3: Register single or bulk assigned broker companies
- **RM-Wise Master Broker Matrix** (`✓`/`✗` clickable cells + RM reassignment audit log)
- **Attendance Matrix & Supporting Attendance Register**

---

## 3 Free Ways to Run & Share With Your Team

### Option 1: Office Wi-Fi Live Team Sync (Free, Zero Accounts Needed)
Run one command on your Mac/PC:
```bash
python3 server.py
```
- Open **VP Dashboard**: `http://localhost:8080/`
- Share **RM Form Link** on WhatsApp with your team on the same Wi-Fi: `http://<your-computer-ip>:8080/?mode=form`
- All submissions save automatically to `data/store.json`.

### Option 2: Free Public Internet Link on Netlify ($0/month)
Deploy this folder to **Netlify** (free Starter plan):
- Built-in `netlify/functions/tracker.mjs` uses **Netlify Blobs** to sync all RM submissions globally across phones and laptops for free — no external database or API keys needed!
- Share `https://your-site.netlify.app/?mode=form` with RMs and keep `https://your-site.netlify.app/` for the VP Dashboard (with optional VP PIN in Settings).

### Option 3: Instant Offline Mode (Double-Click)
Simply double-click `public/index.html` in any browser — works 100% offline using browser storage, with full **4-Sheet Excel export** and **JSON Export/Import Merge**.
