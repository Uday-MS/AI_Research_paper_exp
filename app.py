"""
============================================================================
PaperMind AI — Flask Backend (Phase 2: Full AI Integration)
============================================================================

Production backend with:
  - PDF text extraction (PyMuPDF)
  - Google Gemini API integration (summaries, chat, analysis)
  - FAISS vector store for RAG-powered research chat
  - SQLite database (users, papers, chat history)
  - Session-based dummy authentication

Author: PaperMind AI Team
Version: 2.0.0
============================================================================
"""

import os
import re
import json
import sqlite3
import hashlib
import numpy as np
from datetime import datetime
from functools import wraps

from flask import (
    Flask, render_template, request, jsonify, session, g
)

# Load .env file if present
try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass  # python-dotenv is optional

import fitz  # PyMuPDF

import google.generativeai as genai

# Optional: FAISS for vector search
try:
    import faiss
    FAISS_AVAILABLE = True
except ImportError:
    FAISS_AVAILABLE = False
    print("INFO: faiss-cpu not installed. Using keyword-based search fallback.")


# ===========================================================================
# 1. APPLICATION CONFIGURATION
# ===========================================================================

app = Flask(
    __name__,
    template_folder='.',
    static_folder='.',
    static_url_path=''
)

app.config['SECRET_KEY'] = os.environ.get('SECRET_KEY', 'papermind-dev-secret-key')
app.config['MAX_CONTENT_LENGTH'] = 50 * 1024 * 1024  # 50 MB

# Directories
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
UPLOAD_DIR = os.path.join(BASE_DIR, 'uploads')
VECTOR_DIR = os.path.join(BASE_DIR, 'vector_store')
DB_PATH = os.path.join(BASE_DIR, 'database.db')

os.makedirs(UPLOAD_DIR, exist_ok=True)
os.makedirs(VECTOR_DIR, exist_ok=True)

# Gemini configuration
GEMINI_API_KEY = os.environ.get('GEMINI_API_KEY', '')
GEMINI_MODEL = 'gemini-2.0-flash'          # Fast, high-quality model
EMBEDDING_MODEL = 'models/text-embedding-004'  # 768-dim embeddings
MAX_TEXT_FOR_PROMPT = 80000                    # Max chars sent to Gemini

if GEMINI_API_KEY:
    genai.configure(api_key=GEMINI_API_KEY)
    gemini_model = genai.GenerativeModel(GEMINI_MODEL)
    print("✅ Gemini API configured successfully")
else:
    gemini_model = None
    print("⚠️  GEMINI_API_KEY not set. Create a .env file with your key.")
    print("   Get one free at: https://aistudio.google.com/apikey")


# ===========================================================================
# 2. DATABASE (SQLite)
# ===========================================================================

def get_db():
    """Get a database connection for the current request context."""
    if 'db' not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA journal_mode=WAL")
    return g.db


@app.teardown_appcontext
def close_db(exception):
    """Close database connection at end of request."""
    db = g.pop('db', None)
    if db is not None:
        db.close()


def init_db():
    """Create database tables if they don't exist."""
    db = sqlite3.connect(DB_PATH)
    db.executescript('''
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS papers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            paper_name TEXT NOT NULL,
            original_filename TEXT,
            upload_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            text_content TEXT,
            page_count INTEGER DEFAULT 0,
            pdf_title TEXT,
            pdf_author TEXT,
            summary_quick TEXT,
            summary_student TEXT,
            summary_technical TEXT,
            insights TEXT,
            research_gaps TEXT,
            terminology TEXT,
            FOREIGN KEY (user_id) REFERENCES users(id)
        );

        CREATE TABLE IF NOT EXISTS chat_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            paper_id INTEGER NOT NULL,
            question TEXT NOT NULL,
            answer TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (paper_id) REFERENCES papers(id)
        );
    ''')
    db.commit()
    db.close()
    print("✅ SQLite database initialized")


# Initialize on import
init_db()


# ===========================================================================
# 3. PDF PROCESSING (PyMuPDF)
# ===========================================================================

def extract_pdf_text(filepath):
    """
    Extract all text from a PDF file using PyMuPDF.
    Returns the full text content as a string.
    """
    try:
        doc = fitz.open(filepath)
        pages_text = []
        for page in doc:
            pages_text.append(page.get_text("text"))
        doc.close()
        full_text = "\n\n".join(pages_text).strip()
        if not full_text or len(full_text) < 50:
            raise ValueError("PDF contains no extractable text (may be scanned/image-based).")
        return full_text
    except ValueError:
        raise
    except Exception as e:
        raise ValueError(f"Failed to read PDF: {str(e)}")


