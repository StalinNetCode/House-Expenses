# House Expenses

A small web app (GitHub Pages + Neon) for tracking household expenses.

**Live site:** https://housexpenses.sklss.co.uk/ (also https://stalinnetcode.github.io/House-Expenses/)

## Features
- **Sign-in required** (Neon Auth, email + password, verified with a 6-digit emailed code). Only verified e-mails listed under *Settings → Household members* can see or change data (Postgres Row Level Security).
- **Scan receipts** – photo or PDF. The image is stored privately in the Neon database and read in the browser (Tesseract OCR) to pre-fill amount, date, shop and category. Always check before saving.
- **Excel export** – fills every month sheet (`Jan_2026` … `Dec_2026`, columns A–E from row 4) of *your own workbook template* by editing the file's XML directly, so styles, drop-downs, merged cells, formulas and the Summary sheet are untouched. Excel recalculates totals on open. A 2026 template is reused for 2027 automatically (`_2026` → `_2027`).
- **PDF report** (month or year) with category totals, charts and all entries.
- **Charts** – spending per month (stacked by category), pie by category, by person, year-by-year; PNG/PDF export.
- **WhatsApp sharing** – on a phone the share sheet sends the Excel/PDF file to WhatsApp; on desktop the file downloads and WhatsApp Web opens with a summary. A text summary can be sent directly.
- CSV export.

## Structure
```
index.html          app shell
css/styles.css
js/config.js        Neon Auth + Data API URLs (data is protected by RLS)
js/backend.js       Neon client in plain fetch (auth, data, file storage)
js/app.js           UI, data, charts, PDF, sharing
js/xlsx-export.js   template-preserving Excel writer/reader (JSZip)
js/receipt.js       OCR + receipt parsing
neon/schema.sql     database schema and RLS policies
```

No personal data is stored in this repository – the workbook template and receipts are stored privately in the Neon database.
