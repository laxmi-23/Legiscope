from fastapi import FastAPI, UploadFile, File, HTTPException, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional, Dict, Tuple
import os
import json
import chromadb
from sentence_transformers import SentenceTransformer

# ── New SDK: google.genai (replaces deprecated google.generativeai) ────────────
from google import genai
from google.genai import types

from PyPDF2 import PdfReader
from langchain_text_splitters import RecursiveCharacterTextSplitter
import uuid
from neo4j import GraphDatabase
from dotenv import load_dotenv
import docx
import requests
from bs4 import BeautifulSoup
import tempfile
import re
import logging
import ipaddress
import socket
from urllib.parse import urlsplit

# ─────────────────────────────────────────────────────────────────────────────
# Logging
# ─────────────────────────────────────────────────────────────────────────────
logger = logging.getLogger(__name__)

# ─────────────────────────────────────────────────────────────────────────────
# Environment
# ─────────────────────────────────────────────────────────────────────────────
load_dotenv()

GOOGLE_API_KEY = os.getenv('GOOGLE_API_KEY', '').strip()
if not GOOGLE_API_KEY:
    raise RuntimeError(
        "GOOGLE_API_KEY environment variable is not set. "
        "Please copy .env.example to .env and fill in your key."
    )

os.environ['GOOGLE_API_KEY']       = GOOGLE_API_KEY
os.environ['GOOGLE_CLOUD_PROJECT'] = ''   # prevent ADC lookup

# ─────────────────────────────────────────────────────────────────────────────
# External URL safety
# ─────────────────────────────────────────────────────────────────────────────
try:
    MAX_WEBPAGE_SIZE_MB = int(os.getenv("MAX_WEBPAGE_SIZE_MB", "2"))
except ValueError as exc:
    raise RuntimeError("MAX_WEBPAGE_SIZE_MB must be a positive integer.") from exc

if MAX_WEBPAGE_SIZE_MB < 1:
    raise RuntimeError("MAX_WEBPAGE_SIZE_MB must be a positive integer.")

MAX_WEBPAGE_BYTES = MAX_WEBPAGE_SIZE_MB * 1024 * 1024


def validate_public_http_url(url: str) -> str:
    """Allow only public HTTP(S) URLs; reject local/private network targets."""
    try:
        parsed = urlsplit(url.strip())
        if parsed.scheme.lower() not in {"http", "https"}:
            raise ValueError("Only HTTP and HTTPS URLs are supported.")
        if not parsed.hostname or parsed.username or parsed.password:
            raise ValueError("The URL must contain a valid public hostname.")
        if parsed.port not in (None, 80, 443):
            raise ValueError("Only standard HTTP and HTTPS ports are allowed.")

        hostname = parsed.hostname.rstrip(".").lower()
        if hostname in {"localhost", "localhost.localdomain"} or hostname.endswith(".localhost"):
            raise ValueError("Local network URLs are not allowed.")

        try:
            addresses = [ipaddress.ip_address(hostname)]
        except ValueError:
            addresses = [
                ipaddress.ip_address(item[4][0].split("%")[0])
                for item in socket.getaddrinfo(hostname, parsed.port or (443 if parsed.scheme == "https" else 80))
            ]

        if not addresses or any(not address.is_global for address in addresses):
            raise ValueError("URLs resolving to private or non-public IP addresses are not allowed.")
        return parsed.geturl()
    except HTTPException:
        raise
    except (ValueError, OSError, socket.gaierror) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid or unsafe URL: {exc}") from exc


def fetch_public_webpage(url: str) -> str:
    """Fetch a bounded public webpage without following unvalidated redirects."""
    safe_url = validate_public_http_url(url)
    try:
        with requests.get(
            safe_url,
            timeout=(5, 15),
            allow_redirects=False,
            stream=True,
            headers={"User-Agent": "Legiscope/1.0 (public webpage text extraction)"},
        ) as response:
            if 300 <= response.status_code < 400:
                raise HTTPException(status_code=400, detail="Redirects are not followed for security reasons.")
            response.raise_for_status()
            content_type = response.headers.get("Content-Type", "").lower()
            if content_type and not any(
                kind in content_type
                for kind in ("text/html", "application/xhtml+xml", "text/plain")
            ):
                raise HTTPException(status_code=415, detail="The URL must return an HTML or plain-text page.")

            declared_size = response.headers.get("Content-Length")
            if declared_size:
                try:
                    if int(declared_size) > MAX_WEBPAGE_BYTES:
                        raise HTTPException(status_code=413, detail="The webpage exceeds the configured download limit.")
                except ValueError:
                    pass

            chunks = []
            total = 0
            for chunk in response.iter_content(chunk_size=64 * 1024):
                if not chunk:
                    continue
                total += len(chunk)
                if total > MAX_WEBPAGE_BYTES:
                    raise HTTPException(status_code=413, detail="The webpage exceeds the configured download limit.")
                chunks.append(chunk)

            encoding = response.encoding or "utf-8"
            return b"".join(chunks).decode(encoding, errors="replace")
    except HTTPException:
        raise
    except requests.RequestException as exc:
        logger.exception("Public webpage request failed")
        raise HTTPException(status_code=400, detail="Could not retrieve the webpage. Check the URL and try again.") from exc