def extract_pdf_metadata(filepath):
    """Extract metadata (page count, title, author) from a PDF."""
    try:
        doc = fitz.open(filepath)
        meta = {
            'pages': doc.page_count,
            'title': doc.metadata.get('title', '') or '',
            'author': doc.metadata.get('author', '') or '',
        }
        doc.close()
        return meta
    except Exception:
        return {'pages': 0, 'title': '', 'author': ''}


# ===========================================================================
# 4. TEXT CHUNKING
# ===========================================================================

def chunk_text(text, chunk_size=800, overlap=150):
    """
    Split text into overlapping chunks for FAISS vector indexing.
    Uses word-level splitting to avoid breaking mid-word.
    """
    if not text:
        return []

    words = text.split()
    chunks = []
    start = 0

    while start < len(words):
        end = min(start + chunk_size, len(words))
        chunk = ' '.join(words[start:end])
        if chunk.strip():
            chunks.append(chunk.strip())
        if end >= len(words):
            break
        start += chunk_size - overlap

    return chunks


# ===========================================================================
# 5. GEMINI AI FUNCTIONS
# ===========================================================================

def generate_gemini_response(prompt, json_mode=False):
    """
    Call Gemini API with a prompt and return the response text.
    If json_mode=True, instructs Gemini to return valid JSON.
    """
    if not gemini_model:
        raise ValueError(
            "Gemini API key not configured. "
            "Set GEMINI_API_KEY in your .env file."
        )

    try:
        config = {}
        if json_mode:
            config = genai.GenerationConfig(
                response_mime_type="application/json",
                temperature=0.4
            )
        else:
            config = genai.GenerationConfig(temperature=0.5)

        response = gemini_model.generate_content(prompt, generation_config=config)
        return response.text
    except Exception as e:
        raise ValueError(f"Gemini API error: {str(e)}")


def parse_json_response(text):
    """
    Parse JSON from a Gemini response.
    Handles markdown code-block wrapping and other common formats.
    """
    text = text.strip()

    # Strip markdown code fences
    if '```json' in text:
        start = text.index('```json') + 7
        end = text.index('```', start) if '```' in text[start:] else len(text)
        text = text[start:end]
    elif text.startswith('```'):
        text = text[3:]
        if '```' in text:
            text = text[:text.index('```')]

    text = text.strip()

    try:
        return json.loads(text)
    except json.JSONDecodeError:
        # Try to extract a JSON object from the text
        match = re.search(r'\{[\s\S]*\}', text)
        if match:
            try:
                return json.loads(match.group())
            except json.JSONDecodeError:
                pass
        raise ValueError(f"Could not parse JSON from Gemini response.")


def truncate_for_prompt(text):
    """Truncate text to fit within Gemini's practical prompt limits."""
    if len(text) > MAX_TEXT_FOR_PROMPT:
        return text[:MAX_TEXT_FOR_PROMPT] + "\n\n[Text truncated for processing]"
    return text


# ===========================================================================
# 6. FAISS VECTOR STORE (RAG)
# ===========================================================================

def get_embeddings(texts, task_type="retrieval_document"):
    """
    Generate embeddings for a list of texts using Gemini's embedding model.
    Falls back gracefully if the API is unavailable.
    """
    if not GEMINI_API_KEY:
        raise ValueError("Gemini API key not configured for embeddings.")

    all_embeddings = []
    batch_size = 20  # Gemini batch limit

    for i in range(0, len(texts), batch_size):
        batch = texts[i:i + batch_size]
        result = genai.embed_content(
            model=EMBEDDING_MODEL,
            content=batch,
            task_type=task_type
        )
        all_embeddings.extend(result['embedding'])

    return np.array(all_embeddings, dtype='float32')


def store_vectors(paper_id, chunks):
    """
    Create a FAISS index from text chunks and save to disk.
    Always saves chunks JSON as fallback for keyword search.
    """
    if not chunks:
        return False

    # Always store chunks for keyword fallback
    chunks_path = os.path.join(VECTOR_DIR, f'{paper_id}_chunks.json')
    with open(chunks_path, 'w') as f:
        json.dump(chunks, f)

    if not FAISS_AVAILABLE:
        return True  # Keyword fallback only

    try:
        embeddings = get_embeddings(chunks, task_type="retrieval_document")
        dimension = embeddings.shape[1]

        index = faiss.IndexFlatIP(dimension)  # Inner-product (cosine-like)
        # Normalize for cosine similarity
        faiss.normalize_L2(embeddings)
        index.add(embeddings)

        index_path = os.path.join(VECTOR_DIR, f'{paper_id}.index')
        faiss.write_index(index, index_path)
        return True
    except Exception as e:
        print(f"FAISS indexing failed (using keyword fallback): {e}")
        return True  # Chunks JSON already saved


