# Legiscope

**Legiscope** is a multilingual AI-assisted legal research application. It combines a React + TypeScript frontend with a FastAPI backend, retrieval-augmented generation (RAG), semantic search, and an optional Neo4j knowledge graph.

> **Important:** Legiscope is an informational research aid, not a substitute for advice from a qualified lawyer. AI-generated answers may be incomplete or incorrect; verify legal claims against authoritative sources.

## Features

- Ask legal questions through the web interface.
- Work with uploaded legal documents and extracted text.
- Retrieve relevant content using sentence-transformer embeddings and ChromaDB.
- Generate responses using the Google Gemini API.
- Optional Neo4j integration for legal-knowledge relationships.
- Multilingual interface and language-oriented input support.

Feature availability depends on backend configuration and supplied data.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, TypeScript, Vite |
| Backend | Python, FastAPI, Uvicorn |
| LLM | Google Gemini (google-genai) |
| Embeddings / vector store | Sentence Transformers, ChromaDB |
| Knowledge graph | Neo4j (optional) |
| Document and web extraction | PyPDF2, python-docx, BeautifulSoup, Requests |

## Repository layout

```text
Legiscope/
├── main_api.py          # FastAPI application and API endpoints
├── requirements.txt     # Python dependencies
├── Dockerfile           # Backend container configuration
├── LexAI.jsx            # Main React application interface
├── App.tsx
├── main.tsx
├── App.css
├── index.css
├── index.html
├── package.json         # Frontend scripts and dependencies
├── package-lock.json
├── netlify.toml         # Netlify frontend build configuration
├── .env.example         # Environment variable template
└── README.md
```

## Prerequisites

- Python 3.11 or newer recommended (the Docker image uses Python 3.11).
- Node.js 20 or newer and npm.
- A Google AI Studio API key for Gemini-powered responses.
- A Neo4j database only if you want knowledge-graph functionality.

## 1. Configure environment variables

Copy the template:

```bash
cp .env.example .env
```

Edit .env and add your own credentials:

```dotenv
GOOGLE_API_KEY=your_google_gemini_api_key
NEO4J_URI=bolt://localhost:7687
NEO4J_USERNAME=neo4j
NEO4J_PASSWORD=your_neo4j_password
ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
VITE_API_BASE_URL=http://127.0.0.1:7860
MAX_UPLOAD_SIZE_MB=10
MAX_WEBPAGE_SIZE_MB=2
```

Do not commit .env, API keys, database passwords, or other secrets. For hosted deployments, configure these values using the platform's secret/environment-variable settings.

Neo4j is optional for deployments that do not use graph features. Do not use example credentials in a real deployment.

## 2. Run the backend

From the repository root:

```bash
python -m venv .venv
source .venv/bin/activate        # macOS / Linux
# .venv\\Scripts\\activate     # Windows PowerShell
python -m pip install --upgrade pip
pip install -r requirements.txt
uvicorn main_api:app --host 127.0.0.1 --port 7860 --reload
```

API documentation:
- Swagger UI: http://127.0.0.1:7860/docs
- OpenAPI schema: http://127.0.0.1:7860/openapi.json

The first startup may take longer because the sentence-transformer model may need to be downloaded. ChromaDB persists local data in legal_cases_chroma_db/.

## 3. Run the frontend

Open a second terminal in the repository root:

```bash
npm ci
npm run dev
```

Vite prints the local development URL (typically http://localhost:5173).

**Frontend/backend connection:** set `VITE_API_BASE_URL` to the deployed backend URL in the frontend hosting environment. For local development, the frontend defaults to `http://127.0.0.1:7860`. Set `ALLOWED_ORIGINS` on the backend to a comma-separated list of exact frontend origins (for example, your Netlify domain). Do not put private API keys in frontend code; browser-delivered variables are public.

## 4. Build and check the frontend

```bash
npm run lint
npm run build
npm run preview
```

## 5. Run the backend with Docker

```bash
docker build -t legiscope-backend .
docker run --rm -p 7860:7860 --env-file .env legiscope-backend
```

Make sure the deployment platform has enough memory and persistent storage for the embedding model and ChromaDB data. Configure persistent storage if indexed documents must survive container restarts.

## Deployment notes

- **Frontend:** netlify.toml contains the Netlify build configuration. Set the frontend's backend URL to the deployed API endpoint.
- **Backend:** the included Dockerfile can be used with a Docker-capable hosting provider. Set required secrets in the provider dashboard.
- **CORS:** set `ALLOWED_ORIGINS` to the exact frontend origins before deploying publicly; the default permits local Vite development only.
- **Persistence:** configure durable storage for ChromaDB if indexed documents must survive restarts.
- **Security:** uploaded files are limited by `MAX_UPLOAD_SIZE_MB` (10 MB by default). External webpage downloads are limited by `MAX_WEBPAGE_SIZE_MB` (2 MB by default); only HTTP(S) URLs resolving to public IP addresses are accepted, and redirects are rejected. Add authentication and rate limiting before exposing costly endpoints publicly. Deploy behind network-level egress controls as an additional SSRF safeguard.

## Contributing

1. Create a feature branch.
2. Keep changes focused and include tests or manual verification steps.
3. Run frontend lint/build checks and test affected backend endpoints.
4. Open a pull request describing the change and its verification.

## License

See LICENSE.
