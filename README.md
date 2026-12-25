# SAP S/4HANA PRCD_ELEMENTS Pricing Variance Debugger

<p align="left">
  <img src="public/logo.svg" alt="PRCD_ELEMENTS Pricing Variance Debugger logo" width="48" height="48" />
</p>

A zero-egress, browser-only utility for SAP SD consultants to compare two SE16N `PRCD_ELEMENTS` pricing exports side by side during upgrade regression testing or P1/P2 pricing triage.

**[Open Live Zero-Egress Demo](https://sap-prcd-elements-debugger.vercel.app)** — 100% client-side (0 KB uploaded) • Includes 1-click sample dataset.

![SAP S/4HANA PRCD_ELEMENTS Pricing Variance Debugger](docs/preview.png)

## Why It Exists

Comparing multi-item `PRCD_ELEMENTS` extracts in Excel routinely breaks because `VLOOKUP` collapses duplicate `KSCHL` entries, Excel strips leading zeros from `KPOSN`/`STUNR`/`ZAEHK`, trailing-minus numbers (`500.00-`) parse as text, and naive sums include inactive (`KINAK`), statistical (`KSTAT = "X"`), or accrual (`KRUEK = "X"`) rows.

This tool handles those SE16N quirks in memory and outputs a clean variance-only Markdown table ready to paste into Jira or ServiceNow tickets—without sending pricing or `VPRS` cost data to any server.

## Privacy & Client-Side Guarantee

- **Zero outbound network requests:** No backend APIs, telemetry, analytics, or external font/CDN fetches.
- **No browser storage persistence:** Uploaded files and parsed rows live strictly in memory for the current tab session.
- **Safe local parsing:** Runs in a Web Worker with a 25 MB file limit and disables SheetJS formula/HTML/style evaluation (`cellFormula: false, cellHTML: false, cellStyles: false`).

## Scope & Known Limits

- **`Calculated Net (approx.)` is NOT `VBAP-NETWR`.** It is a diagnostic approximation summing `KWERT` across rows where `KINAK = ""`, `KSTAT ≠ "X"`, `KRUEK ≠ "X"`, and the condition is non-tax (`KOAID ≠ "D"`, or not listed in `taxFallbackList` when `KOAID` is absent).
- **`PRCD_ELEMENTS-WAERS` is rate currency, not document currency (`VBAK/VBRK-WAERK`).** `KWERT` is stored in the document currency in SAP, so mixed non-percentage `WAERS` values (e.g., a USD freight rate on a EUR order) trigger a soft warning to verify `WAERK` rather than blocking `Net Delta`.
- **Does not replace `VA03`/`VF03` Pricing Analysis.** It surfaces *what* changed—not *why*. It does not execute ABAP `VOFM` routines, reconstruct pricing subtotals (`KZWI1`–`KZWI6`), evaluate condition scales/header-to-item redistribution, or compare pricing unit/UoM (`KPEIN`/`KMEIN`) or condition record numbers (`KNUMH`).
- **Not for production financial sign-off.** Validate root causes and final amounts directly in SAP S/4HANA.

## Run Locally

### Prerequisites

- **Git** and **Node.js** `22.12+` (`22.12+`, `24.x`, or `26+`; required by `vitest@5.1.2`).
- Network access to `registry.npmjs.org` and `cdn.sheetjs.com` (`xlsx` `0.20.3` is installed directly from the official SheetJS CDN and integrity-pinned in `package-lock.json`). If a corporate firewall blocks `cdn.sheetjs.com`, use the [live app](https://sap-prcd-elements-debugger.vercel.app) instead.

### Install & Start

```bash
git clone https://github.com/Palharevallabh/sap-prcd-elements-debugger.git
cd sap-prcd-elements-debugger
npm ci
npm run dev
```

Open the local URL printed in your terminal (typically `http://localhost:5173`). Press `Ctrl+C` to stop the dev server.

### Test & Build

In the project folder (or a separate terminal):

```bash
npm run test
npm run build
```

Click **Load S/4HANA Demo Data** to inspect a synthetic item comparison (`000010`, EUR):
- `K007` (`-5.00%`) and `ZDIS` (`-3.00%`) — percentage discounts (`WAERS = "%"`), with `ZDIS` inactive in Order B (`KINAK = "A"` → `STATUS_DIFF`)
- `KF00` — freight missing in Order B (`MISSING_IN_B`)
- `MWST` (`19.00%`) — recalculated tax base and value (`VALUE_DIFF`)
- `VPRS` — excluded as statistical (`KSTAT = "X"`)

## Configuration

Condition type descriptions, standard `KINAK` domain texts, and tax fallback condition types (`MWST`, `XR1`, `JR1`, `JOIG`, `JOCG`, `JOSG`) live in [`src/config/sapPricingConfig.json`](src/config/sapPricingConfig.json).

## Author

Built by **Vallabh Palhare** — connect on [LinkedIn](https://www.linkedin.com/in/vallabhpalhare762/) or explore the source on [GitHub](https://github.com/Palharevallabh/sap-prcd-elements-debugger).

## License

Released under the [MIT License](LICENSE).