def search_vectors(paper_id, query, top_k=5):
    """
    Search the FAISS index for chunks most relevant to the query.
    Falls back to keyword matching if FAISS is unavailable.
    """
    chunks_path = os.path.join(VECTOR_DIR, f'{paper_id}_chunks.json')
    if not os.path.exists(chunks_path):
        return []

    with open(chunks_path, 'r') as f:
        chunks = json.load(f)

    if not chunks:
        return []

    index_path = os.path.join(VECTOR_DIR, f'{paper_id}.index')

    # Try FAISS search first
    if FAISS_AVAILABLE and os.path.exists(index_path):
        try:
            query_emb = get_embeddings([query], task_type="retrieval_query")
            faiss.normalize_L2(query_emb)
            index = faiss.read_index(index_path)
            k = min(top_k, index.ntotal)
            D, I = index.search(query_emb, k)
            results = [chunks[i] for i in I[0] if 0 <= i < len(chunks)]
            if results:
                return results
        except Exception as e:
            print(f"FAISS search failed, using keyword fallback: {e}")

    # Keyword fallback: score chunks by word overlap with query
    query_words = set(query.lower().split())
    scored = []
    for chunk in chunks:
        chunk_lower = chunk.lower()
        score = sum(1 for w in query_words if w in chunk_lower)
        scored.append((score, chunk))
    scored.sort(reverse=True, key=lambda x: x[0])
    return [c for _, c in scored[:top_k] if _ > 0] or chunks[:top_k]


# ===========================================================================
# 7. ANALYSIS FUNCTIONS (Gemini-powered)
# ===========================================================================

def generate_summaries(text):
    """Generate quick, student, and technical summaries from paper text."""
    prompt = f"""You are an expert academic research paper analyst.
Analyze the following research paper and provide three levels of summary.

Return a JSON object with these exact keys:
{{
  "quick": "A concise 2-3 sentence overview capturing the core contribution",
  "student": "A 4-6 sentence summary in simple, accessible language avoiding jargon",
  "technical": "A detailed 6-10 sentence technical summary covering methodology, architecture, results, and contributions with specific numbers"
}}

RESEARCH PAPER:
{truncate_for_prompt(text)}"""

    raw = generate_gemini_response(prompt, json_mode=True)
    return parse_json_response(raw)


def generate_insights(text):
    """Extract structured key insights from the paper."""
    prompt = f"""You are an expert academic research analyst.
Extract the following structured information from this research paper.

Return a JSON object with these exact keys:
{{
  "problem_statement": "The main problem or research question (2-3 sentences)",
  "methodology": "The approach, architecture, and methods used (2-4 sentences)",
  "dataset": "The datasets or data sources used with sizes and details",
  "results": "Key quantitative results with metrics, scores, and comparisons",
  "conclusion": "Main conclusions and takeaways (2-3 sentences)"
}}

RESEARCH PAPER:
{truncate_for_prompt(text)}"""

    raw = generate_gemini_response(prompt, json_mode=True)
    return parse_json_response(raw)


def generate_research_gaps(text):
    """Identify research gaps, limitations, and future directions."""
    prompt = f"""You are an expert research gap analyst.
Analyze this paper and identify gaps, weaknesses, and opportunities.

Return a JSON object with these exact keys:
{{
  "limitations": "3-5 specific limitations of the study (as a paragraph)",
  "future_scope": "3-5 concrete future research directions (as a paragraph)",
  "improvements": "3-5 specific improvement opportunities for methodology or approach (as a paragraph)"
}}

RESEARCH PAPER:
{truncate_for_prompt(text)}"""

    raw = generate_gemini_response(prompt, json_mode=True)
    return parse_json_response(raw)


def generate_terminology(text):
    """Extract and define key technical terms from the paper."""
    prompt = f"""You are an expert technical terminology explainer.
Extract the 8-12 most important technical terms from this research paper.

Return a JSON array where each element has:
{{
  "term": "Term Name",
  "simple": "A one-sentence simple explanation anyone can understand",
  "advanced": "A detailed technical explanation with context from the paper"
}}

RESEARCH PAPER:
{truncate_for_prompt(text)}"""

    raw = generate_gemini_response(prompt, json_mode=True)
    result = parse_json_response(raw)
    # Ensure it's a list
    if isinstance(result, dict) and 'terminology' in result:
        return result['terminology']
    return result if isinstance(result, list) else []


