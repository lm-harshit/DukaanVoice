DukaanVoice

A voice-first assistant designed to make everyday record-keeping easier for local kirana shopkeepers.

About the project

Small shop owners often manage sales, purchases, expenses, and stock manually. DukaanVoice aims to simplify this process by allowing shopkeepers to record transactions using simple Hindi or Hinglish voice commands.

Features

- Record sales, purchases, and expenses using voice input.
- Understand transaction details such as product, quantity, and amount.
- Add products and update inventory.
- Track low-stock products.
- View transaction history with date and time.
- Monitor sales, expenses, orders, and cash flow from the dashboard.
- Enter or correct transaction details manually when needed.

Technology used

Frontend: React, Vite, Tailwind CSS, Axios, Lucide React

Backend: Node.js and Express.js

Voice recognition: Browser Web Speech API

Data storage: JSON file-based storage

Containerization: Docker and Docker Compose

Running the project

Prerequisite: Docker Desktop must be installed and running.

1. Clone the repository:

   git clone https://github.com/lm-harshit/DukaanVoice.git

2. Open the project directory:

   cd DukaanVoice

3. Build and start the application:

   docker compose up --build

4. Open the application in your browser:

   Frontend: http://localhost:3000

   Backend: http://localhost:5000

To stop the application:

   docker compose down

Voice input

DukaanVoice uses the browser's Web Speech API for speech recognition, configured for Hindi (hi-IN).

Google Chrome is recommended. Allow microphone access when prompted and speak clearly in Hindi or Hinglish.

If voice recognition is unavailable, transaction details can also be entered manually.

Current implementation

This is a working hackathon prototype. Transaction details are currently interpreted using rule-based parsing, rather than a trained AI model. The application stores inventory and transaction data in backend/data/db.json.

The focus of this project is to explore how voice-based interaction can make basic digital bookkeeping more accessible to small shop owners.
