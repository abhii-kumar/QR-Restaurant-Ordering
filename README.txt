QR RESTAURANT ORDERING — NETLIFY FRONTEND + GOOGLE SHEETS BACKEND

PROJECT FILES
- index.html: customer menu/cart/checkout + staff dashboard.
- Code.gs: Google Apps Script API connected to your Google Spreadsheet.
- netlify/functions/api.js: server-side proxy; keeps Apps Script URL out of browser code.
- netlify.toml: Netlify function routing.

PART A — GOOGLE SHEETS / APPS SCRIPT
1. Create a new Google Spreadsheet.
2. Open Extensions > Apps Script.
3. Replace Code.gs with the supplied Code.gs. You do NOT need an HTML file in Apps Script.
4. Save. Select setupSystem from the function list and Run it once. Approve permissions.
5. Open the spreadsheet and edit the Settings tab:
   RESTAURANT_NAME = your restaurant name
   CURRENCY = ₹ (or your currency symbol)
   TAX_PERCENT = 0 (or your applicable percentage, e.g. 5)
   ADMIN_PIN = replace ChangeThis123 with a strong private PIN/password
   PHONE_REQUIRED = TRUE or FALSE
6. Edit Menu, Categories and Tables sheets. Keep the column headers unchanged. Available/Active should be TRUE or FALSE.
7. Apps Script > Deploy > New deployment > Web app:
   Execute as: Me
   Who has access: Anyone
8. Deploy and copy the full URL ending in /exec. Do not put it into index.html.

PART B — NETLIFY
1. Extract this ZIP into a folder.
2. Upload the folder to a GitHub repository, or drag the folder to Netlify's manual deploy (Git deploy is recommended for future updates).
3. In Netlify, open Site configuration > Environment variables.
4. Add:
   Key: GAS_WEB_APP_URL
   Value: the full Apps Script /exec URL copied in Part A.
5. Save the variable, then trigger a fresh deploy. Netlify functions need a redeploy after environment-variable changes.
6. Your Netlify site URL is the customer-facing URL. Add your own domain in Netlify if required.
7. Open https://YOUR-SITE.netlify.app and test customer ordering.

IMPORTANT ROUTES
- Takeaway menu: https://YOUR-SITE.netlify.app/
- Table QR: https://YOUR-SITE.netlify.app/?table=T01
- Staff dashboard: open the site and choose Staff login.
- API proxy: /api/v1 (do not manually open in a browser; it accepts POST requests).

ORDER / PAYMENT FLOW
- Customers can place a TABLE order from a table QR or TAKEAWAY order from the main website.
- Orders are saved to Orders and Order_Items sheets.
- New orders begin with status NEW and payment status UNPAID.
- Staff move orders through ACCEPTED > PREPARING > READY > SERVED > COMPLETED (or REJECTED).
- After receiving cash/UPI/card at the counter, staff choose Mark paid. Payment is recorded in Orders and Payments.
- Customer order confirmation checks status periodically.

TEST BEFORE GOING LIVE
1. Test a table QR and confirm the correct Table_ID is saved.
2. Test takeaway and confirm Table_ID is blank.
3. Check item quantities, subtotal, tax and total against the sheet.
4. Test invalid/inactive table IDs.
5. Test admin PIN, status changes and duplicate Mark paid clicks.
6. Test from a phone using mobile data, not only your office Wi-Fi.
7. Confirm menu prices and tax settings with your accountant/business owner.

SECURITY / LIMITATIONS
- Change the default ADMIN_PIN before sharing the site. Do not share the Settings sheet publicly.
- Keep the Google Spreadsheet private. Only the Apps Script executes as the owner.
- The Netlify proxy hides the Apps Script URL from normal frontend source, but it is not a secret authentication boundary. The public order API must remain callable by customers.
- Admin PIN is checked on every admin API request. This is a starter-level shared staff login; for multiple staff, audit logs, roles, rate limiting, and high-volume production use, upgrade authentication/backend.
- No online payment gateway is included. All payments are collected and marked at the counter.
- QR images currently use a third-party QR image service. For permanent print material, download and test generated QR codes or replace with a self-hosted QR generator.
- Google Sheets/Apps Script has quotas and is not ideal for very high order volume or real-time POS traffic. Back up the spreadsheet regularly.
- Never store card details, passwords, or sensitive personal information in these sheets.