# ===========================================================================
# 8. ROUTE: Serve Application
# ===========================================================================

@app.route('/')
def index():
    """Serve the main single-page application."""
    return render_template('index.html')


# ===========================================================================
# 9. ROUTE: PDF Upload + Full Analysis
# ===========================================================================

@app.route('/api/upload', methods=['POST'])
def upload_paper():
    """
    Upload a PDF, extract text, generate all analyses, store in DB + FAISS.
    Returns comprehensive analysis results to populate the entire dashboard.
    """
    # --- Validate file ---
    if 'file' not in request.files:
        return jsonify({'status': 'error', 'message': 'No file provided'}), 400

    file = request.files['file']
    if file.filename == '':
        return jsonify({'status': 'error', 'message': 'No file selected'}), 400

    ext = file.filename.rsplit('.', 1)[-1].lower() if '.' in file.filename else ''
    if ext not in ('pdf',):
        return jsonify({'status': 'error', 'message': f'Only PDF files are supported. Got: .{ext}'}), 400

    # --- Save file ---
    safe_name = f"{int(datetime.now().timestamp())}_{file.filename}"
    filepath = os.path.join(UPLOAD_DIR, safe_name)
    file.save(filepath)

    # --- Extract text and metadata ---
    try:
        text = extract_pdf_text(filepath)
        metadata = extract_pdf_metadata(filepath)
    except ValueError as e:
        return jsonify({'status': 'error', 'message': str(e)}), 400

    # --- Store paper in database ---
    user_id = session.get('user_id')
    db = get_db()
    cursor = db.execute(
        '''INSERT INTO papers (user_id, paper_name, original_filename, text_content,
           page_count, pdf_title, pdf_author) VALUES (?, ?, ?, ?, ?, ?, ?)''',
        (user_id, safe_name, file.filename, text,
         metadata['pages'], metadata['title'], metadata['author'])
    )
    db.commit()
    paper_id = cursor.lastrowid

    # Store paper_id in session for subsequent calls
    session['current_paper_id'] = paper_id

    # --- Create FAISS vector index ---
    chunks = chunk_text(text)
    store_vectors(paper_id, chunks)

    # --- Generate AI analyses (Gemini) ---
    summaries = {'quick': '', 'student': '', 'technical': ''}
    insights = {}
    gaps = {}
    terms = []

    if gemini_model:
        try:
            summaries = generate_summaries(text)
        except Exception as e:
            print(f"Summary generation failed: {e}")
            summaries = {
                'quick': 'Summary generation failed. Check your Gemini API key.',
                'student': '', 'technical': ''
            }

        try:
            insights = generate_insights(text)
        except Exception as e:
            print(f"Insights extraction failed: {e}")

        try:
            gaps = generate_research_gaps(text)
        except Exception as e:
            print(f"Research gap analysis failed: {e}")

        try:
            terms = generate_terminology(text)
        except Exception as e:
            print(f"Terminology extraction failed: {e}")

    # --- Save analyses to database ---
    db.execute(
        '''UPDATE papers SET summary_quick=?, summary_student=?, summary_technical=?,
           insights=?, research_gaps=?, terminology=? WHERE id=?''',
        (summaries.get('quick', ''), summaries.get('student', ''),
         summaries.get('technical', ''), json.dumps(insights),
         json.dumps(gaps), json.dumps(terms), paper_id)
    )
    db.commit()

    # --- Infer domain from text ---
    domain = _infer_domain(text)

    # --- Build response ---
    return jsonify({
        'status': 'success',
        'paper_id': paper_id,
        'metadata': {
            'title': metadata['title'] or _extract_likely_title(text),
            'authors': metadata['author'] or 'See paper for author details',
            'year': _extract_year(text),
            'domain': domain,
            'pages': metadata['pages']
        },
        'summaries': summaries,
        'insights': insights,
        'research_gaps': gaps,
        'terminology': terms
    }), 200


def _infer_domain(text):
    """Infer the research domain from text keywords."""
    text_lower = text[:5000].lower()
    domains = {
        'Natural Language Processing': ['nlp', 'language model', 'transformer', 'bert', 'gpt', 'tokeniz', 'text classification'],
        'Computer Vision': ['image', 'convolutional', 'cnn', 'object detection', 'segmentation', 'visual'],
        'Machine Learning': ['neural network', 'deep learning', 'classification', 'regression', 'training'],
        'Reinforcement Learning': ['reinforcement', 'policy gradient', 'reward', 'q-learning', 'agent'],
        'Data Science': ['dataset', 'analytics', 'statistical', 'data mining', 'feature engineering'],
    }
    for domain, keywords in domains.items():
        if any(kw in text_lower for kw in keywords):
            return domain
    return 'Research'


