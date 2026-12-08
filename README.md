DukaanVoice

A voice-first digital bookkeeping assistant designed to simplify
everyday record-keeping for local kirana shopkeepers.

About the Project

Small shop owners often manage sales, purchases, expenses, and
inventory manually. DukaanVoice aims to simplify this process
by allowing shopkeepers to record transactions using simple
Hindi or Hinglish voice commands.

The application combines voice recognition, automated transaction
processing, inventory management, and persistent database storage
to make digital bookkeeping more accessible to small businesses.

Features

- Record sales, purchases, and expenses using voice input.
- Extract transaction details such as product, quantity, and amount.
- Add products and automatically update inventory.
- Track low-stock products.
- View transaction history with date and time.
- Monitor sales, spending, and stock alerts from the dashboard.
- Enter or correct transaction details manually when needed.
- Store inventory and transaction records persistently using MongoDB.
- Maintain data consistency through atomic database transactions.

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React, Vite, Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | MongoDB replica set, local or Atlas |
| Voice Recognition | Browser Web Speech API |
| HTTP Client | Axios |
| UI Icons | Lucide React |
| Containerization | Docker and Docker Compose |
| Version Control | Git and GitHub |

## Running the Project

### Prerequisites

- Git
- Docker Desktop
- A MongoDB replica set connection string. For local development without Docker, follow the V2 instructions below.

1. Clone the Repository

```bash
git clone https://github.com/lm-harshit/DukaanVoice.git
```

2. Open the project directory

```bash
cd DukaanVoice
```

3. Configure MongoDB Atlas if using a hosted replica set

- Create a MongoDB Atlas cluster.
- Create a database user with read and write permissions.
- Add your current IP address to the Network Access List.
- Obtain the MongoDB connection string.

4. Configure Environment Variables

Create a copy of `backend/.env.example` named `backend/.env`.

For Windows:

```powershell
Copy-Item backend/.env.example backend/.env
```

For Linux or macOS:

```bash
cp backend/.env.example backend/.env
```

Update the environment variables with your MongoDB configuration:

```env
MONGODB_URI=your_mongodb_connection_string
MONGODB_DB_NAME=dukaanvoice
PORT=5000
FRONTEND_URL=http://localhost:3000,http://localhost:5173
```

The actual `.env` file contains private credentials and must
not be committed to version control.

5. Build and Start the Application

Ensure Docker Desktop is installed and running.

```bash
docker compose up --build
```

6. Access the Application

- Frontend: http://localhost:3000
- Backend: http://localhost:5000

To stop the application:

```bash
docker compose down
```

Database Management

DukaanVoice uses a MongoDB replica set for persistent storage of
inventory and transaction records.

The original inventory and transaction collections remain compatible:

- `inventory` — stores product details, stock quantities,
  and low-stock thresholds.
- `transactions` — stores sales, purchases, and expense records.

Startup keeps legacy collections and `backend/data/db.json` untouched. See the production guide for explicit import into a registered shop.

MongoDB transactions ensure that transaction records and
associated inventory updates are processed atomically.

Voice Input

DukaanVoice uses the browser's Web Speech API for speech
recognition, configured for Hindi (hi-IN).

Google Chrome is recommended. Allow microphone access when
prompted and speak clearly in Hindi or Hinglish.

Example voice commands:

- "2 किलो चावल 120 रुपए में बेचा"
- "5 किलो चीनी 260 रुपए में खरीदी"
- "आज बिजली का बिल 1200 दिया"

If voice recognition is unavailable, transaction details
can also be entered manually.

Current Implementation

DukaanVoice began as a hackathon prototype. Transaction
details are currently interpreted using rule-based parsing
rather than a trained AI model.

The application has migrated from JSON file-based storage
to MongoDB, providing persistent data storage and improved
transaction reliability.

The project focuses on exploring how voice-based interaction
can make digital bookkeeping simpler and more accessible
to small shop owners.

Future Scope

- AI-powered natural language understanding.
- Support for additional regional languages.
- User authentication and authorization.
- Multi-shop management.
- Advanced business analytics and reporting.
- Cloud deployment.
## V2 business management

The React workspace includes product and stock history management, billing, customer Khata, suppliers, and printable business reports. The Express API stores these records in a MongoDB replica set. Existing inventory and transaction documents remain readable. Product metadata and historical costs stay optional, so upgrading requires no destructive migration.