# ─────────────────────────────────────────────────────────────────────────────
# Gemini client  (google.genai — new SDK)
# ─────────────────────────────────────────────────────────────────────────────
GEMINI_MODEL = 'gemini-2.5-flash'

_gemini_client: Optional[genai.Client] = None

def get_client() -> genai.Client:
    global _gemini_client
    if _gemini_client is None:
        _gemini_client = genai.Client(api_key=GOOGLE_API_KEY)
    return _gemini_client

def gemini_generate(prompt: str, max_tokens: int = 8192) -> str:
    """Single entry-point for all Gemini calls."""
    response = get_client().models.generate_content(
        model=GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            temperature=0.2,
            max_output_tokens=max_tokens,
        ),
    )
    return response.text.strip()

# ─────────────────────────────────────────────────────────────────────────────
# Other singletons
# ─────────────────────────────────────────────────────────────────────────────
embedding_model = SentenceTransformer('sentence-transformers/all-MiniLM-L6-v2')
chroma_client   = chromadb.PersistentClient(path="./legal_cases_chroma_db")
collection      = chroma_client.get_or_create_collection(name="legal_cases")

neo4j_uri      = os.getenv('NEO4J_URI', 'bolt://localhost:7687')
neo4j_user     = os.getenv('NEO4J_USERNAME', os.getenv('NEO4J_USER', 'neo4j'))
neo4j_password = os.getenv('NEO4J_PASSWORD', 'password')
try:
    driver = GraphDatabase.driver(
        neo4j_uri,
        auth=(neo4j_user, neo4j_password),
        max_connection_lifetime=3600,
        max_connection_pool_size=10,
        connection_timeout=15,
    )
    driver.verify_connectivity()
    logger.info("Neo4j connection established")
except Exception:
    logger.exception("Neo4j connection failed; knowledge-graph features are unavailable")
    driver = None

text_splitter = RecursiveCharacterTextSplitter(chunk_size=1500, chunk_overlap=200)

# Reject oversized uploads before reading the complete file into memory.
try:
    MAX_UPLOAD_SIZE_MB = int(os.getenv("MAX_UPLOAD_SIZE_MB", "10"))
except ValueError as exc:
    raise RuntimeError("MAX_UPLOAD_SIZE_MB must be a positive integer.") from exc

if MAX_UPLOAD_SIZE_MB < 1:
    raise RuntimeError("MAX_UPLOAD_SIZE_MB must be a positive integer.")

MAX_UPLOAD_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024


async def read_upload_limited(upload: UploadFile) -> bytes:
    """Read an uploaded file while enforcing the configured size limit."""
    content = await upload.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds the {MAX_UPLOAD_SIZE_MB} MB upload limit.",
        )
    return content