def _extract_likely_title(text):
    """Extract the most likely title from the first few lines."""
    lines = text.strip().split('\n')
    for line in lines[:10]:
        cleaned = line.strip()
        if 10 < len(cleaned) < 200 and not cleaned.startswith('http'):
            return cleaned
    return 'Uploaded Research Paper'


def _extract_year(text):
    """Extract a likely publication year from the text."""
    years = re.findall(r'\b(20[0-2]\d)\b', text[:3000])
    if years:
        return max(years)
    return 'N/A'


# ===========================================================================
# 10. ROUTE: Summaries
# ===========================================================================

@app.route('/api/summary', methods=['POST'])
def get_summary():
    """Retrieve stored summaries for a paper, or generate if missing."""
    data = request.get_json() or {}
    paper_id = data.get('paper_id') or session.get('current_paper_id')

    if not paper_id:
        return jsonify({'status': 'error', 'message': 'No paper selected'}), 400

    db = get_db()
    paper = db.execute('SELECT * FROM papers WHERE id = ?', (paper_id,)).fetchone()
    if not paper:
        return jsonify({'status': 'error', 'message': 'Paper not found'}), 404

    return jsonify({
        'status': 'success',
        'summaries': {
            'quick': paper['summary_quick'] or '',
            'student': paper['summary_student'] or '',
            'technical': paper['summary_technical'] or ''
        }
    }), 200


# ===========================================================================
# 11. ROUTE: AI Research Chat (RAG)
# ===========================================================================

@app.route('/api/chat', methods=['POST'])
def chat():
    """
    RAG-powered chat: retrieve relevant chunks via FAISS, then use Gemini
    to generate a contextual answer.
    """
    data = request.get_json() or {}
    message = data.get('message', '').strip()
    paper_id = data.get('paper_id') or session.get('current_paper_id')

    if not message:
        return jsonify({'status': 'error', 'message': 'Empty message'}), 400
    if not paper_id:
        return jsonify({'status': 'error', 'message': 'No paper uploaded yet. Please upload a paper first.'}), 400
    if not gemini_model:
        return jsonify({'status': 'error', 'message': 'Gemini API key not configured.'}), 503

    # Retrieve relevant context from FAISS
    context_chunks = search_vectors(paper_id, message, top_k=5)
    context = "\n\n---\n\n".join(context_chunks) if context_chunks else ""

    prompt = f"""You are an AI research assistant. Answer the user's question based ONLY on
the provided research paper context. Be specific, cite details from the paper,
and include numbers/metrics when available.

If the answer is not in the context, say "I couldn't find this specific information
in the paper, but based on the content..." and provide your best inference.

PAPER CONTEXT:
{context}

USER QUESTION:
{message}

ANSWER:"""

    try:
        response = generate_gemini_response(prompt)

        # Save to chat history
        db = get_db()
        db.execute(
            'INSERT INTO chat_history (paper_id, question, answer) VALUES (?, ?, ?)',
            (paper_id, message, response)
        )
        db.commit()

        return jsonify({
            'status': 'success',
            'ai_response': response
        }), 200

    except ValueError as e:
        return jsonify({'status': 'error', 'message': str(e)}), 503


# ===========================================================================
# 12. ROUTE: Key Insights
# ===========================================================================

@app.route('/api/insights', methods=['POST'])
def get_insights():
    """Retrieve stored insights for a paper."""
    data = request.get_json() or {}
    paper_id = data.get('paper_id') or session.get('current_paper_id')

    if not paper_id:
        return jsonify({'status': 'error', 'message': 'No paper selected'}), 400

    db = get_db()
    paper = db.execute('SELECT insights FROM papers WHERE id = ?', (paper_id,)).fetchone()
    if not paper:
        return jsonify({'status': 'error', 'message': 'Paper not found'}), 404

    try:
        insights = json.loads(paper['insights']) if paper['insights'] else {}
    except json.JSONDecodeError:
        insights = {}

    return jsonify({'status': 'success', 'insights': insights}), 200


# ===========================================================================
# 13. ROUTE: Research Gap Finder
# ===========================================================================