### Local development

1. Use Node.js 22+, install the frontend and backend dependencies with `npm ci` in each directory, and configure `backend/.env` from `backend/.env.example`.
2. For development, point `MONGODB_URI` and `MONGODB_DB_NAME` at a separate local MongoDB replica set and test database. Register a fresh shop for development and use synthetic records only.
3. Run `npm start` in `backend` and `npm run dev` in `frontend`. Open the URL Vite prints. Set `VITE_API_URL` when the API runs on a port other than 5000. If `FRONTEND_URL` is configured, include the exact frontend origin.
4. Run `npm test` in `backend` to verify the business scenarios. The suite starts a temporary single-member replica set on loopback, ignores the local dotenv file, seeds synthetic records, and restarts the API to check persistence. It requires `mongod` on PATH or an absolute executable path in `DUKAANVOICE_TEST_MONGOD`. Run `npm run lint` and `npm run build` in `frontend`.

The backend Docker image includes the business routes and PDF fonts. The exported Express application remains available for serverless routing. Configure those environments with a transaction-capable MongoDB connection and build the frontend with the intended API origin.

### Accounting rules

- Money is stored as integer paise for new records. Each invoice line is rounded to the nearest paise. Invoice revenue equals line subtotals less the invoice discount.
- A paid stock purchase updates moving weighted-average cost using existing stock value plus the purchase amount, divided by the resulting quantity. Sales snapshot the cost at the time of posting. Opening stock or adjustments can use an explicitly entered average cost. Adjustments at an existing cost keep that cost unless edited.
- Billing and purchase forms accept compatible kg/g and litre/ml quantities. Inventory and cost calculations use the product's stock unit, with up to three decimal places. Invoice line prices apply to the selected billing unit.
- Cost of goods sold comes from the sold quantities and their cost snapshots. Gross profit equals sales minus COGS. Net profit also subtracts recorded operating expenses. When any sale in the selected range lacks historical cost, reports show known COGS and mark full profit unavailable.
- A credit sale recognizes revenue once and adds to customer Khata. Cash flow counts cash or UPI receipts and subsequent repayments, less paid purchases and expenses. Legacy records without payment methods are treated as paid. Outstanding credit and inventory reports are current snapshots. Daily, weekly, monthly, and custom filters use Indian calendar dates. The best-selling report ranks recorded quantities by product and stock unit.
- Stocked products must be adjusted to zero before archival. Invoices and movements retain their historical details. Suppliers support paid and credit purchases, and repayments are reflected in cash flow. The PDF uses INR amounts, embedded Latin and Devanagari fonts, shop details and optional GST fields.

### Business API

| Route | Purpose |
| --- | --- |
| `POST /api/inventory`, `PUT or DELETE /api/inventory/:name`, `GET /api/movements` | Product metadata, stock adjustment, archival and audit history |
| `GET or POST /api/customers`, `GET or PUT /api/customers/:id` | Customer records, linked invoices and Khata |
| `POST /api/customers/:id/payments` | Cash or UPI repayments |
| `GET or POST /api/suppliers`, `GET or PUT /api/suppliers/:id` | Supplier profiles and paid purchase history |
| `POST /api/transactions` | Voice and manual transaction posting, including optional supplier-linked purchase |
| `GET or POST /api/invoices`, `GET /api/invoices/:id/pdf` | Invoice history, atomic posting and inline PDF |
| `GET /api/reports`, `GET /api/reports/:kind.csv` | Reports with optional inclusive `from` and `to` dates in YYYY-MM-DD format |

Invoices and repayments require an `Idempotency-Key`. Send the same key and payload when retrying a submission. Stock, customer and transaction updates support the same header. Transactional writes link invoice, stock, financial transaction and credit ledger records. New business collections have schema validation where applicable, with unique indexes for SKU and invoice numbers. Phase 4 adds authentication and shop isolation. See the production guide for access requirements.

## V2 conversational assistant

Open **Voice assistant** from the workspace. Commands can be typed in Hindi, English, or Hinglish. The microphone starts only when selected, with Hindi (India) and English (India) recognition options. Change the recognition language or edit the live transcript if the browser mishears mixed-language speech. Responses support Hindi and English. Speech playback starts muted, and the workspace provides unmute, stop, and replay controls. Recognition and playback depend on the browser and its installed or available language services.

