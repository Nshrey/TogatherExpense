# together. — Dashboard redesign

This is a drop-in update of the original vanilla HTML / CSS / JavaScript expense book.

## What's changed

- Responsive dashboard with desktop navigation and mobile navigation.
- Light and dark themes; the selected theme is remembered on this browser.
- All-time expense summary, this-month spending and settlement status.
- Four quick expense actions and a redesigned expense/payment form.
- Category spending ring and precise category amounts, six-month spending chart, and a payer breakdown. Payments are excluded from spending; the month selector applies to categories, payer contributions and transaction history. The trend always covers the last six calendar months.
- Searchable, sortable transaction history with category icons, date grouping (when sorted by date), existing filters, editing and deletion.
- Undo for new/edited entries as well as the original undo actions.
- Simplified account, storage and backup controls.

## Install / test locally

1. Make a backup of your current project and data.
2. Extract this archive into your project root, retaining its folder structure.
3. Replace the supplied HTML, CSS and JS files. If your existing entry point is named `index.html`, copy the contents of `together_expenses.html` to your existing entry point instead.
4. Preserve your existing `manifest.webmanifest`, `sw.js` and `icons/` files. They were referenced but were not in the uploaded source set, so this archive does not overwrite them. If your service worker precaches assets with a versioned cache, bump the cache name in your existing worker before publishing, or it may serve the old UI.
5. To preview, run this command in the extracted folder:

   ```sh
   python -m http.server 8000
   ```

   Open http://localhost:8000/together_expenses.html. Core features run without PWA assets. The browser may report missing manifest/icon/worker requests if those optional original files are not installed.

## Integration and data

- The existing `supabase.js`, `supabase-config.js` and `sync.js` files are byte-for-byte copies of your supplied files.
- No database schema change, credentials change, deployment or live data change was made.
- The existing localStorage keys, expense structure, backup format, split percentages, treat/payment behavior and settlement calculation remain compatible.
- To keep the same local-only records, use the existing application's origin or restore a previously exported backup. Different local hostnames/ports have separate localStorage.
- The supplied Supabase key is a publishable key. The project still depends on your existing Supabase access policies and account setup. Don't place any private or service-role key in frontend source.

## Validation

- JavaScript syntax checked.
- HTML IDs checked against all app and sync script selectors.
- Local JavaScript smoke tests with simulated DOM and test data passed for add, split and payment, edit, delete/undo, search, type/month filters, sorting, chart markup, theme preference and local persistence.
- A real browser preview could not be completed because the Chromium binary was not installed in the execution environment. Visual responsiveness and authenticated Supabase sync therefore need to be checked in your own browser before publishing.