@app.route('/api/gaps', methods=['POST'])
def find_research_gaps():
    """Retrieve stored research gap analysis."""
    data = request.get_json() or {}
    paper_id = data.get('paper_id') or session.get('current_paper_id')

    if not paper_id:
        return jsonify({'status': 'error', 'message': 'No paper selected'}), 400

    db = get_db()
    paper = db.execute('SELECT research_gaps FROM papers WHERE id = ?', (paper_id,)).fetchone()
    if not paper:
        return jsonify({'status': 'error', 'message': 'Paper not found'}), 404

    try:
        gaps = json.loads(paper['research_gaps']) if paper['research_gaps'] else {}
    except json.JSONDecodeError:
        gaps = {}

    return jsonify({'status': 'success', 'gaps': gaps}), 200


# ===========================================================================
# 14. ROUTE: Terminology Dictionary
# ===========================================================================

@app.route('/api/terminology', methods=['POST'])
def lookup_terminology():
    """Retrieve extracted terminology for a paper."""
    data = request.get_json() or {}
    paper_id = data.get('paper_id') or session.get('current_paper_id')

    if not paper_id:
        return jsonify({'status': 'error', 'message': 'No paper selected'}), 400

    db = get_db()
    paper = db.execute('SELECT terminology FROM papers WHERE id = ?', (paper_id,)).fetchone()
    if not paper:
        return jsonify({'status': 'error', 'message': 'Paper not found'}), 404

    try:
        terms = json.loads(paper['terminology']) if paper['terminology'] else []
    except json.JSONDecodeError:
        terms = []

    return jsonify({'status': 'success', 'terminology': terms}), 200


# ===========================================================================
# 15. ROUTE: Viva Question Generator
# ===========================================================================

@app.route('/api/viva', methods=['POST'])
def generate_viva():
    """Generate viva/exam questions at three difficulty levels."""
    data = request.get_json() or {}
    paper_id = data.get('paper_id') or session.get('current_paper_id')

    if not paper_id:
        return jsonify({'status': 'error', 'message': 'No paper selected'}), 400
    if not gemini_model:
        return jsonify({'status': 'error', 'message': 'Gemini API key not configured.'}), 503

    db = get_db()
    paper = db.execute('SELECT text_content FROM papers WHERE id = ?', (paper_id,)).fetchone()
    if not paper:
        return jsonify({'status': 'error', 'message': 'Paper not found'}), 404

    prompt = f"""You are an expert academic examiner preparing viva voce questions.
Based on this research paper, generate questions at three difficulty levels.

Return a JSON object:
{{
  "easy": ["question1", "question2", ... ],
  "medium": ["question1", "question2", ... ],
  "advanced": ["question1", "question2", ... ]
}}

Generate exactly 10 questions per level (30 total).
Easy = factual recall. Medium = understanding & application. Advanced = critical analysis & synthesis.

RESEARCH PAPER:
{truncate_for_prompt(paper['text_content'])}"""

    try:
        raw = generate_gemini_response(prompt, json_mode=True)
        questions = parse_json_response(raw)
        return jsonify({'status': 'success', 'questions': questions}), 200
    except Exception as e:
        return jsonify({'status': 'error', 'message': str(e)}), 500


# ===========================================================================
# 16. ROUTE: Quiz Generator
# ===========================================================================

@app.route('/api/quiz', methods=['POST'])
def generate_quiz():
    """Generate quiz questions (MCQ, True/False, Short Answer)."""
    data = request.get_json() or {}
    paper_id = data.get('paper_id') or session.get('current_paper_id')

    if not paper_id:
        return jsonify({'status': 'error', 'message': 'No paper selected'}), 400
    if not gemini_model:
        return jsonify({'status': 'error', 'message': 'Gemini API key not configured.'}), 503

    db = get_db()
    paper = db.execute('SELECT text_content FROM papers WHERE id = ?', (paper_id,)).fetchone()
    if not paper:
        return jsonify({'status': 'error', 'message': 'Paper not found'}), 404

    prompt = f"""Based on this research paper, generate a quiz.

Return a JSON object:
{{
  "mcq": [
    {{"question": "...", "options": ["A) ...", "B) ...", "C) ...", "D) ..."], "correct": "B"}},
    ...
  ],
  "true_false": [
    {{"question": "...", "correct": true}},
    ...
  ],
  "short_answer": [
    {{"question": "...", "answer": "..."}},
    ...
  ]
}}

Generate 5 MCQs, 3 True/False, and 2 Short Answer questions.

RESEARCH PAPER:
{truncate_for_prompt(paper['text_content'])}"""

    try:
        raw = generate_gemini_response(prompt, json_mode=True)
        quiz = parse_json_response(raw)
        return jsonify({'status': 'success', 'quiz': quiz}), 200
    except Exception as e:
        return jsonify({'status': 'error', 'message': str(e)}), 500


