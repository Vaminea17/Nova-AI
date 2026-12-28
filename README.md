# Nova AI (updated features)

React + Vite frontend and Flask backend. Existing login, chat history, file upload, image generation and voice features are retained.

## Backend

```bash
cd backend
python -m venv venv
source venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
# Open backend/.env and add your own GROQ_API_KEY
python app.py
```

## Frontend (second terminal)

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

## Added features

- Web Search: enable the Web Search toggle before sending a question. Uses the `ddgs` Python package to retrieve search snippets and URLs.
- AI Memory: click Memory to save or clear account-specific notes. Memory is private to the signed-in username in SQLite. Do not store passwords or sensitive information.
- Export PDF: click Export PDF, then choose Save as PDF in the browser print dialog.
- Study Mode: toggle it before asking a learning question.
- Live Voice Conversation: use the microphone button; browser speech recognition works best in Chrome/Edge. English speech starts in browser TTS; Khmer uses Edge TTS backend.
- Multiple AI Models: use the Model selector. It loads model IDs available to the Groq key; `GROQ_MODELS` can optionally restrict the list.

## Notes

- Keep `backend/.env`, `backend/.secret_key`, and `backend/users.db` private. Never upload or commit them.
- The new `memories` table is created automatically in the existing SQLite database. Existing user accounts and chats remain in the local `users.db`.
- Groq model availability and rate limits depend on the account. If a selected model is unavailable, choose another listed model.