Examples

| Command | Result |
| --- | --- |
| `Sell two kilos of rice` → `Credit` → `Rahul Verma` | Asks for payment and customer, then builds an editable invoice |
| `Invoice 2 kg chawal for ₹140 and 1 kg chini for ₹50 cash` | Previews a two-line cash invoice |
| `Buy 500 g rice for ₹30 from Meera Wholesale` | Previews a stock purchase in the correct stock unit |
| `बिजली बिल डेढ़ सौ रुपये भरा` | Drafts a ₹150 expense |
| `Rahul Verma repaid fifty rupees cash` | Previews a Khata repayment |
| `Aaj ki sales dikhao` / `इस महीने का मुनाफा बताओ` | Reads sales or profit for an Indian calendar period |
| `Show low stock` / `Rahul Verma ka khata batao` | Reads inventory or customer balance |
| `Show invoice history for Anjali` / `Purchase history for supplier Meera this week` | Reads linked records by customer, supplier and period |
| `Show business insights` | Compares two completed seven-day periods and lists stock at or below its threshold |

The assistant uses deterministic language rules. `language.js` normalizes digits and number words, matches products and profiles, and interprets compatible units and dates. `engine.js` detects intent, extracts draft fields, and asks clarifying questions. `speech.js` adapts the browser speech interfaces. `Assistant.jsx` manages the conversation, editable preview, and explicit confirmation. `business.js` performs GET-only queries and maps confirmed drafts to the Phase 2 APIs with idempotency keys. Express and MongoDB still enforce stock, credit, and accounting rules. No external LLM or paid API is required. Conversation history and drafts are kept in workspace memory until the assistant is closed or reloaded.

Click **Confirm and save** to post anything. A spoken or typed “confirm” can bring attention to the preview, and the button is required to perform the write. The assistant can use the catalog selling price when available, shows the actual invoice total, and asks about unresolved products, customers, prices, units, or payment methods. Name matching covers configured aliases and limited cross-script spelling variations. Current stock and Khata answers are snapshots. Profit remains unavailable where historical cost is missing. Insights use recorded totals and configured thresholds. They show restocking suggestions separately from observed facts. The assistant supports one product per supplier purchase, while sales can include multiple products.

Run `npm test` in `frontend` for the transcript and speech-adapter suite and `npm test` in `backend` for isolated database and accounting regressions. Headless browser tests simulate microphone permission and transcription events. Physical microphone capture and voice quality depend on the review device.

## Phase 4 · Accounts and deployment

The app now requires a shop account. Start the API with an isolated MongoDB replica set and use **Create a shop** on the frontend. Complete your shop profile and create employee accounts from **Settings**. Production uses HTTPS, a same-origin API, and the exact allowed origin configured in the backend.

See the [production guide](docs/production.md) for the architecture, roles, API, tax and payable accounting, environment setup, Docker and Vercel routing, backup, migration and recovery. Existing flat records are preserved and require an explicit dry-run import into an assigned empty shop.

## Release QA

The [release verification matrix](docs/release-qa.md) covers the desktop and mobile journeys, authorization and accounting tests, Docker runtime, restore drill, known limitations and commit strategy. The [staging release gate](docs/production.md#staging-release-gate) describes an isolated HTTPS preview and rollout checks.

## V1 and V2 presentation releases

| Version | Git ref | Presentation entry |
| --- | --- | --- |
| V1 | [main](https://github.com/lm-harshit/DukaanVoice/tree/main) · [v1.0.0](https://github.com/lm-harshit/DukaanVoice/tree/v1.0.0) | [Frontend](https://dukaan-voice-opal.vercel.app/) · [Backend](https://dukaanvoice-backend.vercel.app/) |
| V2 | [v2](https://github.com/lm-harshit/DukaanVoice/tree/v2) | [Staging frontend](https://dukaanvoice-v2.vercel.app/) · [Backend health](https://dukaanvoice-v2-backend.vercel.app/api/health) |

Use synthetic data for presentation shops. The [V2 staging runbook](docs/v2-staging.md) records the separate cloud setup and live verification. The [local QA matrix](docs/release-qa.md) documents the verified containerized release candidate.