# ===========================================================================
# 17. ROUTE: Project Idea Generator
# ===========================================================================

@app.route('/api/projects', methods=['POST'])
def generate_projects():
    """Generate project ideas inspired by the research paper."""
    data = request.get_json() or {}
    paper_id = data.get('paper_id') or session.get('current_paper_id')

    if not paper_id:
        return jsonify({'status': 'error', 'message': 'No paper selected'}), 400
    if not gemini_model:
        return jsonify({'status': 'error', 'message': 'Gemini API key not configured.'}), 503

    db = get_db()
    paper = db.execute('SELECT text_content FROM papers WHERE id = ?', (paper_id,)).fetchone()
    if not paper:
        return jsonify({'status': 'error', 'message': 'Paper not found'}), 404

    prompt = f"""Based on this research paper, generate project ideas at three levels.

Return a JSON object:
{{
  "beginner": [
    {{"title": "...", "description": "2-3 sentence description", "difficulty": "Beginner", "tech_stack": "Python, Scikit-learn, ..."}},
    {{"title": "...", "description": "...", "difficulty": "Beginner", "tech_stack": "..."}},
    {{"title": "...", "description": "...", "difficulty": "Beginner", "tech_stack": "..."}}
  ],
  "intermediate": [
    {{"title": "...", "description": "...", "difficulty": "Intermediate", "tech_stack": "..."}},
    {{"title": "...", "description": "...", "difficulty": "Intermediate", "tech_stack": "..."}},
    {{"title": "...", "description": "...", "difficulty": "Intermediate", "tech_stack": "..."}}
  ],
  "advanced": [
    {{"title": "...", "description": "...", "difficulty": "Advanced", "tech_stack": "..."}},
    {{"title": "...", "description": "...", "difficulty": "Advanced", "tech_stack": "..."}},
    {{"title": "...", "description": "...", "difficulty": "Advanced", "tech_stack": "..."}}
  ]
}}

Generate exactly 3 projects per level (9 total).

RESEARCH PAPER:
{truncate_for_prompt(paper['text_content'])}"""

    try:
        raw = generate_gemini_response(prompt, json_mode=True)
        projects = parse_json_response(raw)
        return jsonify({'status': 'success', 'projects': projects}), 200
    except Exception as e:
        return jsonify({'status': 'error', 'message': str(e)}), 500


# ===========================================================================
# 18. ROUTE: Paper Comparison (placeholder — Phase 3)
# ===========================================================================

@app.route('/api/compare', methods=['POST'])
def compare_papers():
    """Placeholder: Compare two papers. Full implementation in Phase 3."""
    return jsonify({
        'status': 'info',
        'message': 'Paper comparison will be fully implemented in Phase 3.'
    }), 200


# ===========================================================================
# 19. ROUTE: Citation, PPT, Voice, Similar (placeholders)
# ===========================================================================

@app.route('/api/citation', methods=['POST'])
def generate_citation():
    """Placeholder for citation generation."""
    return jsonify({'status': 'info', 'message': 'Citation generation coming in Phase 3.'}), 200

@app.route('/api/ppt', methods=['POST'])
def generate_ppt():
    """Placeholder for PPT generation (future: python-pptx)."""
    return jsonify({'status': 'info', 'message': 'PPT generation coming in Phase 3.'}), 200

@app.route('/api/voice', methods=['POST'])
def generate_voice():
    """Placeholder for voice explanation (future: gTTS / ElevenLabs)."""
    return jsonify({'status': 'info', 'message': 'Voice explanation coming in Phase 3.'}), 200

@app.route('/api/similar', methods=['POST'])
def find_similar_papers():
    """Placeholder for similar papers (future: FAISS cross-paper search)."""
    return jsonify({'status': 'info', 'message': 'Similar papers coming in Phase 3.'}), 200


# ===========================================================================
# 20. ROUTE: Dummy Authentication (Session-based)
# ===========================================================================

def hash_password(password):
    """Simple SHA-256 hash for password storage (college project level)."""
    return hashlib.sha256(password.encode('utf-8')).hexdigest()


