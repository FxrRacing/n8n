# n8n-nodes-fxr-netsuite

FXR's n8n nodes for **NetSuite**. Ships inside the FXR n8n image (see `scripts/fxr/README.md`).
No runtime dependencies.

## Nodes

### NetSuite

| Resource | Operations |
|----------|-----------|
| **Record** | Create, Get, Get Many (REST `q` filters, pagination), Update, Delete. Sales Order, Customer, Item Fulfillment and Inventory Adjustment have a typed **Fields** form (with line items); every record type also accepts a raw **JSON** body. Custom record types supported. |
| **Saved Search** | Run a saved search by script ID or internal ID through REST web services, with nothing to deploy. Rows keep the column order of the search and use field IDs or headings that you enter. An optional RESTlet gives the headings from NetSuite and extra filters. |
| **SuiteQL** | Execute SuiteQL with automatic pagination. |
| **Raw Request** | Signed request to any `/services/rest/...` endpoint. |

Flagged `usableAsTool`, so AI Agent nodes can call it.

### NetSuite Trigger

Polling trigger. Watches a SuiteQL table (`transaction` with a type filter, `customer`, `vendor`,
`contact`, `item`, or a custom record table) for **created** or **created/updated** rows using
`datecreated` / `lastmodifieddate`. Re-queries with a configurable overlap and de-duplicates by
id + timestamp, so NetSuite's commit lag doesn't drop or double-fire records. Manual runs return the
last 24 hours (max 10 rows) so you can see the shape of the data.

## Authentication

Both nodes offer two credential types.

**Token-Based Authentication (OAuth 1.0a, HMAC-SHA256)**
1. Setup → Company → Enable Features → SuiteCloud: *REST Web Services*, *Token-Based Authentication*.
2. Setup → Integration → Manage Integrations → New: check *Token-Based Authentication*. Copy the
   consumer key and secret.
3. Setup → Users/Roles → Access Tokens → New: pick the integration, a user and a role with *REST Web
   Services* and *Log in using Access Tokens*. Copy the token ID and secret.
4. Account ID from Setup → Company → Company Information (sandboxes look like `1234567_SB1`).

**OAuth 2.0 Machine-to-Machine (client credentials, JWT bearer, PS256)**
1. Generate a key pair:
   `openssl req -x509 -newkey rsa:4096 -sha256 -keyout key.pem -out cert.pem -nodes -days 730`
2. Setup → Integration → Manage Integrations → New: check *OAuth 2.0* → *Client Credentials
   (Machine to Machine) Grant*, scope *REST Web Services* (and *RESTlets* only if you use the
   saved search RESTlet). Copy the client ID.
3. Setup → Integration → OAuth 2.0 Client Credentials Setup → Create New: pick the integration,
   a user and role, upload `cert.pem`. Copy the Certificate ID.
4. In n8n, paste `key.pem` into the credential's Private Key field.

Tokens are cached in memory and refreshed 30 seconds before expiry.

## Saved Searches

The node runs the search through REST web services:
`GET /services/rest/query/v1/savedsearch/{id}/result` (NetSuite 2026.2 or later). NetSuite needs no
script. REST keys each value by field ID and column position, for example `formulatext[18]`, and
sorts the keys alphabetically. The node puts the values back in the column order of the search.

**Column Names** sets the keys of each row:

| Column Names | Keys | Needs |
| --- | --- | --- |
| **Field IDs** (default) | The field IDs, for example `internalid` and `pricing.currency`. A field ID that occurs again gets a number, for example `formulatext (2)`. | Nothing |
| **Headings You Enter** | The headings in **Column Headings**, one on each line, in column order. A heading that occurs again gets a number, for example `Color (2)`. | Nothing |
| **Headings From the RESTlet** | The column headings that NetSuite returns. | The FXR RESTlet (below) |

REST web services cannot return the column headings. So with **Headings You Enter**, copy the
headings from the results page of the saved search. The first heading names the first column, and
so on. If the number of headings does not match the number of columns (for example, after a
change to the saved search), the node stops with an error. It does not attach a heading to the
wrong column.

**List Values** sets the value of list and record fields:

- **Display Text** (default): the text that the saved search results show, for example `CAN`.
- **Internal ID**: the internal ID, for example `1`.
- **Both**: `{ value, text }`.

Every row gets the same keys. A value that NetSuite does not return becomes `null`.

For all modes:

- Sort the search by a stable column, for example Internal ID. Without a stable sort, records that
  change during a run can cause duplicate or missing rows.
- Make sure that the credential's role can see the search. Make the search Public, or add the role to
  its Audience.

### RESTlet (optional)

Only **Headings From the RESTlet** and **Additional Filters** use the RESTlet, because REST web
services cannot return the headings or add criteria. To use them:

1. Customization → Scripting → Scripts → New → upload `suitescript/savedSearchRestlet.js`.
2. Create Script Record (RESTlet), then Deploy. Set status *Released*, audience = the role used by
   your token or certificate.
3. Copy the **Script ID** (e.g. `customscript_fxr_saved_search`) and **Deployment ID** into the
   NetSuite credential.

The RESTlet returns `{ columns, results, pageIndex, pageCount, total }`. `columns` lists the
headings in column order, and each item in `results` uses them as keys.

## Notes

- **Record IDs**: internal ID, or `eid:MY-EXT-ID` to address by external ID. The same prefix works in
  typed reference fields (e.g. Location `eid:WH-EAST`).
- **Get Many filters** use the REST query syntax, e.g.
  `email IS "jane@example.com" AND dateCreated AFTER "2026-01-01"`.
- **SuiteQL** is the fastest way to read (joins, aggregates); the Record resource is for writes.
- Create returns `{ success, id, recordType }`, extracting the new ID from the `Location` header.
- Transaction type codes for the trigger: `SalesOrd`, `CustInvc`, `ItemShip`, `CashSale`,
  `CustPymt`, `CustCred`, `RtnAuth`, `PurchOrd`, `ItemRcpt`, `VendBill`, `InvAdjst`, `TrnfrOrd`.

## Development

```bash
pnpm install
pnpm build        # tsc + copy icons to dist
pnpm test         # jest
pnpm typecheck
```

Local n8n: symlink `dist` into `~/.n8n/custom` or set `N8N_CUSTOM_EXTENSIONS` to the parent of
`dist`. In CI the package is compiled from the repo root with `tsc -p tsconfig.ci.json`, which uses
the monorepo's TypeScript and `n8n-workflow` build (no package install), and `dist` is copied to
`/usr/local/lib/node_modules/n8n/fxr-nodes/netsuite` inside the image.
