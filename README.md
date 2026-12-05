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
- Monitor sales, expenses, orders, and cash flow from the dashboard.
- Enter or correct transaction details manually when needed.
- Store inventory and transaction records persistently using MongoDB.
- Maintain data consistency through atomic database transactions.

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React, Vite, Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | MongoDB Atlas |
| Voice Recognition | Browser Web Speech API |
| HTTP Client | Axios |
| UI Icons | Lucide React |
| Containerization | Docker and Docker Compose |
| Version Control | Git and GitHub |

## Running the Project

### Prerequisites

- Git
- Docker Desktop
- MongoDB Atlas account and connection string

1. Clone the Repository

```bash
git clone https://github.com/lm-harshit/DukaanVoice.git
```

2. Open the Project Directory

```bash
cd DukaanVoice
```

3. Configure MongoDB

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

DukaanVoice uses MongoDB Atlas for persistent storage of
inventory and transaction records.

The application maintains two primary collections:

- `inventory` — stores product details, stock quantities,
  and low-stock thresholds.
- `transactions` — stores sales, purchases, and expense records.

Sample data from `backend/data/db.json` is used to initialize
the corresponding collections when they are empty.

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

DukaanVoice is a functional hackathon prototype. Transaction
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