@app.route('/api/auth/login', methods=['POST'])
def login():
    """
    Login: check email + password against SQLite.
    If user does not exist, return an error prompting signup.
    """
    data = request.get_json() or {}
    email = data.get('email', '').strip().lower()
    password = data.get('password', '').strip()

    if not email or not password:
        return jsonify({'status': 'error', 'message': 'Email and password are required.'}), 400

    db = get_db()
    user = db.execute('SELECT * FROM users WHERE email = ?', (email,)).fetchone()

    if not user:
        return jsonify({'status': 'error', 'message': 'Account not found. Please sign up first.'}), 404

    if user['password'] != hash_password(password):
        return jsonify({'status': 'error', 'message': 'Incorrect password.'}), 401

    # Set session
    session['user_id'] = user['id']
    session['user_name'] = user['name']
    session['user_email'] = user['email']
    session.permanent = True

    return jsonify({
        'status': 'success',
        'message': f"Welcome back, {user['name']}!",
        'user': {'name': user['name'], 'email': user['email']}
    }), 200


@app.route('/api/auth/signup', methods=['POST'])
def signup():
    """Register a new user and log them in."""
    data = request.get_json() or {}
    name = data.get('name', '').strip()
    email = data.get('email', '').strip().lower()
    password = data.get('password', '').strip()

    if not email or not password:
        return jsonify({'status': 'error', 'message': 'Email and password are required.'}), 400

    if not name:
        # Derive name from email if not provided
        name = email.split('@')[0].replace('.', ' ').replace('_', ' ').title()

    db = get_db()

    # Check if user already exists
    existing = db.execute('SELECT id FROM users WHERE email = ?', (email,)).fetchone()
    if existing:
        return jsonify({'status': 'error', 'message': 'Account already exists. Please log in.'}), 409

    # Create user
    cursor = db.execute(
        'INSERT INTO users (name, email, password) VALUES (?, ?, ?)',
        (name, email, hash_password(password))
    )
    db.commit()

    # Auto-login
    session['user_id'] = cursor.lastrowid
    session['user_name'] = name
    session['user_email'] = email
    session.permanent = True

    return jsonify({
        'status': 'success',
        'message': f"Welcome, {name}! Account created successfully.",
        'user': {'name': name, 'email': email}
    }), 201


@app.route('/api/auth/logout', methods=['POST'])
def logout():
    """Clear the user session."""
    session.clear()
    return jsonify({'status': 'success', 'message': 'Logged out successfully.'}), 200


@app.route('/api/auth/status', methods=['GET'])
def auth_status():
    """Check if a user is currently logged in."""
    if 'user_id' in session:
        return jsonify({
            'logged_in': True,
            'user': {
                'name': session.get('user_name', ''),
                'email': session.get('user_email', '')
            }
        }), 200
    return jsonify({'logged_in': False}), 200


# ===========================================================================
# 21. ROUTE: Chat History
# ===========================================================================

@app.route('/api/history', methods=['GET'])
def get_history():
    """Retrieve chat history for the current paper."""
    paper_id = request.args.get('paper_id') or session.get('current_paper_id')
    if not paper_id:
        return jsonify({'status': 'error', 'message': 'No paper selected'}), 400

    db = get_db()
    rows = db.execute(
        'SELECT question, answer, created_at FROM chat_history WHERE paper_id = ? ORDER BY created_at',
        (paper_id,)
    ).fetchall()

    history = [{'question': r['question'], 'answer': r['answer'], 'time': r['created_at']} for r in rows]
    return jsonify({'status': 'success', 'history': history}), 200


# ===========================================================================
# 22. ERROR HANDLERS
# ===========================================================================

@app.errorhandler(404)
def not_found(error):
    return jsonify({'status': 'error', 'message': 'Resource not found'}), 404

@app.errorhandler(413)
def file_too_large(error):
    return jsonify({'status': 'error', 'message': 'File too large. Maximum size is 50 MB.'}), 413

@app.errorhandler(500)
def internal_error(error):
    return jsonify({'status': 'error', 'message': 'Internal server error'}), 500


# ===========================================================================
# 23. APPLICATION ENTRY POINT
# ===========================================================================

if __name__ == '__main__':
    print("\n" + "=" * 60)
    print("  🧠 PaperMind AI v2.0 — Phase 2: Full AI Backend")
    print("=" * 60)
    print(f"  📁 Uploads:    {UPLOAD_DIR}")
    print(f"  🗄️  Database:   {DB_PATH}")
    print(f"  🔍 Vectors:    {VECTOR_DIR}")
    print(f"  🤖 Gemini:     {'✅ Connected' if gemini_model else '❌ Not configured'}")
    print(f"  📊 FAISS:      {'✅ Available' if FAISS_AVAILABLE else '⚠️  Using keyword fallback'}")
    print(f"  🌐 Server:     http://127.0.0.1:5050")
    print("=" * 60 + "\n")

    app.run(host='0.0.0.0', port=5050, debug=True)