# ─────────────────────────────────────────────────────────────────────────────
# FastAPI
# ─────────────────────────────────────────────────────────────────────────────
app = FastAPI(
    title="AI Legal Assistant API",
    description="Multilingual Legal Case Assistant with RAG + Knowledge Graph",
    version="2.1.0",
)
# Configure comma-separated frontend origins for local development and deployment.
# Avoid wildcard origins when credentials are enabled.
_allowed_origins = [
    origin.strip()
    for origin in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─────────────────────────────────────────────────────────────────────────────
# Language constants
# ─────────────────────────────────────────────────────────────────────────────
SUPPORTED_LANGUAGES: Dict[str, str] = {
    'hi': 'Hindi',     'bn': 'Bengali',  'te': 'Telugu',   'mr': 'Marathi',
    'ta': 'Tamil',     'ur': 'Urdu',     'gu': 'Gujarati', 'kn': 'Kannada',
    'ml': 'Malayalam', 'or': 'Odia',     'pa': 'Punjabi',  'as': 'Assamese',
    'mai': 'Maithili', 'sa': 'Sanskrit', 'ne': 'Nepali',   'kok': 'Konkani',
    'sd': 'Sindhi',    'doi': 'Dogri',   'mni': 'Manipuri (Meitei)',
    'brx': 'Bodo',     'sat': 'Santhali','ks': 'Kashmiri', 'en': 'English',
}
SCRIPT_RANGES: Dict[str, tuple] = {
    'Devanagari': (0x0900, 0x097F), 'Bengali':   (0x0980, 0x09FF),
    'Tamil':      (0x0B80, 0x0BFF), 'Telugu':    (0x0C00, 0x0C7F),
    'Kannada':    (0x0C80, 0x0CFF), 'Malayalam': (0x0D00, 0x0D7F),
    'Gujarati':   (0x0A80, 0x0AFF), 'Odia':      (0x0B00, 0x0B7F),
    'Gurmukhi':   (0x0A00, 0x0A7F), 'Arabic':    (0x0600, 0x06FF),
}
SCRIPT_TO_LANG: Dict[str, str] = {
    'Devanagari': 'hi', 'Bengali': 'bn', 'Tamil': 'ta',   'Telugu': 'te',
    'Kannada':    'kn', 'Malayalam': 'ml','Gujarati': 'gu','Odia': 'or',
    'Gurmukhi':   'pa', 'Arabic': 'ur',  'Latin': 'en',
}

# ─────────────────────────────────────────────────────────────────────────────
# Pydantic models
# ─────────────────────────────────────────────────────────────────────────────
class QueryRequest(BaseModel):
    query: str
    top_k: Optional[int] = 10
    language: Optional[str] = None

class QueryResponse(BaseModel):
    response: str
    detected_language: str
    language_name: str
    script: str
    translated_query: Optional[str] = None

class IngestWebRequest(BaseModel):
    url: str
    is_law: bool = False

class LanguageDetectionResponse(BaseModel):
    detected_language: str
    language_name: str
    script: str
    confidence: str

class DatabaseStatsResponse(BaseModel):
    total_documents: int
    total_cases: int
    total_laws: int

class HealthResponse(BaseModel):
    status: str
    message: str

# ─────────────────────────────────────────────────────────────────────────────
# ChromaDB safe count
# ─────────────────────────────────────────────────────────────────────────────
def safe_count() -> int:
    """Safely get ChromaDB document count — handles version quirks."""
    try:
        result = collection.count()
        return int(result) if result is not None else 0
    except Exception:
        try:
            all_ids = collection.get(include=[])
            return len(all_ids.get("ids", []))
        except Exception:
            return 0

# ─────────────────────────────────────────────────────────────────────────────
# Language helpers
# ─────────────────────────────────────────────────────────────────────────────
def detect_script(text: str) -> str:
    if not text.strip():
        return 'Unknown'
    counts: Dict[str, int] = {s: 0 for s in SCRIPT_RANGES}
    counts['Latin'] = 0
    for char in text:
        cp = ord(char)
        if 0x0041 <= cp <= 0x005A or 0x0061 <= cp <= 0x007A:
            counts['Latin'] += 1
            continue
        for script, (lo, hi) in SCRIPT_RANGES.items():
            if lo <= cp <= hi:
                counts[script] += 1
                break
    best = max(counts, key=counts.get)
    return best if counts[best] > 0 else 'Unknown'


def detect_language(text: str) -> Tuple[str, str]:
    script = detect_script(text)
    prompt = (
        "Identify the language of this text. "
        "Return ONLY the ISO 639 language code (e.g. 'hi', 'en', 'ta'). "
        f"Supported: {', '.join(SUPPORTED_LANGUAGES.values())}. "
        "If unsure, return 'unknown'.\n\n"
        f"Text: {text[:500]}"
    )
    try:
        lang_code = gemini_generate(prompt).lower().strip()
        if lang_code in SUPPORTED_LANGUAGES:
            return lang_code, SUPPORTED_LANGUAGES[lang_code]
    except Exception:
        pass
    fallback = SCRIPT_TO_LANG.get(script, 'en')
    return fallback, SUPPORTED_LANGUAGES[fallback]


def translate_text(text: str, source_lang: str, target_lang: str) -> str:
    if source_lang == target_lang or not text.strip():
        return text
    prompt = (
        f"Translate the text below from {SUPPORTED_LANGUAGES.get(source_lang,'Unknown')} "
        f"to {SUPPORTED_LANGUAGES.get(target_lang,'Unknown')}.\n"
        "Rules: preserve legal terms, IPC sections, case names, proper nouns unchanged.\n"
        "Return ONLY the translated text.\n\n"
        f"Text:\n{text}"
    )
    try:
        return gemini_generate(prompt)
    except Exception:
        return text


def multilingual_text_processing(text: str, target_lang: str = 'en') -> Dict:
    detected_lang, lang_name = detect_language(text)
    script          = detect_script(text)
    translated_text = translate_text(text, detected_lang, target_lang)
    return {
        'original_text':     text,
        'detected_language': detected_lang,
        'language_name':     lang_name,
        'script':            script,
        'translated_text':   translated_text,
    }

# ─────────────────────────────────────────────────────────────────────────────
# Text extraction
# ─────────────────────────────────────────────────────────────────────────────
def clean_text(text: str) -> str:
    """Remove excessive whitespace and non-printable characters."""
    # Remove non-printable characters except newlines/tabs
    text = re.sub(r'[^\x09\x0A\x0D\x20-\x7E\u0080-\uFFFF]', ' ', text)
    # Collapse whitespace but preserve paragraph breaks
    text = re.sub(r'[ \t]+', ' ', text)
    text = re.sub(r'\n{3,}', '\n\n', text)
    return text.strip()


def extract_text_from_file(file_path: str, file_type: str = None) -> str:
    """Extract clean plain text from PDF / DOCX / TXT / MD / web files."""
    ext = f".{file_type}" if file_type else os.path.splitext(file_path)[1].lower()
    text = ""
    try:
        if ext == '.pdf':
            reader = PdfReader(file_path)
            pages = []
            for page in reader.pages:
                page_text = page.extract_text()
                if page_text:
                    pages.append(page_text)
            text = '\n\n'.join(pages)
        elif ext == '.docx':
            doc = docx.Document(file_path)
            text = '\n'.join(p.text for p in doc.paragraphs if p.text.strip())
        elif ext in ('.txt', '.md'):
            with open(file_path, 'r', encoding='utf-8', errors='ignore') as f:
                text = f.read()
        elif ext == '.web':
            with open(file_path, 'r', encoding='utf-8') as f:
                url = f.read().strip()
            page_html = fetch_public_webpage(url)
            soup = BeautifulSoup(page_html, 'html.parser')
            # Remove script/style tags
            for tag in soup(['script', 'style', 'nav', 'footer', 'header']):
                tag.decompose()
            text = soup.get_text(separator='\n')
    except HTTPException:
        raise
    except Exception:
        logger.exception("Text extraction failed")
        raise HTTPException(status_code=500, detail="Unable to extract text from the supplied document.")

    cleaned = clean_text(text)

    # Sanity check — if result is too short it's probably garbage
    if len(cleaned) < 50:
        raise HTTPException(
            status_code=400,
            detail="Could not extract meaningful text from the file. "
                   "Please ensure it is not scanned/image-only or password-protected."
        )
    return cleaned

# ─────────────────────────────────────────────────────────────────────────────
# Intent detection
# ─────────────────────────────────────────────────────────────────────────────
SUMMARIZE_KEYWORDS = {
    'summarize', 'summary', 'summarise', 'summarization',
    'summarize this', 'summarise this', 'what is this about',
    'what does this say', 'explain this', 'brief', 'overview',
    'tldr', 'tl;dr', 'describe this', 'what happened',
}

def is_summarize_intent(query: str) -> bool:
    """Return True if the query is asking to summarize the attached document."""
    q = query.lower().strip()
    return any(kw in q for kw in SUMMARIZE_KEYWORDS)

# ─────────────────────────────────────────────────────────────────────────────
# Neo4j helpers
# ─────────────────────────────────────────────────────────────────────────────
def extract_entities_relations(text: str, source_name: str,
                                is_law: bool = False, original_lang: str = 'en'):
    node_type = "Law" if is_law else "Case"
    prompt = (
        f"Extract legal entities and relations from this {SUPPORTED_LANGUAGES.get(original_lang,'English')} text.\n"
        "Entities: Case names, IPC sections, Crimes, Judges, Courts, Outcomes.\n"
        "Relations: INVOLVES, CITES, RULES_ON.\n"
        "Output STRICT JSON only — no markdown:\n"
        '{"entities": {"<name>": "<type>"}, "relations": [["src", "rel", "tgt"]]}\n\n'
        f"Text: {text[:4000]}"
    )
    try:
        raw  = gemini_generate(prompt)
        raw  = re.sub(r'^```[a-z]*\s*|\s*```$', '', raw, flags=re.MULTILINE).strip()
        data = json.loads(raw)
        entities  = data.get("entities", {})
        relations = data.get("relations", [])
    except Exception:
        entities, relations = {}, []
    entities[source_name] = node_type
    return entities, relations


def ingest_to_neo4j(entities: dict, relations: list, source_name: str, ref: str):
    if driver is None:
        return
    with driver.session() as session:
        for name, etype in entities.items():
            safe_type = re.sub(r'[^A-Za-z0-9_]', '_', str(etype))
            session.run(
                f"MERGE (e:{safe_type} {{name: $name, source: $source}})",
                name=name, source=ref,
            )
        for src, rel, tgt in relations:
            safe_rel = re.sub(r'[^A-Za-z0-9_]', '_', str(rel)).upper()
            try:
                session.run(
                    "MATCH (s {name: $src}) MATCH (t {name: $tgt}) "
                    f"MERGE (s)-[:{safe_rel}]->(t)",
                    src=src, tgt=tgt,
                )
            except Exception:
                pass


def query_kg(query: str) -> str:
    if driver is None:
        return "Knowledge graph unavailable."
    parts = []
    with driver.session() as session:
        for row in session.run(
            """
            MATCH (c:Case)-[r:INVOLVES|CITES|RULES_ON]->(e)
            WHERE toLower(c.name) CONTAINS toLower($term)
               OR toLower(e.name) CONTAINS toLower($term)
            RETURN c.name AS case, type(r) AS rel, e.name AS entity LIMIT 10
            """,
            term=query.lower(),
        ):
            parts.append(f"Case {row['case']} {row['rel']} {row['entity']}")
        for row in session.run(
            """
            MATCH (l:Law)-[r]->(e)
            WHERE toLower(l.name) CONTAINS toLower($term)
            RETURN l.name AS law, type(r) AS rel, e.name AS entity LIMIT 5
            """,
            term=query.lower(),
        ):
            parts.append(f"Law {row['law']} {row['rel']} {row['entity']}")
    return "\n".join(parts) if parts else "No KG matches."

# ─────────────────────────────────────────────────────────────────────────────
# Prompt templates
# ─────────────────────────────────────────────────────────────────────────────
SUMMARIZE_PROMPT = """\
You are an expert Indian legal assistant. The user has uploaded a legal document and asked: "{query}"

Carefully read the full document text below and provide:
1. **Case Title & Citation** (if present)
2. **Court & Date** (if present)
3. **Parties Involved** (petitioner / respondent)
4. **Facts of the Case** — what happened
5. **Legal Issues** — what questions the court had to decide
6. **Applicable Laws & IPC Sections** — all sections mentioned or relevant
7. **Court's Decision / Judgment** — what was decided and why
8. **Key Legal Principles** established or applied
9. **Practical Takeaway** — what someone in a similar situation should know

NOTE: This is not legal advice. The user should consult a qualified lawyer.

=== DOCUMENT TEXT ===
{document_text}
"""

LEGAL_PROMPT_TEMPLATE = """\
You are an expert Indian legal assistant (cases 1950–2024, IPC laws).
The user asked in {lang_name}.

Based on the context below, provide:
- Summary of the query and similarities to historical cases/laws
- Key insights from referenced cases/laws
- Applicable IPC sections with plain-language explanations
- Possible proofs (medical, forensic, witness, digital, etc.)
- Defense strategies
- A short actionable conclusion

If unrelated to law, politely say so.
This is NOT legal advice — user must consult a qualified lawyer.

=== Context (retrieved cases/laws) ===
{context}

=== User Query (original language) ===
{original_query}

=== User Query (English) ===
{english_query}
"""

# ─────────────────────────────────────────────────────────────────────────────
# Core ingest helper (returns extracted text for immediate use)
# ─────────────────────────────────────────────────────────────────────────────
def ingest_file_to_chroma(
    raw_bytes: bytes,
    filename: str,
    is_law: bool = False,
    suffix: str = '.pdf'
) -> Tuple[str, str, List[str]]:
    """
    Write bytes to temp file, extract text, chunk + embed into ChromaDB.
    Returns (extracted_text, detected_language, list_of_chunk_ids)
    Raises HTTPException on failure.
    """
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
    try:
        tmp.write(raw_bytes)
        tmp.close()

        text = extract_text_from_file(tmp.name)   # raises if garbage
        processed       = multilingual_text_processing(text, target_lang='en')
        detected_lang   = processed['detected_language']
        translated_text = processed['translated_text']

        # Neo4j entity extraction
        source_name = os.path.splitext(filename)[0]
        entities, relations = extract_entities_relations(
            translated_text, source_name, is_law, original_lang=detected_lang)
        ingest_to_neo4j(entities, relations, source_name, filename)

        # Chunk + embed
        chunks = text_splitter.split_text(translated_text)
        chunk_ids = []
        if chunks:
            meta = {
                "source":        filename,
                "type":          "law" if is_law else "case",
                "language":      detected_lang,
                "original_text": text[:500],
            }
            embs = embedding_model.encode(chunks)
            chunk_ids = [str(uuid.uuid4()) for _ in chunks]
            collection.add(
                documents=chunks,
                embeddings=embs.tolist(),
                metadatas=[meta] * len(chunks),
                ids=chunk_ids,
            )

        return text, detected_lang, chunk_ids

    finally:
        try:
            os.unlink(tmp.name)
        except Exception:
            pass

# ─────────────────────────────────────────────────────────────────────────────
# API Endpoints
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/", response_model=HealthResponse)
async def root():
    return {"status": "healthy", "message": "AI Legal Assistant API is running"}


@app.get("/health", response_model=HealthResponse)
async def health_check():
    try:
        count        = safe_count()
        neo4j_status = "unavailable"
        if driver is not None:
            with driver.session() as session:
                session.run("RETURN 1")
            neo4j_status = "connected"
        return {
            "status":  "healthy",
            "message": f"Documents: {count} | Neo4j: {neo4j_status} | Model: {GEMINI_MODEL}",
        }
    except Exception:
        logger.exception("Health check failed")
        raise HTTPException(status_code=503, detail="One or more backend services are unavailable.")


@app.get("/languages")
async def get_supported_languages():
    return {"languages": SUPPORTED_LANGUAGES, "total": len(SUPPORTED_LANGUAGES)}


@app.post("/detect-language", response_model=LanguageDetectionResponse)
async def detect_text_language(text: str = Form(...)):
    try:
        detected_lang, lang_name = detect_language(text)
        script = detect_script(text)
        return {
            "detected_language": detected_lang,
            "language_name":     lang_name,
            "script":            script,
            "confidence":        "high" if script != 'Unknown' else "low",
        }
    except Exception:
        logger.exception("Language detection failed")
        raise HTTPException(status_code=500, detail="Language detection could not be completed.")


@app.get("/stats", response_model=DatabaseStatsResponse)
async def get_database_stats():
    try:
        total_docs = safe_count()
        metadatas  = collection.get(include=["metadatas"]).get('metadatas', [])
        cases      = sum(1 for m in metadatas if m.get('type') == 'case')
        laws       = sum(1 for m in metadatas if m.get('type') == 'law')
        return {"total_documents": total_docs, "total_cases": cases, "total_laws": laws}
    except Exception:
        logger.exception("Database statistics request failed")
        raise HTTPException(status_code=500, detail="Database statistics are temporarily unavailable.")


@app.post("/ingest/file")
async def ingest_file(file: UploadFile = File(...), is_law: bool = Form(False)):
    """Ingest a PDF, DOCX, TXT, or MD file into the knowledge base."""
    allowed  = {'.pdf', '.docx', '.txt', '.md'}
    file_ext = os.path.splitext(file.filename)[1].lower()
    if file_ext not in allowed:
        raise HTTPException(status_code=400,
                            detail=f"Unsupported file type. Allowed: {', '.join(allowed)}")
    try:
        raw_bytes = await read_upload_limited(file)
        text, detected_lang, chunk_ids = ingest_file_to_chroma(
            raw_bytes, file.filename, is_law=is_law, suffix=file_ext)
        return {
            "message":           f"Successfully ingested {file.filename}",
            "source_name":       os.path.splitext(file.filename)[0],
            "detected_language": SUPPORTED_LANGUAGES.get(detected_lang, detected_lang),
            "chunks_created":    len(chunk_ids),
            "total_documents":   safe_count(),
        }
    except HTTPException:
        raise
    except Exception:
        logger.exception("File ingestion failed")
        raise HTTPException(status_code=500, detail="The file could not be added to the legal knowledge base.")


@app.post("/ingest/web")
async def ingest_web_content(request: IngestWebRequest):
    """Ingest content from a public web URL."""
    url         = validate_public_http_url(request.url)
    source_name = urlsplit(url).path.rstrip('/').split('/')[-1] or 'web_content'

    tmp = tempfile.NamedTemporaryFile(delete=False, suffix='.web', mode='w', encoding='utf-8')
    try:
        tmp.write(url)
        tmp.close()

        text = extract_text_from_file(tmp.name, file_type='web')
        processed       = multilingual_text_processing(text, target_lang='en')
        detected_lang   = processed['detected_language']
        translated_text = processed['translated_text']

        entities, relations = extract_entities_relations(
            translated_text, source_name, request.is_law, original_lang=detected_lang)
        ingest_to_neo4j(entities, relations, source_name, url)

        chunks = text_splitter.split_text(translated_text)
        if chunks:
            meta = {
                "source":        url,
                "type":          "law" if request.is_law else "case",
                "language":      detected_lang,
                "original_text": text[:500],
            }
            embs = embedding_model.encode(chunks)
            collection.add(
                documents=chunks,
                embeddings=embs.tolist(),
                metadatas=[meta] * len(chunks),
                ids=[str(uuid.uuid4()) for _ in chunks],
            )

        return {
            "message":           f"Successfully ingested {url}",
            "source_name":       source_name,
            "detected_language": SUPPORTED_LANGUAGES.get(detected_lang, detected_lang),
            "chunks_created":    len(chunks),
            "total_documents":   safe_count(),
        }
    except HTTPException:
        raise
    except Exception:
        logger.exception("Webpage ingestion failed")
        raise HTTPException(status_code=500, detail="The webpage could not be added to the legal knowledge base.")
    finally:
        try:
            os.unlink(tmp.name)
        except Exception:
            pass


@app.post("/query", response_model=QueryResponse)
async def query_legal_assistant(request: QueryRequest):
    """Query the legal assistant (RAG + KG, no file attachment)."""
    try:
        user_query = request.query.strip()
        if not user_query:
            raise HTTPException(status_code=400, detail="Query cannot be empty")

        processed     = multilingual_text_processing(user_query, target_lang='en')
        query_en      = processed['translated_text']
        original_lang = processed['detected_language']
        lang_name     = processed['language_name']

        count = safe_count()
        if count == 0:
            english_response = gemini_generate(
                "You are a legal assistant for Indian cases 1950-2024.\n"
                f"The user asked: {user_query}\n"
                "The document database is currently empty. "
                "Provide helpful legal analysis using your knowledge. "
                "Include relevant IPC sections. Remind: this is not legal advice."
            )
        else:
            n      = max(1, min(request.top_k or 10, count))
            emb    = embedding_model.encode(query_en)
            res    = collection.query(
                query_embeddings=[emb.tolist()],
                n_results=n,
                include=["documents", "metadatas"],
            )
            rag_ctx  = "\n\n".join(
                f"From {m['source']}: {d}"
                for d, m in zip(res['documents'][0], res['metadatas'][0])
            )
            kg_ctx   = query_kg(query_en)
            context  = f"Similar Cases/Laws:\n{rag_ctx}\n\nRelations:\n{kg_ctx}"
            english_response = gemini_generate(LEGAL_PROMPT_TEMPLATE.format(
                lang_name=lang_name,
                context=context,
                original_query=user_query,
                english_query=query_en,
            ))

        final = (
            translate_text(english_response, 'en', original_lang)
            if original_lang != 'en' else english_response
        )
        return {
            "response":          final,
            "detected_language": original_lang,
            "language_name":     lang_name,
            "script":            processed['script'],
            "translated_query":  query_en if original_lang != 'en' else None,
        }
    except HTTPException:
        raise
    except Exception:
        logger.exception("Legal query failed")
        raise HTTPException(status_code=500, detail="The legal query could not be completed. Please try again.")


@app.post("/search")
async def search_legal(
    query:    str                        = Form(...),
    language: Optional[str]             = Form(None),
    files:    Optional[List[UploadFile]] = File(None),
    urls:     Optional[List[str]]        = Form(None),
    folders:  Optional[List[str]]        = Form(None),
):
    """
    Main frontend endpoint.

    Behaviour:
    - If files are attached AND query is a summarize/explain intent
      → extract file text and summarize it DIRECTLY (no ChromaDB needed)
    - If files are attached AND query is a legal analysis request
      → ingest file into ChromaDB, then do RAG using only those chunks
    - If no files → standard RAG over full knowledge base
    """
    try:
        user_query = query.strip()
        if not user_query:
            raise HTTPException(status_code=400, detail="Query cannot be empty")

        # ── Detect language of the query ───────────────────────────────────
        processed     = multilingual_text_processing(user_query, target_lang='en')
        query_en      = str(processed['translated_text'])
        original_lang = processed['detected_language']
        lang_name     = processed['language_name']

        # ── Collect valid attached files ───────────────────────────────────
        allowed        = {'.pdf', '.docx', '.txt', '.md'}
        valid_files    = []
        if files:
            for f in files:
                if f and f.filename:
                    ext = os.path.splitext(f.filename)[1].lower()
                    if ext in allowed:
                        valid_files.append((f, ext))

        # ══════════════════════════════════════════════════════════════════
        # PATH A — Files attached
        # ══════════════════════════════════════════════════════════════════
        if valid_files:
            # Read all file bytes first (async, before we go sync)
            file_contents = []
            for f, ext in valid_files:
                raw = await read_upload_limited(f)
                file_contents.append((f.filename, ext, raw))

            # ── Summarize intent: answer directly from document text ──────
            if is_summarize_intent(user_query):
                results = []
                for filename, ext, raw_bytes in file_contents:
                    try:
                        # Extract text only — don't bother ingesting to ChromaDB
                        tmp = tempfile.NamedTemporaryFile(delete=False, suffix=ext)
                        tmp.write(raw_bytes)
                        tmp.close()
                        try:
                            doc_text = extract_text_from_file(tmp.name)
                        finally:
                            os.unlink(tmp.name)

                        # Truncate to ~12000 chars to stay within context
                        doc_text_truncated = doc_text[:12000]
                        if len(doc_text) > 12000:
                            doc_text_truncated += "\n\n[... document truncated for length ...]"

                        summary_en = gemini_generate(
                            SUMMARIZE_PROMPT.format(
                                query=user_query,
                                document_text=doc_text_truncated,
                            ),
                            max_tokens=8192,
                        )

                        # Translate back if needed
                        summary_final = (
                            translate_text(summary_en, 'en', original_lang)
                            if original_lang != 'en' else summary_en
                        )
                        results.append({
                            "source":     filename,
                            "title":      f"Summary of {filename}",
                            "snippet":    summary_final,
                            "tags":       [lang_name, "Document Summary"],
                            "similarity": "100%",
                        })
                    except HTTPException as he:
                        results.append({
                            "source":     filename,
                            "title":      f"Error: {filename}",
                            "snippet":    he.detail,
                            "tags":       ["Error"],
                            "similarity": None,
                        })
                    except Exception:
                        logger.exception("Document summarization failed")
                        results.append({
                            "source":     filename,
                            "title":      f"Error: {filename}",
                            "snippet":    "Could not process this document. Please check its format and try again.",
                            "tags":       ["Error"],
                            "similarity": None,
                        })
                return {"results": results}

            # ── Legal analysis intent: ingest files, RAG over ONLY those chunks ──
            else:
                ingested_ids  = []
                ingested_text = []

                for filename, ext, raw_bytes in file_contents:
                    try:
                        doc_text, det_lang, chunk_ids = ingest_file_to_chroma(
                            raw_bytes, filename, is_law=False, suffix=ext)
                        ingested_ids.extend(chunk_ids)
                        ingested_text.append(f"=== {filename} ===\n{doc_text[:3000]}")
                    except HTTPException as he:
                        # Log but continue with other files
                        logger.warning("Attached document was rejected during ingestion: %s", he.detail)
                    except Exception:
                        logger.exception("Attached document ingestion failed")

                if not ingested_ids:
                    # All files failed to ingest — return error
                    raise HTTPException(
                        status_code=400,
                        detail="Could not extract text from the attached file(s). "
                               "Please ensure they are not scanned images or password-protected."
                    )

                # Retrieve ONLY the chunks we just ingested (by their IDs)
                ingested_docs_result = collection.get(
                    ids=ingested_ids,
                    include=["documents", "metadatas"],
                )
                rag_context = "\n\n".join(
                    f"From {m['source']}: {d}"
                    for d, m in zip(
                        ingested_docs_result['documents'],
                        ingested_docs_result['metadatas'],
                    )
                )

                # Also search KG for query context
                kg_context   = query_kg(query_en)
                full_context = f"Attached Document Chunks:\n{rag_context}\n\nKG Relations:\n{kg_context}"

                english_response = gemini_generate(LEGAL_PROMPT_TEMPLATE.format(
                    lang_name=lang_name,
                    context=full_context,
                    original_query=user_query,
                    english_query=query_en,
                ))
                final_response = (
                    translate_text(english_response, 'en', original_lang)
                    if original_lang != 'en' else english_response
                )

                search_results = [{
                    "source":     ", ".join(fn for fn, _, _ in file_contents),
                    "title":      f"Legal Analysis ({lang_name})",
                    "snippet":    final_response,
                    "tags":       [lang_name, "Attached Document Analysis"],
                    "similarity": "100%",
                }]
                return {"results": search_results}

        # ══════════════════════════════════════════════════════════════════
        # PATH B — URLs provided (ingest + RAG)
        # ══════════════════════════════════════════════════════════════════
        if urls:
            for url in urls:
                if not (url and url.strip()):
                    continue
                try:
                    page_html = fetch_public_webpage(url.strip())
                    soup = BeautifulSoup(page_html, 'html.parser')
                    for tag in soup(['script', 'style', 'nav', 'footer']):
                        tag.decompose()
                    text = clean_text(soup.get_text(separator='\n'))
                    if len(text) < 50:
                        continue
                    proc   = multilingual_text_processing(text, target_lang='en')
                    chunks = text_splitter.split_text(proc['translated_text'])
                    if chunks:
                        meta = {
                            "source":        url,
                            "type":          "case",
                            "language":      proc['detected_language'],
                            "original_text": text[:500],
                        }
                        embs = embedding_model.encode(chunks)
                        collection.add(
                            documents=chunks,
                            embeddings=embs.tolist(),
                            metadatas=[meta] * len(chunks),
                            ids=[str(uuid.uuid4()) for _ in chunks],
                        )
                except Exception:
                    logger.exception("URL ingestion failed")

        # ══════════════════════════════════════════════════════════════════
        # PATH C — No attachments: standard RAG over full knowledge base
        # ══════════════════════════════════════════════════════════════════
        count = safe_count()

        if count == 0:
            ai_text = gemini_generate(
                "You are a legal assistant for Indian cases 1950-2024.\n"
                f"User asked: {user_query}\n"
                "The document database is currently empty. "
                "Provide helpful legal analysis using your own knowledge. "
                "Include relevant IPC sections. This is not legal advice."
            )
            if original_lang != 'en':
                ai_text = translate_text(ai_text, 'en', original_lang)
            return {"results": [{
                "source":     "AI Legal Assistant",
                "title":      "Legal Analysis",
                "snippet":    ai_text,
                "tags":       [lang_name, "AI Generated"],
                "similarity": None,
            }]}

        n_results       = max(1, min(10, count))
        query_embedding = embedding_model.encode(query_en)
        results         = collection.query(
            query_embeddings=[query_embedding.tolist()],
            n_results=n_results,
            include=["documents", "metadatas", "distances"],
        )

        rag_context  = "\n\n".join(
            f"From {m['source']}: {d}"
            for d, m in zip(results['documents'][0], results['metadatas'][0])
        )
        kg_context   = query_kg(query_en)
        full_context = f"Similar Cases/Laws:\n{rag_context}\n\nRelations:\n{kg_context}"

        english_response = gemini_generate(LEGAL_PROMPT_TEMPLATE.format(
            lang_name=lang_name,
            context=full_context,
            original_query=user_query,
            english_query=query_en,
        ))
        final_response = (
            translate_text(english_response, 'en', original_lang)
            if original_lang != 'en' else english_response
        )

        search_results = []
        for i, (doc, meta, dist) in enumerate(zip(
            results['documents'][0],
            results['metadatas'][0],
            results['distances'][0],
        )):
            sim = f"{max(0.0, 1 - dist / 2):.0%}"
            if i == 0:
                search_results.append({
                    "source":     "AI Legal Analysis",
                    "title":      f"Response ({lang_name})",
                    "snippet":    final_response,
                    "tags":       [lang_name, meta.get('type', 'case').capitalize()],
                    "similarity": sim,
                })
            else:
                search_results.append({
                    "source":     meta.get('source', 'Unknown'),
                    "title":      f"Related Document #{i}",
                    "snippet":    doc[:300] + ("..." if len(doc) > 300 else ""),
                    "tags":       [meta.get('type', 'case').capitalize(),
                                   meta.get('language', 'en').upper()],
                    "similarity": sim,
                })

        return {"results": search_results}

    except HTTPException:
        raise
    except Exception:
        logger.exception("Search request failed")
        raise HTTPException(status_code=500, detail="The search could not be completed. Please try again.")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)