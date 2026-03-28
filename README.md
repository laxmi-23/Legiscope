# LexAI Backend

FastAPI backend for the LexAI multilingual legal assistant.

## Quick Start

```bash
# Install dependencies
pip install -r requirements.txt

# Set environment variables
cp ../.env.example .env
# Edit .env with your credentials

# Run
uvicorn main_api:app --host 0.0.0.0 --port 7860 --reload
```

## API Docs
Visit `http://localhost:7860/docs` for the interactive Swagger UI.

## Docker

```bash
docker build -t lexai-backend .
docker run -p 7860:7860 --env-file ../.env lexai-backend
```

## Deploy to Hugging Face Spaces

1. Create a new Space with **Docker** SDK
2. Upload the contents of this directory
3. Add secrets: `GOOGLE_API_KEY`, `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD`
